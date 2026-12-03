-- ============================================================================
-- Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
-- Task 05.4.2: Checkout Sessions Database & Privilege Verification
-- File: supabase/tests/feature_05_4_checkout_sessions.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(12);

-- 1. Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-0000000000a1', 'alice.chk@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-0000000000b2', 'bob.chk@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-chk-test-01', 'op-chk', 'n1', 'Colombo', 'n2', 'Galle',
    now() + interval '5 days', now() + interval '5 days 2 hours', 'CHK-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values
    (
        'cccc1111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-chk-test-01', 2, 'q-chk-1', 350000, 'LKR', 'held', 'idem-chk-held-0001', now() + interval '15 minutes'
    ),
    (
        'cccc2222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-chk-test-01', 1, 'q-chk-2', 175000, 'LKR', 'held', 'idem-chk-overdue-0001', now() - interval '2 minutes'
    )
on conflict (id) do nothing;

-- 2. Privilege hardening checks
select is(
    has_function_privilege('anon', 'private.initiate_payment_checkout(uuid, uuid, varchar, varchar, varchar)', 'EXECUTE'),
    false,
    'CHK-SEC-01: anon cannot execute private.initiate_payment_checkout'
);

select is(
    has_function_privilege('authenticated', 'private.initiate_payment_checkout(uuid, uuid, varchar, varchar, varchar)', 'EXECUTE'),
    false,
    'CHK-SEC-02: authenticated cannot execute private.initiate_payment_checkout'
);

select is(
    has_function_privilege('service_role', 'private.initiate_payment_checkout(uuid, uuid, varchar, varchar, varchar)', 'EXECUTE'),
    true,
    'CHK-SEC-03: service_role can execute private.initiate_payment_checkout'
);

-- 3. Ownership check: Bob cannot initiate checkout for Alice's booking
with bob_attempt as (
    select private.initiate_payment_checkout(
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        'cccc1111-1111-1111-1111-111111111111'::uuid,
        'payhere',
        'idem-bob-steal-0001',
        'hash-bob-1'
    ) as res
)
select is(
    (select res->>'error_code' from bob_attempt),
    'BOOKING_NOT_FOUND',
    'CHK-OWN-01: Bob cannot initiate checkout for Alice booking'
);

-- 4. Expired hold check
with exp_attempt as (
    select private.initiate_payment_checkout(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'cccc2222-2222-2222-2222-222222222222'::uuid,
        'payhere',
        'idem-alice-exp-0001',
        'hash-exp-1'
    ) as res
)
select is(
    (select res->>'error_code' from exp_attempt),
    'HOLD_EXPIRED',
    'CHK-HOLD-01: Overdue hold rejected with HOLD_EXPIRED'
);

-- 5. Valid initiation derives authoritative amount & currency from booking
with ok_attempt as (
    select private.initiate_payment_checkout(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'cccc1111-1111-1111-1111-111111111111'::uuid,
        'payhere',
        'idem-alice-ok-00001',
        'hash-ok-1'
    ) as res
)
select is(
    (select (res->'payment_intent'->>'amountMinorUnits')::bigint from ok_attempt),
    350000::bigint,
    'CHK-AMT-01: Payment intent derives authoritative amount 350000 from booking'
);

-- 6. Idempotent replay returns same payment intent
with replay_attempt as (
    select private.initiate_payment_checkout(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'cccc1111-1111-1111-1111-111111111111'::uuid,
        'payhere',
        'idem-alice-ok-00001',
        'hash-ok-1'
    ) as res
)
select is(
    (select res->>'is_idempotent_replay' from replay_attempt),
    'true',
    'CHK-IDEM-01: Identical checkout retry returns is_idempotent_replay=true'
);

-- 7. Conflicting idempotency key rejected
with conflict_attempt as (
    select private.initiate_payment_checkout(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'cccc1111-1111-1111-1111-111111111111'::uuid,
        'payhere',
        'idem-alice-ok-00001',
        'hash-different'
    ) as res
)
select is(
    (select res->>'error_code' from conflict_attempt),
    'IDEMPOTENCY_CONFLICT',
    'CHK-IDEM-02: Conflicting request hash with same idempotencyKey returns IDEMPOTENCY_CONFLICT'
);

-- 8. Attach provider session & verify status lookup
with pi as (
    select id from public.payment_intents
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-alice-ok-00001'
),
attach as (
    select private.attach_provider_checkout_session(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        (select id from pi),
        'sess_payhere_001',
        now() + interval '15 minutes'
    ) as res
)
select is(
    (select res->'payment_intent'->>'status' from attach),
    'requires_action',
    'CHK-SESS-01: Attaching provider session transitions intent to requires_action'
);

with pi as (
    select id from public.payment_intents
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-alice-ok-00001'
),
lookup as (
    select private.get_payment_intent_for_user(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        (select id from pi)
    ) as res
)
select is(
    (select res->'payment_intent'->>'providerSessionId' from lookup),
    'sess_payhere_001',
    'CHK-GET-01: Authoritative lookup returns attached providerSessionId'
);

-- 9. Cross-user lookup denied
with pi as (
    select id from public.payment_intents
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-alice-ok-00001'
),
bob_lookup as (
    select private.get_payment_intent_for_user(
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        (select id from pi)
    ) as res
)
select is(
    (select res->>'error_code' from bob_lookup),
    'BOOKING_NOT_FOUND',
    'CHK-GET-02: Bob cannot look up Alice payment intent'
);

-- 10. Verify payment intent never auto-marks booking confirmed
select is(
    (select status from public.booking_reservations where id = 'cccc1111-1111-1111-1111-111111111111'::uuid),
    'held',
    'CHK-LIFE-01: Checkout initiation keeps booking status as held (never auto-confirms)'
);

select * from finish();

rollback;
