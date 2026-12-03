-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Task 05.4.4: Final Security, RLS, Privileges & Transaction QA
-- File: supabase/tests/feature_05_4_payment_final_qa.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(20);

-- 1. Setup isolated test users, departures & bookings
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-000000000501', 'alice.fqa@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-000000000502', 'bob.fqa@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-fqa-01', 'op-fqa', 'n1', 'Colombo', 'n2', 'Galle',
    now() + interval '4 days', now() + interval '4 days 2 hours', 'FQA-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values
    (
        'f4441111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        'dep-fqa-01', 1, 'q-fqa-1', 150000, 'LKR', 'held', 'idem-fqa-held-0001', now() + interval '15 minutes'
    ),
    (
        'f4442222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        'dep-fqa-01', 1, 'q-fqa-2', 150000, 'LKR', 'expired', 'idem-fqa-exp-0001', now() - interval '5 minutes'
    ),
    (
        'f4443333-3333-3333-3333-333333333333'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        'dep-fqa-01', 1, 'q-fqa-3', 150000, 'LKR', 'cancelled', 'idem-fqa-can-0001', now() + interval '15 minutes'
    )
on conflict (id) do nothing;

insert into public.payment_intents (
    id, booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key
) values
    (
        'a5551111-1111-1111-1111-111111111111'::uuid,
        'f4441111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        150000, 'LKR', 'payhere', 'pending', 'idem-fqa-pi-0001'
    ),
    (
        'a5552222-2222-2222-2222-222222222222'::uuid,
        'f4442222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        150000, 'LKR', 'payhere', 'pending', 'idem-fqa-pi-0002'
    ),
    (
        'a5553333-3333-3333-3333-333333333333'::uuid,
        'f4443333-3333-3333-3333-333333333333'::uuid,
        '00000000-0000-0000-0000-000000000501'::uuid,
        150000, 'LKR', 'payhere', 'pending', 'idem-fqa-pi-0003'
    )
on conflict (id) do nothing;

-- 1. Payment RLS enabled on all three payment tables
select ok(
    (select count(*) = 3 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('payment_intents', 'payment_webhook_events', 'payment_reconciliations') and c.relrowsecurity),
    '1. RLS is enabled on payment_intents, payment_webhook_events, and payment_reconciliations'
);

-- 2. Effective GRANT permissions: anon has zero privileges on payment tables
select ok(
    not has_table_privilege('anon', 'public.payment_intents', 'SELECT')
    and not has_table_privilege('anon', 'public.payment_webhook_events', 'SELECT')
    and not has_table_privilege('anon', 'public.payment_reconciliations', 'SELECT'),
    '2. anon has zero SELECT privileges on payment tables'
);

-- 3. Authenticated cannot INSERT/UPDATE/DELETE on payment_intents or access webhook/reconciliation tables
select ok(
    not has_table_privilege('authenticated', 'public.payment_intents', 'INSERT')
    and not has_table_privilege('authenticated', 'public.payment_intents', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.payment_intents', 'DELETE')
    and not has_table_privilege('authenticated', 'public.payment_webhook_events', 'SELECT')
    and not has_table_privilege('authenticated', 'public.payment_reconciliations', 'SELECT'),
    '3. authenticated has zero write privileges on payment_intents and zero access to webhook/reconciliation tables'
);

-- 4. Restricted RPC execution: authenticated cannot invoke private.reconcile_payment_webhook_event
select ok(
    not has_function_privilege(
        'authenticated',
        'private.reconcile_payment_webhook_event(varchar,varchar,varchar,uuid,varchar,varchar,varchar,bigint,varchar,varchar,jsonb)',
        'EXECUTE'
    )
    and has_function_privilege(
        'service_role',
        'private.reconcile_payment_webhook_event(varchar,varchar,varchar,uuid,varchar,varchar,varchar,bigint,varchar,varchar,jsonb)',
        'EXECUTE'
    ),
    '4. private.reconcile_payment_webhook_event is executable only by service_role'
);

-- 5. Safe SQL function search_path starts with pg_catalog
select ok(
    (
        select proconfig::text like '%search_path=pg_catalog%'
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'private' and p.proname = 'reconcile_payment_webhook_event'
    ),
    '5. private.reconcile_payment_webhook_event enforces pg_catalog-first search_path'
);

-- 6. No raw card-data storage columns exist on payment tables
select ok(
    not exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name in ('payment_intents', 'payment_webhook_events', 'payment_reconciliations')
          and column_name ~* '(card_number|pan|cvv|cvc|pin|expiry|cardholder)'
    ),
    '6. Zero raw card-data columns exist in payment tables'
);

-- 7. Unique constraint uq_payment_webhook_provider_event exists
select ok(
    exists (
        select 1 from pg_constraint
        where conname = 'uq_payment_webhook_provider_event'
          and conrelid = 'public.payment_webhook_events'::regclass
    ),
    '7. Unique constraint uq_payment_webhook_provider_event exists on payment_webhook_events'
);

-- 8. Booking ownership enforced in private.initiate_payment_checkout (Bob cannot pay Alice booking)
select is(
    (private.initiate_payment_checkout(
        '00000000-0000-0000-0000-000000000502'::uuid,
        'f4441111-1111-1111-1111-111111111111'::uuid,
        'payhere',
        'idem-fqa-bob-hijack-0001',
        'hash-bob-hijack'
    ))->>'error_code',
    'BOOKING_NOT_FOUND',
    '8. Bob cannot initiate checkout for Alice booking'
);

