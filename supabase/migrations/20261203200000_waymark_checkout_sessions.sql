-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Migration: 20261203200000_waymark_checkout_sessions.sql
-- Task 05.4.2: Server-Side Checkout Session Coordination & Persistence
-- Description:
--   1. Adds `request_hash` and `session_expires_at` to `public.payment_intents`.
--   2. Implements `private.initiate_payment_checkout` enforcing booking
--      ownership, active 'held' state, hold_expires_at > now(), authoritative
--      amount/currency match, and idempotency coordination.
--   3. Implements `private.attach_provider_checkout_session` to record
--      provider session references atomically.
--   4. Implements `private.get_payment_intent_for_user` for authoritative lookup.
--   5. Restricts EXECUTE strictly to `service_role` with pg_catalog-first search_path.
-- ============================================================================

-- 1. ADDITIVE COLUMNS FOR CHECKOUT SESSION COORDINATION
alter table public.payment_intents
    add column if not exists request_hash varchar(64),
    add column if not exists session_expires_at timestamptz;

-- 2. INITIATE PAYMENT CHECKOUT (ATOMIC OWNERSHIP, HOLD & IDEMPOTENCY GATE)
create or replace function private.initiate_payment_checkout(
    p_user_id uuid,
    p_booking_id uuid,
    p_provider_code varchar(32),
    p_idempotency_key varchar(128),
    p_request_hash varchar(64)
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_booking public.booking_reservations%rowtype;
    v_existing public.payment_intents%rowtype;
    v_intent public.payment_intents%rowtype;
    v_result jsonb;
begin
    if p_user_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED',
            'error_message', 'Authenticated user identifier is required.'
        );
    end if;

    if p_booking_id is null or p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Valid bookingId and idempotencyKey are required.'
        );
    end if;

    -- 1. Lock booking row and verify ownership (anti-enumeration)
    select * into v_booking
    from public.booking_reservations
    where id = p_booking_id
    for update;

    if not found or v_booking.user_id != p_user_id then
        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Booking was not found or does not belong to the authenticated user.'
        );
    end if;

    -- 2. Verify active held state and non-expired hold
    if v_booking.status != 'held' then
        return jsonb_build_object(
            'success', false,
            'error_code', case
                when v_booking.status = 'expired' then 'HOLD_EXPIRED'
                else 'INVALID_STATE_TRANSITION'
            end,
            'error_message', format('Booking with status %L is not eligible for checkout.', v_booking.status)
        );
    end if;

    if v_booking.hold_expires_at is null or v_booking.hold_expires_at <= now() then
        return jsonb_build_object(
            'success', false,
            'error_code', 'HOLD_EXPIRED',
            'error_message', 'Reservation hold has expired and cannot initiate checkout.'
        );
    end if;

    -- 3. Verify idempotency record for (p_user_id, p_idempotency_key)
    select * into v_existing
    from public.payment_intents
    where user_id = p_user_id
      and idempotency_key = p_idempotency_key
    for update;

    if found then
        if v_existing.booking_id != p_booking_id or coalesce(v_existing.request_hash, '') != coalesce(p_request_hash, '') then
            return jsonb_build_object(
                'success', false,
                'error_code', 'IDEMPOTENCY_CONFLICT',
                'error_message', 'Idempotency key was previously used with different checkout parameters.'
            );
        end if;

        v_result := jsonb_build_object(
            'id', v_existing.id,
            'bookingId', v_existing.booking_id,
            'userId', v_existing.user_id,
            'amountMinorUnits', v_existing.amount_minor_units,
            'currency', v_existing.currency,
            'providerCode', v_existing.provider_code,
            'providerSessionId', v_existing.provider_session_id,
            'status', v_existing.status,
            'idempotencyKey', v_existing.idempotency_key,
            'sessionExpiresAt', case
                when v_existing.session_expires_at is not null
                then to_char(v_existing.session_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                else null
            end,
            'createdAt', to_char(v_existing.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(v_existing.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        );

        return jsonb_build_object(
            'success', true,
            'is_idempotent_replay', true,
            'payment_intent', v_result
        );
    end if;

    -- 4. Insert authoritative payment intent using booking's server-side amount & currency
    insert into public.payment_intents (
        id,
        booking_id,
        user_id,
        amount_minor_units,
        currency,
        provider_code,
        status,
        idempotency_key,
        request_hash,
        created_at,
        updated_at
    ) values (
        gen_random_uuid(),
        v_booking.id,
        p_user_id,
        v_booking.total_amount_minor_units,
        v_booking.currency,
        p_provider_code,
        'pending',
        p_idempotency_key,
        p_request_hash,
        now(),
        now()
    )
    returning * into v_intent;

    v_result := jsonb_build_object(
        'id', v_intent.id,
        'bookingId', v_intent.booking_id,
        'userId', v_intent.user_id,
        'amountMinorUnits', v_intent.amount_minor_units,
        'currency', v_intent.currency,
        'providerCode', v_intent.provider_code,
        'providerSessionId', v_intent.provider_session_id,
        'status', v_intent.status,
        'idempotencyKey', v_intent.idempotency_key,
        'sessionExpiresAt', null,
        'createdAt', to_char(v_intent.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'updatedAt', to_char(v_intent.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );

    return jsonb_build_object(
        'success', true,
        'is_idempotent_replay', false,
        'payment_intent', v_result
    );
end;
$$;

-- 3. ATTACH PROVIDER CHECKOUT SESSION REFERENCE
create or replace function private.attach_provider_checkout_session(
    p_user_id uuid,
    p_payment_intent_id uuid,
    p_provider_session_id varchar(128),
    p_session_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_intent public.payment_intents%rowtype;
begin
    if p_user_id is null or p_payment_intent_id is null or p_provider_session_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Missing required session attachment parameters.'
        );
    end if;

    update public.payment_intents
    set provider_session_id = p_provider_session_id,
        session_expires_at = p_session_expires_at,
        status = 'requires_action',
        updated_at = now()
    where id = p_payment_intent_id
      and user_id = p_user_id
    returning * into v_intent;

    if not found then
        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Payment intent not found for user.'
        );
    end if;

    return jsonb_build_object(
        'success', true,
        'payment_intent', jsonb_build_object(
            'id', v_intent.id,
            'bookingId', v_intent.booking_id,
            'userId', v_intent.user_id,
            'amountMinorUnits', v_intent.amount_minor_units,
            'currency', v_intent.currency,
            'providerCode', v_intent.provider_code,
            'providerSessionId', v_intent.provider_session_id,
            'status', v_intent.status,
            'idempotencyKey', v_intent.idempotency_key,
            'sessionExpiresAt', to_char(v_intent.session_expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'createdAt', to_char(v_intent.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(v_intent.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        )
    );
end;
$$;

-- 4. AUTHORITATIVE PAYMENT STATUS RETRIEVAL
create or replace function private.get_payment_intent_for_user(
    p_user_id uuid,
    p_payment_intent_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_intent public.payment_intents%rowtype;
begin
    if p_user_id is null then
        return jsonb_build_object(
            'success', false,
            'error_code', 'UNAUTHORIZED',
            'error_message', 'User identifier is required.'
        );
    end if;

    select * into v_intent
    from public.payment_intents
    where id = p_payment_intent_id
      and user_id = p_user_id;

    if not found then
        return jsonb_build_object(
            'success', false,
            'error_code', 'BOOKING_NOT_FOUND',
            'error_message', 'Payment intent was not found or does not belong to the authenticated user.'
        );
    end if;

    return jsonb_build_object(
        'success', true,
        'payment_intent', jsonb_build_object(
            'id', v_intent.id,
            'bookingId', v_intent.booking_id,
            'userId', v_intent.user_id,
            'amountMinorUnits', v_intent.amount_minor_units,
            'currency', v_intent.currency,
            'providerCode', v_intent.provider_code,
            'providerSessionId', v_intent.provider_session_id,
            'status', v_intent.status,
            'idempotencyKey', v_intent.idempotency_key,
            'createdAt', to_char(v_intent.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'updatedAt', to_char(v_intent.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
        )
    );
end;
$$;

-- 5. PRIVILEGE HARDENING
revoke all on function private.initiate_payment_checkout(uuid, uuid, varchar, varchar, varchar) from public, anon, authenticated;
grant execute on function private.initiate_payment_checkout(uuid, uuid, varchar, varchar, varchar) to service_role;

revoke all on function private.attach_provider_checkout_session(uuid, uuid, varchar, timestamptz) from public, anon, authenticated;
grant execute on function private.attach_provider_checkout_session(uuid, uuid, varchar, timestamptz) to service_role;

revoke all on function private.get_payment_intent_for_user(uuid, uuid) from public, anon, authenticated;
grant execute on function private.get_payment_intent_for_user(uuid, uuid) to service_role;
