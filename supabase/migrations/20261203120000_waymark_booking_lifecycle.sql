-- ============================================================================
-- Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
-- Migration: 20261203120000_waymark_booking_lifecycle.sql
-- Task 05.3.3: Cancellation, Hold Expiry & Booking Lifecycle
-- Description:
--   1. Creates isolated `private` schema (not exposed to anon/authenticated).
--   2. Adds partial index on held bookings for efficient expiry scans.
--   3. Implements `private.cancel_reservation_hold` with atomic row locking,
--      ownership verification, state-machine validation, and exactly-once
--      held inventory release.
--   4. Implements `private.expire_reservation_holds` with bounded batching,
--      FOR UPDATE SKIP LOCKED worker coordination, and subtransaction safety.
--   5. Implements `private.get_booking_for_user` for authoritative booking lookup.
--   6. Updates `public.create_reservation_hold` so idempotent replays reflect
--      live authoritative terminal status (never resurrecting cancelled/expired).
-- ============================================================================

-- 1. ISOLATED PRIVATE SCHEMA FOR LIFECYCLE PROCEDURES
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

-- 2. PARTIAL INDEX FOR EFFICIENT EXPIRY SCANS
create index if not exists idx_booking_reservations_held_expiry
    on public.booking_reservations (hold_expires_at, id)
    where status = 'held';

