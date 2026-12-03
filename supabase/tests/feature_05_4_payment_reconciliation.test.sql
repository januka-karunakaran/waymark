-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Task 05.4.3: Webhook Replay, Reconciliation & Lifecycle Verification
-- File: supabase/tests/feature_05_4_payment_reconciliation.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(18);

-- 1. Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-0000000000a1', 'alice.rec@waymark.local', '{"name":"Alice"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-rec-test-01', 'op-rec', 'n1', 'Colombo', 'n2', 'Kandy',
    now() + interval '5 days', now() + interval '5 days 3 hours', 'REC-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values
    (
        'dddd1111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-rec-test-01', 2, 'q-rec-1', 250000, 'LKR', 'held', 'idem-rec-held-0001', now() + interval '15 minutes'
    ),
    (
        'dddd2222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-rec-test-01', 1, 'q-rec-2', 125000, 'LKR', 'expired', 'idem-rec-exp-0001', now() - interval '5 minutes'
    ),
    (
        'dddd3333-3333-3333-3333-333333333333'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-rec-test-01', 1, 'q-rec-3', 125000, 'LKR', 'held', 'idem-rec-mis-0001', now() + interval '15 minutes'
    )
on conflict (id) do nothing;

insert into public.payment_intents (
    id, booking_id, user_id, amount_minor_units, currency, provider_code, provider_session_id, status, idempotency_key
) values
    (
        'eeee1111-1111-1111-1111-111111111111'::uuid,
        'dddd1111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        250000, 'LKR', 'payhere', 'sess_rec_held_001', 'requires_action', 'idem-pi-rec-0001'
    ),
    (
        'eeee2222-2222-2222-2222-222222222222'::uuid,
        'dddd2222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        125000, 'LKR', 'payhere', 'sess_rec_exp_001', 'requires_action', 'idem-pi-rec-0002'
    ),
    (
        'eeee3333-3333-3333-3333-333333333333'::uuid,
        'dddd3333-3333-3333-3333-333333333333'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        125000, 'LKR', 'payhere', 'sess_rec_mis_001', 'requires_action', 'idem-pi-rec-0003'
    )
on conflict (id) do nothing;

-- 2. Privilege hardening checks
select is(
    has_function_privilege('anon', 'private.reconcile_payment_webhook_event(varchar, varchar, varchar, uuid, varchar, varchar, varchar, bigint, varchar, varchar, jsonb)', 'EXECUTE'),
    false,
    'REC-SEC-01: anon cannot execute private.reconcile_payment_webhook_event'
);

select is(
    has_function_privilege('authenticated', 'private.reconcile_payment_webhook_event(varchar, varchar, varchar, uuid, varchar, varchar, varchar, bigint, varchar, varchar, jsonb)', 'EXECUTE'),
    false,
    'REC-SEC-02: authenticated cannot execute private.reconcile_payment_webhook_event'
);

select is(
    has_function_privilege('service_role', 'private.reconcile_payment_webhook_event(varchar, varchar, varchar, uuid, varchar, varchar, varchar, bigint, varchar, varchar, jsonb)', 'EXECUTE'),
    true,
    'REC-SEC-03: service_role can execute private.reconcile_payment_webhook_event'
);

-- 3. Valid payment success on active held booking
with ok_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-ok-001', 'payment.succeeded',
        'eeee1111-1111-1111-1111-111111111111'::uuid, 'sess_rec_held_001', 'tx_ph_001',
        'succeeded', 250000, 'LKR', 'hash-evt-ok-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'payment_status' from ok_rec),
    'succeeded',
    'REC-OK-01: Active held booking payment transitions to succeeded'
);

select is(
    (select status from public.booking_reservations where id = 'dddd1111-1111-1111-1111-111111111111'::uuid),
    'held',
    'REC-OK-02: Booking stays held until separate operator confirmation (no auto-confirm)'
);

-- 4. Duplicate webhook replay
with dup_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-ok-001', 'payment.succeeded',
        'eeee1111-1111-1111-1111-111111111111'::uuid, 'sess_rec_held_001', 'tx_ph_001',
        'succeeded', 250000, 'LKR', 'hash-evt-ok-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'is_duplicate' from dup_rec),
    'true',
    'REC-DUP-01: Duplicate webhook event returns is_duplicate=true'
);

select is(
    (select count(*)::integer from public.payment_reconciliations where payment_intent_id = 'eeee1111-1111-1111-1111-111111111111'::uuid),
    1,
    'REC-DUP-02: Duplicate webhook creates zero duplicate reconciliation rows'
);

