-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Task 05.4.1: Payment Foundation Database, RLS & Constraint Verification
-- File: supabase/tests/feature_05_4_payment_security.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(16);

-- 1. Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-0000000000a1', 'alice.pay@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-0000000000b2', 'bob.pay@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-pay-test-01', 'op-pay', 'n1', 'Colombo', 'n2', 'Kandy',
    now() + interval '5 days', now() + interval '5 days 3 hours', 'PAY-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key
) values (
    'aaaa1111-1111-1111-1111-111111111111'::uuid,
    '00000000-0000-0000-0000-0000000000a1'::uuid,
    'dep-pay-test-01', 2, 'q-pay-1', 250000, 'LKR', 'held', 'idem-pay-booking-0001'
) on conflict (id) do nothing;

insert into public.payment_intents (
    id, booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key
) values (
    'bbbb2222-2222-2222-2222-222222222222'::uuid,
    'aaaa1111-1111-1111-1111-111111111111'::uuid,
    '00000000-0000-0000-0000-0000000000a1'::uuid,
    250000, 'LKR', 'payhere', 'pending', 'idem-pay-intent-0001'
) on conflict (id) do nothing;

-- 2. Anonymous caller checks
set local role anon;

select throws_ok(
    $$ select * from public.payment_intents $$,
    '42501', null,
    'PAY-RLS-01: anon cannot read payment_intents'
);

select throws_ok(
    $$ select * from public.payment_webhook_events $$,
    '42501', null,
    'PAY-RLS-02: anon cannot read payment_webhook_events'
);

select throws_ok(
    $$ select * from public.payment_reconciliations $$,
    '42501', null,
    'PAY-RLS-03: anon cannot read payment_reconciliations'
);

-- 3. Authenticated Bob cannot read Alice's payment_intents or mutate anything
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

select is_empty(
    $$ select * from public.payment_intents $$,
    'PAY-RLS-04: Bob cannot read Alice payment_intents'
);

select throws_ok(
    $$ insert into public.payment_intents (booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key)
       values ('aaaa1111-1111-1111-1111-111111111111'::uuid, '00000000-0000-0000-0000-0000000000b2'::uuid, 1, 'LKR', 'payhere', 'succeeded', 'idem-hack-0001') $$,
    '42501', null,
    'PAY-RLS-05: authenticated client cannot INSERT into payment_intents'
);

select throws_ok(
    $$ update public.payment_intents set status = 'succeeded' where id = 'bbbb2222-2222-2222-2222-222222222222'::uuid $$,
    '42501', null,
    'PAY-RLS-06: authenticated client cannot UPDATE payment_intents'
);

select throws_ok(
    $$ delete from public.payment_intents where id = 'bbbb2222-2222-2222-2222-222222222222'::uuid $$,
    '42501', null,
    'PAY-RLS-07: authenticated client cannot DELETE payment_intents'
);

select throws_ok(
    $$ select * from public.payment_webhook_events $$,
    '42501', null,
    'PAY-RLS-08: authenticated client cannot read payment_webhook_events'
);

select throws_ok(
    $$ select * from public.payment_reconciliations $$,
    '42501', null,
    'PAY-RLS-09: authenticated client cannot read payment_reconciliations'
);

-- 4. Authenticated Alice CAN read her own payment_intent
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';

select isnt_empty(
    $$ select * from public.payment_intents where id = 'bbbb2222-2222-2222-2222-222222222222'::uuid $$,
    'PAY-RLS-10: Alice can read her own payment_intent'
);

-- 5. Constraint & uniqueness checks as service_role/postgres
reset role;

select throws_ok(
    $$ insert into public.payment_intents (booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key)
       values ('aaaa1111-1111-1111-1111-111111111111'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid, 0, 'LKR', 'payhere', 'pending', 'idem-zero-amt-0001') $$,
    '23514', null,
    'PAY-CONST-01: rejects zero or negative amount_minor_units'
);

select throws_ok(
    $$ insert into public.payment_intents (booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key)
       values ('aaaa1111-1111-1111-1111-111111111111'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid, 1000, 'XYZ', 'payhere', 'pending', 'idem-bad-curr-0001') $$,
    '23514', null,
    'PAY-CONST-02: rejects unsupported currency code'
);

select throws_ok(
    $$ insert into public.payment_intents (booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key)
       values ('aaaa1111-1111-1111-1111-111111111111'::uuid, '00000000-0000-0000-0000-0000000000a1'::uuid, 250000, 'LKR', 'payhere', 'pending', 'idem-pay-intent-0001') $$,
    '23505', null,
    'PAY-CONST-03: enforces unique (user_id, idempotency_key) on payment_intents'
);

insert into public.payment_webhook_events (provider_code, provider_event_id, event_type, payment_intent_id, signature_verified)
values ('payhere', 'evt-payhere-001', 'payment.succeeded', 'bbbb2222-2222-2222-2222-222222222222'::uuid, true);

select throws_ok(
    $$ insert into public.payment_webhook_events (provider_code, provider_event_id, event_type)
       values ('payhere', 'evt-payhere-001', 'payment.succeeded') $$,
    '23505', null,
    'PAY-CONST-04: enforces unique (provider_code, provider_event_id) for webhook replay protection'
);

select ok(
    (select count(*) = 0 from information_schema.columns
     where table_schema = 'public' and table_name = 'payment_intents'
       and column_name in ('card_number', 'pan', 'cvv', 'cvc', 'pin', 'track_data')),
    'PAY-PCI-01: payment_intents contains zero raw card/CVV/PIN columns'
);

select ok(
    (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'payment_webhook_events'),
    'PAY-RLS-11: RLS is enabled on payment_webhook_events'
);

select * from finish();

rollback;