-- 3. ATOMIC RESERVATION CANCELLATION PROCEDURE
-- Lock order: booking_reservations -> departure_inventory (consistent with expiry)
create or replace function private.cancel_reservation_hold(
    p_user_id uuid,
    p_booking_id uuid,
    p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
    v_booking public.booking_reservations%rowtype;
    v_updated_booking public.booking_reservations%rowtype;
    v_inventory public.departure_inventory%rowtype;
    v_should_release_inventory boolean := false;
    v_released_seats integer := 0;
    v_result jsonb;
begin
    -- 1. Verify authenticated user identifier
    if p_user_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED',
            'error_message', 'User identifier is required.'
        );
    end if;

    if p_booking_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Booking identifier is required.'
        );
    end if;

    -- 2. Lock booking row first (consistent lock order)
    select * into v_booking
    from public.booking_reservations
    where id = p_booking_id
    for update;

    -- 3. Ownership check (anti-enumeration: identical error for missing or unowned)
    if not found or v_booking.user_id != p_user_id then
        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Booking was not found or does not belong to the authenticated user.'
        );
    end if;

    -- 4. Lifecycle transition validation
    -- Only 'held' and 'pending_inventory' can be cancelled via user cancellation.
    -- Terminal ('cancelled', 'expired', 'failed', 'refunded') and paid/confirmed
    -- states ('confirmed', 'ticket_issued', etc.) are rejected safely.
    if v_booking.status not in ('held', 'pending_inventory') then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_STATE_TRANSITION',
            'error_message', format(
                'Cannot cancel booking with current status %L. Only active held reservations can be cancelled.',
                v_booking.status
            )
        );
    end if;

    -- 5. Release held inventory ONLY if the booking actually holds inventory
    if v_booking.status = 'held' then
        select * into v_inventory
        from public.departure_inventory
        where departure_id = v_booking.departure_id
        for update;

        if not found then
            raise exception 'INVENTORY_MISSING: departure_inventory missing for %', v_booking.departure_id;
        end if;

        if v_inventory.held_capacity < v_booking.passenger_count then
            raise exception 'INVENTORY_INVARIANT_VIOLATION: held_capacity (%) < passenger_count (%)',
                v_inventory.held_capacity, v_booking.passenger_count;
        end if;

        update public.departure_inventory
        set held_capacity = held_capacity - v_booking.passenger_count,
            version = version + 1,
            updated_at = now()
        where departure_id = v_booking.departure_id;

        v_should_release_inventory := true;
        v_released_seats := v_booking.passenger_count;
    end if;

    -- 6. Transition booking status atomically to 'cancelled'
    update public.booking_reservations
    set status = 'cancelled',
        updated_at = now()
    where id = v_booking.id
    returning * into v_updated_booking;

    v_result := jsonb_build_object(
        'id', v_updated_booking.id,
        'userId', v_updated_booking.user_id,
        'departureId', v_updated_booking.departure_id,
        'passengerCount', v_updated_booking.passenger_count,
        'fareQuoteId', v_updated_booking.fare_quote_id,
        'totalAmountMinorUnits', v_updated_booking.total_amount_minor_units,
        'currency', v_updated_booking.currency,
        'status', v_updated_booking.status,
        'idempotencyKey', v_updated_booking.idempotency_key,
        'holdExpiresAt', case
            when v_updated_booking.hold_expires_at is not null
            then to_char(v_updated_booking.hold_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            else null
        end,
        'createdAt', to_char(v_updated_booking.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(v_updated_booking.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );

    return jsonb_build_object(
        'success', true,
        'inventory_released', v_should_release_inventory,
        'released_seats', v_released_seats,
        'booking', v_result
    );
end;
$$;

-- 4. SERVER-SIDE HOLD EXPIRATION WORKER PROCEDURE
-- Lock order: booking_reservations (FOR UPDATE SKIP LOCKED) -> departure_inventory
create or replace function private.expire_reservation_holds(
    p_batch_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
    v_limit integer;
    v_booking public.booking_reservations%rowtype;
    v_inventory public.departure_inventory%rowtype;
    v_expired_count integer := 0;
    v_released_seats integer := 0;
    v_failed_count integer := 0;
    v_expired_ids jsonb := '[]'::jsonb;
begin
    v_limit := greatest(1, least(coalesce(p_batch_limit, 100), 500));

    for v_booking in
        select *
        from public.booking_reservations b
        where b.status = 'held'
          and b.hold_expires_at is not null
          and b.hold_expires_at <= now()
        order by b.hold_expires_at asc, b.id asc
        limit v_limit
        for update of b skip locked
    loop
        -- Subtransaction per booking ensures missing inventory or invariant errors
        -- roll back cleanly without corrupting other holds in the batch.
        begin
            select * into v_inventory
            from public.departure_inventory
            where departure_id = v_booking.departure_id
            for update;

            if not found then
                raise exception 'INVENTORY_MISSING: departure_inventory missing for %', v_booking.departure_id;
            end if;

            if v_inventory.held_capacity < v_booking.passenger_count then
                raise exception 'INVENTORY_INVARIANT_VIOLATION: held_capacity (%) < passenger_count (%)',
                    v_inventory.held_capacity, v_booking.passenger_count;
            end if;

            update public.departure_inventory
            set held_capacity = held_capacity - v_booking.passenger_count,
                version = version + 1,
                updated_at = now()
            where departure_id = v_booking.departure_id;

            update public.booking_reservations
            set status = 'expired',
                updated_at = now()
            where id = v_booking.id;

            v_expired_count := v_expired_count + 1;
            v_released_seats := v_released_seats + v_booking.passenger_count;
            v_expired_ids := v_expired_ids || to_jsonb(v_booking.id);
        exception
            when others then
                v_failed_count := v_failed_count + 1;
        end;
    end loop;

    return jsonb_build_object(
        'success', true,
        'expired_count', v_expired_count,
        'released_seats', v_released_seats,
        'failed_count', v_failed_count,
        'expired_booking_ids', v_expired_ids,
        'processed_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );
end;
$$;

-- 5. AUTHORITATIVE BOOKING RETRIEVAL PROCEDURE
create or replace function private.get_booking_for_user(
    p_user_id uuid,
    p_booking_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
    v_booking public.booking_reservations%rowtype;
    v_result jsonb;
begin
    if p_user_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED',
            'error_message', 'User identifier is required.'
        );
    end if;

    if p_booking_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Booking identifier is required.'
        );
    end if;

    select * into v_booking
    from public.booking_reservations
    where id = p_booking_id;

    if not found or v_booking.user_id != p_user_id then
        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Booking was not found or does not belong to the authenticated user.'
        );
    end if;

    v_result := jsonb_build_object(
        'id', v_booking.id,
        'userId', v_booking.user_id,
        'departureId', v_booking.departure_id,
        'passengerCount', v_booking.passenger_count,
        'fareQuoteId', v_booking.fare_quote_id,
        'totalAmountMinorUnits', v_booking.total_amount_minor_units,
        'currency', v_booking.currency,
        'status', v_booking.status,
        'idempotencyKey', v_booking.idempotency_key,
        'holdExpiresAt', case
            when v_booking.hold_expires_at is not null
            then to_char(v_booking.hold_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            else null
        end,
        'createdAt', to_char(v_booking.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(v_booking.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );

    return jsonb_build_object(
        'success', true,
        'booking', v_result
    );
end;
$$;

-- 6. UPDATE IDEMPOTENT REPLAY IN `public.create_reservation_hold`
-- Ensures that an idempotent replay of a previously completed reservation
-- returns the live authoritative booking status (e.g. 'cancelled' or 'expired')
-- and NEVER returns a stale cached 'held' response or resurrects a terminal hold.
create or replace function public.create_reservation_hold(
    p_user_id uuid,
    p_departure_id varchar(64),
    p_passenger_count integer,
    p_fare_quote_id varchar(64),
    p_total_amount_minor_units bigint,
    p_currency varchar(3),
    p_idempotency_key varchar(128),
    p_request_hash varchar(64),
    p_hold_duration_seconds integer default 900
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_existing_idempotency public.booking_idempotency_records%rowtype;
    v_departure public.bookable_departures%rowtype;
    v_inventory public.departure_inventory%rowtype;
    v_available integer;
    v_hold_expires timestamptz;
    v_booking public.booking_reservations%rowtype;
    v_live_booking public.booking_reservations%rowtype;
    v_cached_booking_id uuid;
    v_result jsonb;
begin
    -- 1. Input parameter validation
    if p_user_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED',
            'error_message', 'User identifier is required.'
        );
    end if;

    if p_passenger_count is null or p_passenger_count < 1 or p_passenger_count > 9 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Passenger count must be an integer between 1 and 9.'
        );
    end if;

    if p_total_amount_minor_units is null or p_total_amount_minor_units < 0 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Total minor-unit fare amount must be non-negative.'
        );
    end if;

    if p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Valid idempotency key (minimum 16 chars) is required.'
        );
    end if;

    if p_hold_duration_seconds is null or p_hold_duration_seconds <= 0 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'FARE_EXPIRED',
            'error_message', 'Hold duration must be positive; quote has expired.'
        );
    end if;

    -- 2. Lock or insert idempotency record for (user_id, 'reserve', idempotency_key)
    select * into v_existing_idempotency
    from public.booking_idempotency_records
    where user_id = p_user_id
      and operation_type = 'reserve'
      and idempotency_key = p_idempotency_key
    for update;

    if found then
        if v_existing_idempotency.request_hash = p_request_hash then
            if v_existing_idempotency.status = 'completed' and v_existing_idempotency.response_payload is not null then
                -- Fetch live authoritative booking state to avoid returning stale 'held'
                -- if the booking has since been cancelled or expired.
                v_cached_booking_id := (v_existing_idempotency.response_payload->>'id')::uuid;
                select * into v_live_booking
                from public.booking_reservations
                where id = v_cached_booking_id
                  and user_id = p_user_id;

                if found then
                    v_result := jsonb_build_object(
                        'id', v_live_booking.id,
                        'userId', v_live_booking.user_id,
                        'departureId', v_live_booking.departure_id,
                        'passengerCount', v_live_booking.passenger_count,
                        'fareQuoteId', v_live_booking.fare_quote_id,
                        'totalAmountMinorUnits', v_live_booking.total_amount_minor_units,
                        'currency', v_live_booking.currency,
                        'status', v_live_booking.status,
                        'idempotencyKey', v_live_booking.idempotency_key,
                        'holdExpiresAt', case
                            when v_live_booking.hold_expires_at is not null
                            then to_char(v_live_booking.hold_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                            else null
                        end,
                        'createdAt', to_char(v_live_booking.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                        'updatedAt', to_char(v_live_booking.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                    );
                    return jsonb_build_object(
                        'success', true,
                        'is_idempotent_replay', true,
                        'booking', v_result
                    );
                end if;

                return jsonb_build_object(
                    'success', true,
                    'is_idempotent_replay', true,
                    'booking', v_existing_idempotency.response_payload
                );
            elsif v_existing_idempotency.status = 'pending' then
                return jsonb_build_object(
                    'success', false,
                    'error_code', 'IDEMPOTENCY_CONFLICT',
                    'error_message', 'A concurrent reservation request with this idempotency key is already in progress.'
                );
            end if;
        else
            return jsonb_build_object(
                'success', false,
                'error_code', 'IDEMPOTENCY_CONFLICT',
                'error_message', 'Idempotency key was previously used with different request parameters.'
            );
        end if;
    else
        insert into public.booking_idempotency_records (
            user_id,
            idempotency_key,
            operation_type,
            request_hash,
            status,
            created_at,
            expires_at
        ) values (
            p_user_id,
            p_idempotency_key,
            'reserve',
            p_request_hash,
            'pending',
            now(),
            now() + interval '24 hours'
        );
    end if;

    -- 3. Verify Departure Exists and is Verified
    select * into v_departure
    from public.bookable_departures
    where id = p_departure_id;

    if not found then
        update public.booking_idempotency_records
        set status = 'failed'
        where user_id = p_user_id and operation_type = 'reserve' and idempotency_key = p_idempotency_key;

        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Departure not found in catalog.'
        );
    end if;

    if v_departure.inventory_source != 'operator_verified' then
        update public.booking_idempotency_records
        set status = 'failed'
        where user_id = p_user_id and operation_type = 'reserve' and idempotency_key = p_idempotency_key;

        return jsonb_build_object(
            'success', false,
            'error_code', 'INVENTORY_UNAVAILABLE',
            'error_message', 'Only operator_verified departures can be reserved. Sample data is prohibited.'
        );
    end if;

    if v_departure.bookable_status != 'available' then
        update public.booking_idempotency_records
        set status = 'failed'
        where user_id = p_user_id and operation_type = 'reserve' and idempotency_key = p_idempotency_key;

        return jsonb_build_object(
            'success', false,
            'error_code', 'INVENTORY_UNAVAILABLE',
            'error_message', 'Departure is not currently bookable.'
        );
    end if;

    -- 4. Lock departure_inventory row for update & verify capacity
    select * into v_inventory
    from public.departure_inventory
    where departure_id = p_departure_id
    for update;

    if not found then
        update public.booking_idempotency_records
        set status = 'failed'
        where user_id = p_user_id and operation_type = 'reserve' and idempotency_key = p_idempotency_key;

        return jsonb_build_object(
            'success', false,
            'error_code', 'INVENTORY_UNAVAILABLE',
            'error_message', 'Inventory capacity record not found for departure.'
        );
    end if;

    v_available := v_inventory.total_capacity - v_inventory.allocated_capacity - v_inventory.held_capacity;

    if v_available < p_passenger_count then
        update public.booking_idempotency_records
        set status = 'failed'
        where user_id = p_user_id and operation_type = 'reserve' and idempotency_key = p_idempotency_key;

        return jsonb_build_object(
            'success', false,
            'error_code', 'INVENTORY_UNAVAILABLE',
            'error_message', 'Insufficient inventory capacity to reserve requested passenger count.'
        );
    end if;

    -- 5. Atomically increment held_capacity
    update public.departure_inventory
    set held_capacity = held_capacity + p_passenger_count,
        version = version + 1,
        updated_at = now()
    where departure_id = p_departure_id;

    -- 6. Insert booking reservation in 'held' status with server-generated UUID
    v_hold_expires := now() + (p_hold_duration_seconds || ' seconds')::interval;

    insert into public.booking_reservations (
        id,
        user_id,
        departure_id,
        passenger_count,
        fare_quote_id,
        total_amount_minor_units,
        currency,
        status,
        idempotency_key,
        hold_expires_at,
        created_at,
        updated_at
    ) values (
        gen_random_uuid(),
        p_user_id,
        p_departure_id,
        p_passenger_count,
        p_fare_quote_id,
        p_total_amount_minor_units,
        p_currency,
        'held',
        p_idempotency_key,
        v_hold_expires,
        now(),
        now()
    )
    returning * into v_booking;

    v_result := jsonb_build_object(
        'id', v_booking.id,
        'userId', v_booking.user_id,
        'departureId', v_booking.departure_id,
        'passengerCount', v_booking.passenger_count,
        'fareQuoteId', v_booking.fare_quote_id,
        'totalAmountMinorUnits', v_booking.total_amount_minor_units,
        'currency', v_booking.currency,
        'status', v_booking.status,
        'idempotencyKey', v_booking.idempotency_key,
        'holdExpiresAt', to_char(v_booking.hold_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'createdAt', to_char(v_booking.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(v_booking.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );

    -- 7. Persist committed idempotency outcome
    update public.booking_idempotency_records
    set status = 'completed',
        response_payload = v_result
    where user_id = p_user_id
      and operation_type = 'reserve'
      and idempotency_key = p_idempotency_key;

    return jsonb_build_object(
        'success', true,
        'is_idempotent_replay', false,
        'booking', v_result
    );
end;
$$;

-- 7. PRIVILEGE HARDENING FOR ALL LIFECYCLE PROCEDURES
revoke all on function private.cancel_reservation_hold(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.cancel_reservation_hold(uuid, uuid, text) to service_role;

revoke all on function private.expire_reservation_holds(integer) from public, anon, authenticated;
grant execute on function private.expire_reservation_holds(integer) to service_role;

revoke all on function private.get_booking_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function private.get_booking_for_user(uuid, uuid) to service_role;

revoke all on function public.create_reservation_hold(
    uuid, varchar, integer, varchar, bigint, varchar, varchar, varchar, integer
) from public, anon, authenticated;
grant execute on function public.create_reservation_hold(
    uuid, varchar, integer, varchar, bigint, varchar, varchar, varchar, integer
) to service_role;