-- 5. Conflicting payload under same event ID
with conflict_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-ok-001', 'payment.succeeded',
        'eeee1111-1111-1111-1111-111111111111'::uuid, 'sess_rec_held_001', 'tx_ph_001',
        'succeeded', 999999, 'LKR', 'hash-evt-conflict', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'error_code' from conflict_rec),
    'IDEMPOTENCY_CONFLICT',
    'REC-DUP-03: Conflicting payload for existing event ID returns IDEMPOTENCY_CONFLICT'
);

-- 6. Out-of-order pending after succeeded does NOT regress status
with ooo_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-ooo-001', 'payment.pending',
        'eeee1111-1111-1111-1111-111111111111'::uuid, 'sess_rec_held_001', 'tx_ph_001',
        'pending', 250000, 'LKR', 'hash-evt-ooo-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'payment_status' from ooo_rec),
    'succeeded',
    'REC-OOO-01: Out-of-order pending event never regresses succeeded payment'
);

-- 7. Late payment after expired hold
with late_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-late-001', 'payment.succeeded',
        'eeee2222-2222-2222-2222-222222222222'::uuid, 'sess_rec_exp_001', 'tx_ph_002',
        'succeeded', 125000, 'LKR', 'hash-evt-late-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'reconciliation_outcome' from late_rec),
    'late_payment_hold_expired',
    'REC-LATE-01: Late payment on expired hold records late_payment_hold_expired'
);

select is(
    (select status from public.payment_intents where id = 'eeee2222-2222-2222-2222-222222222222'::uuid),
    'reconciliation_required',
    'REC-LATE-02: Late payment sets payment_intent status to reconciliation_required'
);

select is(
    (select status from public.booking_reservations where id = 'dddd2222-2222-2222-2222-222222222222'::uuid),
    'expired',
    'REC-LATE-03: Late payment never resurrects expired booking hold'
);

-- 8. Amount mismatch & Currency mismatch
with amt_mis as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-amtmis-001', 'payment.succeeded',
        'eeee3333-3333-3333-3333-333333333333'::uuid, 'sess_rec_mis_001', 'tx_ph_003',
        'succeeded', 100, 'LKR', 'hash-evt-amtmis-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'reconciliation_outcome' from amt_mis),
    'amount_mismatch',
    'REC-MIS-01: Observed amount != expected amount records amount_mismatch'
);

with cur_mis as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-curmis-001', 'payment.succeeded',
        'eeee3333-3333-3333-3333-333333333333'::uuid, 'sess_rec_mis_001', 'tx_ph_003',
        'succeeded', 125000, 'USD', 'hash-evt-curmis-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'reconciliation_outcome' from cur_mis),
    'currency_mismatch',
    'REC-MIS-02: Observed currency != expected currency records currency_mismatch'
);

-- 9. Missing payment intent
with missing_rec as (
    select private.reconcile_payment_webhook_event(
        'payhere', 'evt-rec-missing-001', 'payment.succeeded',
        '99999999-9999-9999-9999-999999999999'::uuid, 'sess_unknown', 'tx_unknown',
        'succeeded', 10000, 'LKR', 'hash-evt-missing-001', '{}'::jsonb
    ) as res
)
select is(
    (select res->>'reconciliation_outcome' from missing_rec),
    'manual_review_required',
    'REC-UNK-01: Unknown payment intent routes to manual_review_required'
);

-- 10. Direct client mutation protection
select throws_ok(
    $$
    set local role authenticated;
    insert into public.payment_webhook_events (provider_code, provider_event_id, event_type)
    values ('payhere', 'evt-hack-001', 'payment.succeeded');
    $$,
    '42501', null,
    'REC-RLS-01: Authenticated user cannot insert into payment_webhook_events'
);

reset role;

select throws_ok(
    $$
    set local role authenticated;
    insert into public.payment_reconciliations (payment_intent_id, booking_id, outcome, expected_amount_minor_units, observed_amount_minor_units, currency)
    values ('eeee1111-1111-1111-1111-111111111111'::uuid, 'dddd1111-1111-1111-1111-111111111111'::uuid, 'matched_confirmed', 250000, 250000, 'LKR');
    $$,
    '42501', null,
    'REC-RLS-02: Authenticated user cannot insert into payment_reconciliations'
);

reset role;

select is(
    (select count(*)::integer from public.payment_webhook_events where provider_event_id = 'evt-rec-ok-001'),
    1,
    'REC-EVT-01: Exactly one webhook event persisted for replayed event ID'
);

select * from finish();

rollback;
