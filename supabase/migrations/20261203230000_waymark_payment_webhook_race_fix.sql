-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Migration: 20261203230000_waymark_payment_webhook_race_fix.sql
-- Task 05.4.4: Concurrent Webhook Duplicate Race & Conflict Resolution Fix
-- Description:
--   Replaces the broad `exception when unique_violation` handler in
--   `private.reconcile_payment_webhook_event` with deterministic
--   `ON CONFLICT (provider_code, provider_event_id) DO NOTHING`.
--   When contention occurs, the competing transaction re-reads the committed
--   `payment_webhook_events` row and compares `event_hash`:
--     - Matching hash   -> idempotent `ignored_duplicate`
--     - Mismatching hash -> explicit `IDEMPOTENCY_CONFLICT` (no mutation)
--   Unrelated `unique_violation` errors are never swallowed.
-- ============================================================================

create or replace function private.reconcile_payment_webhook_event(
    p_provider_code varchar(32),
    p_provider_event_id varchar(128),
    p_event_type varchar(64),
    p_payment_intent_id uuid,
    p_provider_session_id varchar(128),
    p_provider_transaction_ref varchar(128),
    p_observed_status varchar(32),
    p_observed_amount_minor_units bigint,
    p_observed_currency varchar(3),
    p_event_hash varchar(64),
    p_payload_summary jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
    v_existing_event public.payment_webhook_events%rowtype;
    v_event_id uuid;
    v_intent public.payment_intents%rowtype;
    v_booking public.booking_reservations%rowtype;
    v_reconciliation_outcome varchar(40) := null;
    v_final_payment_status varchar(32);
    v_processing_status varchar(32) := 'processed';
begin
    if p_provider_code is null or p_provider_event_id is null or length(trim(p_provider_event_id)) = 0 then
        return jsonb_build_object(
            'success', false,
            'error_code', 'INVALID_REQUEST',
            'error_message', 'Provider code and provider event ID are required.'
        );
    end if;

    -- 1. Check for existing webhook event (fast path for sequential replays)
    select * into v_existing_event
    from public.payment_webhook_events
    where provider_code = p_provider_code
      and provider_event_id = p_provider_event_id
    for update;

    if found then
        if coalesce(v_existing_event.event_hash, '') != coalesce(p_event_hash, '') then
            return jsonb_build_object(
                'success', false,
                'error_code', 'IDEMPOTENCY_CONFLICT',
                'error_message', 'Provider event ID was previously recorded with conflicting content.'
            );
        end if;

        return jsonb_build_object(
            'success', true,
            'is_duplicate', true,
            'processing_status', 'ignored_duplicate',
            'payment_intent_id', v_existing_event.payment_intent_id
        );
    end if;

    -- 2. Insert initial verified webhook event row using targeted conflict handling
    insert into public.payment_webhook_events (
        id,
        provider_code,
        provider_event_id,
        event_type,
        signature_verified,
        processing_status,
        event_hash,
        payload_summary,
        received_at
    ) values (
        gen_random_uuid(),
        p_provider_code,
        p_provider_event_id,
        p_event_type,
        true,
        'received',
        p_event_hash,
        p_payload_summary,
        now()
    )
    on conflict (provider_code, provider_event_id) do nothing
    returning id into v_event_id;

    if v_event_id is null then
        -- Concurrent winner committed (provider_code, provider_event_id);
        -- re-read committed row in fresh snapshot and verify event_hash.
        select * into v_existing_event
        from public.payment_webhook_events
        where provider_code = p_provider_code
          and provider_event_id = p_provider_event_id
        for update;

        if not found then
            return jsonb_build_object(
                'success', false,
                'error_code', 'RECONCILIATION_FAILED',
                'error_message', 'Concurrent webhook event conflict could not be resolved.'
            );
        end if;

        if coalesce(v_existing_event.event_hash, '') != coalesce(p_event_hash, '') then
            return jsonb_build_object(
                'success', false,
                'error_code', 'IDEMPOTENCY_CONFLICT',
                'error_message', 'Provider event ID was previously recorded with conflicting content.'
            );
        end if;

        return jsonb_build_object(
            'success', true,
            'is_duplicate', true,
            'processing_status', 'ignored_duplicate',
            'payment_intent_id', v_existing_event.payment_intent_id
        );
    end if;

    -- 3. Locate and lock payment_intent
    if p_payment_intent_id is not null then
        select * into v_intent
        from public.payment_intents
        where id = p_payment_intent_id
          and provider_code = p_provider_code
        for update;
    elsif p_provider_session_id is not null then
        select * into v_intent
        from public.payment_intents
        where provider_code = p_provider_code
          and provider_session_id = p_provider_session_id
        for update;
    end if;

    if not found then
        update public.payment_webhook_events
        set processing_status = 'reconciliation_required',
            processed_at = now()
        where id = v_event_id;

        return jsonb_build_object(
            'success', true,
            'is_duplicate', false,
            'processing_status', 'reconciliation_required',
            'reconciliation_outcome', 'manual_review_required',
            'payment_intent_id', null
        );
    end if;

    update public.payment_webhook_events
    set payment_intent_id = v_intent.id
    where id = v_event_id;

    -- 4. Lock associated booking
    select * into v_booking
    from public.booking_reservations
    where id = v_intent.booking_id
    for update;

    if not found then
        update public.payment_intents
        set status = 'reconciliation_required',
            updated_at = now()
        where id = v_intent.id;

        update public.payment_webhook_events
        set processing_status = 'reconciliation_required',
            processed_at = now()
        where id = v_event_id;

        return jsonb_build_object(
            'success', true,
            'is_duplicate', false,
            'processing_status', 'reconciliation_required',
            'reconciliation_outcome', 'manual_review_required',
            'payment_intent_id', v_intent.id
        );
    end if;

    -- 5. Authoritative amount & currency checks
    if p_observed_amount_minor_units is null or p_observed_amount_minor_units != v_intent.amount_minor_units then
        v_reconciliation_outcome := 'amount_mismatch';
        v_final_payment_status := 'reconciliation_required';
        v_processing_status := 'reconciliation_required';
    elsif p_observed_currency is null or p_observed_currency != v_intent.currency then
        v_reconciliation_outcome := 'currency_mismatch';
        v_final_payment_status := 'reconciliation_required';
        v_processing_status := 'reconciliation_required';
    elsif v_intent.status in ('succeeded', 'refunded') and p_observed_status in ('pending', 'processing') then
        -- Out-of-order pending after verified success: never regress
        v_final_payment_status := v_intent.status;
        v_processing_status := 'processed';
    elsif v_intent.status in ('succeeded', 'refunded') and p_observed_status in ('failed', 'cancelled') then
        -- Delayed failure after settled success: route to manual review without erasing success
        v_reconciliation_outcome := 'manual_review_required';
        v_final_payment_status := 'reconciliation_required';
        v_processing_status := 'reconciliation_required';
    elsif p_observed_status = 'succeeded' then
        -- Check hold validity: never resurrect expired or cancelled holds
        if v_booking.status != 'held' or v_booking.hold_expires_at is null or v_booking.hold_expires_at <= now() then
            v_reconciliation_outcome := 'late_payment_hold_expired';
            v_final_payment_status := 'reconciliation_required';
            v_processing_status := 'reconciliation_required';
        else
            v_reconciliation_outcome := 'matched_confirmed';
            v_final_payment_status := 'succeeded';
            v_processing_status := 'processed';
        end if;
    elsif p_observed_status in ('failed', 'cancelled') then
        v_final_payment_status := p_observed_status;
        v_processing_status := 'processed';
    elsif p_observed_status in ('pending', 'processing') then
        v_final_payment_status := p_observed_status;
        v_processing_status := 'processed';
    else
        v_reconciliation_outcome := 'manual_review_required';
        v_final_payment_status := 'reconciliation_required';
        v_processing_status := 'reconciliation_required';
    end if;

    -- 6. Apply payment intent update
    update public.payment_intents
    set status = v_final_payment_status,
        provider_transaction_ref = coalesce(p_provider_transaction_ref, provider_transaction_ref),
        updated_at = now()
    where id = v_intent.id;

    -- 7. Record reconciliation outcome when applicable
    if v_reconciliation_outcome is not null then
        insert into public.payment_reconciliations (
            id,
            payment_intent_id,
            booking_id,
            outcome,
            expected_amount_minor_units,
            observed_amount_minor_units,
            currency,
            notes,
            created_at
        ) values (
            gen_random_uuid(),
            v_intent.id,
            v_booking.id,
            v_reconciliation_outcome,
            v_intent.amount_minor_units,
            greatest(0, coalesce(p_observed_amount_minor_units, 0)),
            coalesce(p_observed_currency, v_intent.currency),
            format('Webhook event %s (%s)', p_provider_event_id, p_event_type),
            now()
        );
    end if;

    -- 8. Mark webhook event processed
    update public.payment_webhook_events
    set processing_status = v_processing_status,
        processed_at = now()
    where id = v_event_id;

    return jsonb_build_object(
        'success', true,
        'is_duplicate', false,
        'processing_status', v_processing_status,
        'reconciliation_outcome', v_reconciliation_outcome,
        'payment_intent_id', v_intent.id,
        'payment_status', v_final_payment_status,
        'booking_status', v_booking.status
    );
end;
$$;

revoke all on function private.reconcile_payment_webhook_event(
    varchar, varchar, varchar, uuid, varchar, varchar, varchar, bigint, varchar, varchar, jsonb
) from public, anon, authenticated;

grant execute on function private.reconcile_payment_webhook_event(
    varchar, varchar, varchar, uuid, varchar, varchar, varchar, bigint, varchar, varchar, jsonb
) to service_role;