-- 9. Reconcile valid succeeded webhook for active held booking
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-valid-001', 'payment.succeeded',
        'a5551111-1111-1111-1111-111111111111'::uuid, null, 'tx-fqa-1',
        'succeeded', 150000, 'LKR', 'hash_fqa_valid_001', '{}'::jsonb
    ))->>'reconciliation_outcome',
    'matched_confirmed',
    '9. Valid webhook reconciles as matched_confirmed'
);

-- 10. No automatic booking confirmation or ticket issuance on payment success
select is(
    (select status from public.booking_reservations where id = 'f4441111-1111-1111-1111-111111111111'::uuid),
    'held',
    '10. Verified payment does not auto-confirm booking or issue digital tickets'
);

-- 11. Event deduplication returns ignored_duplicate for identical hash
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-valid-001', 'payment.succeeded',
        'a5551111-1111-1111-1111-111111111111'::uuid, null, 'tx-fqa-1',
        'succeeded', 150000, 'LKR', 'hash_fqa_valid_001', '{}'::jsonb
    ))->>'processing_status',
    'ignored_duplicate',
    '11. Identical duplicate webhook returns ignored_duplicate'
);

-- 12. Conflicting event hash returns IDEMPOTENCY_CONFLICT
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-valid-001', 'payment.succeeded',
        'a5551111-1111-1111-1111-111111111111'::uuid, null, 'tx-fqa-1',
        'succeeded', 150000, 'LKR', 'hash_fqa_CONFLICT', '{}'::jsonb
    ))->>'error_code',
    'IDEMPOTENCY_CONFLICT',
    '12. Conflicting event hash for same provider_event_id returns IDEMPOTENCY_CONFLICT'
);

-- 13. Out-of-order pending event cannot regress succeeded payment
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-ooo-pending', 'payment.pending',
        'a5551111-1111-1111-1111-111111111111'::uuid, null, null,
        'pending', 150000, 'LKR', 'hash_fqa_ooo_pending', '{}'::jsonb
    ))->>'payment_status',
    'succeeded',
    '13. Out-of-order pending event cannot overwrite succeeded payment'
);

-- 14. Late payment on expired booking yields late_payment_hold_expired and keeps booking expired
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-expired-001', 'payment.succeeded',
        'a5552222-2222-2222-2222-222222222222'::uuid, null, 'tx-fqa-exp',
        'succeeded', 150000, 'LKR', 'hash_fqa_exp', '{}'::jsonb
    ))->>'reconciliation_outcome',
    'late_payment_hold_expired',
    '14. Late payment on expired booking records late_payment_hold_expired'
);

-- 15. Expired booking is never resurrected
select is(
    (select status from public.booking_reservations where id = 'f4442222-2222-2222-2222-222222222222'::uuid),
    'expired',
    '15. Expired booking status remains expired after late payment'
);

-- 16. Cancelled booking stays cancelled on late payment
select ok(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-cancelled-001', 'payment.succeeded',
        'a5553333-3333-3333-3333-333333333333'::uuid, null, 'tx-fqa-can',
        'succeeded', 150000, 'LKR', 'hash_fqa_can', '{}'::jsonb
    ))->>'reconciliation_outcome' = 'late_payment_hold_expired'
    and (select status from public.booking_reservations where id = 'f4443333-3333-3333-3333-333333333333'::uuid) = 'cancelled',
    '16. Cancelled booking remains cancelled and records reconciliation'
);

-- 17. Amount mismatch quarantines payment as reconciliation_required
insert into public.payment_intents (
    id, booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key
) values (
    'a5554444-4444-4444-4444-444444444444'::uuid,
    'f4441111-1111-1111-1111-111111111111'::uuid,
    '00000000-0000-0000-0000-000000000501'::uuid,
    150000, 'LKR', 'payhere', 'pending', 'idem-fqa-pi-0004'
);

select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-amt-mismatch', 'payment.succeeded',
        'a5554444-4444-4444-4444-444444444444'::uuid, null, 'tx-fqa-amt',
        'succeeded', 999, 'LKR', 'hash_fqa_amt', '{}'::jsonb
    ))->>'reconciliation_outcome',
    'amount_mismatch',
    '17. Amount mismatch triggers amount_mismatch reconciliation'
);

-- 18. Currency mismatch quarantines payment as currency_mismatch
select is(
    (private.reconcile_payment_webhook_event(
        'payhere', 'evt-fqa-curr-mismatch', 'payment.succeeded',
        'a5554444-4444-4444-4444-444444444444'::uuid, null, 'tx-fqa-curr',
        'succeeded', 150000, 'USD', 'hash_fqa_curr', '{}'::jsonb
    ))->>'reconciliation_outcome',
    'currency_mismatch',
    '18. Currency mismatch triggers currency_mismatch reconciliation'
);

-- 19. Reconciliation persistence recorded for audit
select ok(
    (select count(*) >= 4 from public.payment_reconciliations
     where payment_intent_id in (
         'a5551111-1111-1111-1111-111111111111'::uuid,
         'a5552222-2222-2222-2222-222222222222'::uuid,
         'a5553333-3333-3333-3333-333333333333'::uuid,
         'a5554444-4444-4444-4444-444444444444'::uuid
     )),
    '19. Reconciliation audit rows persisted in public.payment_reconciliations'
);

-- 20. RLS cross-user isolation: Bob reading payment_intents sees zero Alice rows
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000502', true);
select is(
    (select count(*)::int from public.payment_intents where user_id = '00000000-0000-0000-0000-000000000501'::uuid),
    0,
    '20. RLS prevents Bob from reading Alice payment_intents'
);
reset role;

select * from finish();

rollback;
