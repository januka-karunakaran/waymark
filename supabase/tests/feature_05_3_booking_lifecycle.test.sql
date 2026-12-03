-- ============================================================================
-- Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
-- Task 05.3.3: Cancellation, Hold Expiry & Booking Lifecycle Verification
-- File: supabase/tests/feature_05_3_booking_lifecycle.test.sql
-- Description: pgTAP transaction-isolated test suite covering:
--   1. Atomic cancellation & exact inventory release
--   2. Ownership enforcement & anti-enumeration
--   3. Terminal & non-cancellable state protections
--   4. Hold expiration worker (overdue, active, empty batch, missing inventory)
--   5. Privilege & RLS hardening on private lifecycle functions
--   6. Idempotent replay after terminal transition (never resurrects hold)
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(28);

-- ============================================================================
-- 1. SETUP TEST FIXTURES
-- ============================================================================

insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-0000000000a1', 'alice.lifecycle@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-0000000000b2', 'bob.lifecycle@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-lifecycle-test-101', 'op-test-rail', 'node-colombo', 'Colombo Fort', 'node-galle', 'Galle Terminal',
    now() + interval '5 days', now() + interval '5 days 2 hours', 'EXP-501', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.departure_inventory (
    departure_id, total_capacity, allocated_capacity, held_capacity
) values (
    'dep-lifecycle-test-101', 20, 0, 0
) on conflict (departure_id) do nothing;

-- ============================================================================
-- 2. PRIVILEGE HARDENING & SCHEMA ISOLATION TESTS
-- ============================================================================

select is(
    has_function_privilege('anon', 'private.cancel_reservation_hold(uuid, uuid, text)', 'EXECUTE'),
    false,
    'SEC-01: anon cannot execute private.cancel_reservation_hold'
);

select is(
    has_function_privilege('authenticated', 'private.cancel_reservation_hold(uuid, uuid, text)', 'EXECUTE'),
    false,
    'SEC-02: authenticated cannot execute private.cancel_reservation_hold directly'
);

select is(
    has_function_privilege('anon', 'private.expire_reservation_holds(integer)', 'EXECUTE'),
    false,
    'SEC-03: anon cannot execute private.expire_reservation_holds'
);

select is(
    has_function_privilege('authenticated', 'private.expire_reservation_holds(integer)', 'EXECUTE'),
    false,
    'SEC-04: authenticated cannot execute private.expire_reservation_holds'
);

select is(
    has_function_privilege('service_role', 'private.cancel_reservation_hold(uuid, uuid, text)', 'EXECUTE'),
    true,
    'SEC-05: service_role can execute private.cancel_reservation_hold'
);

select is(
    has_function_privilege('service_role', 'private.expire_reservation_holds(integer)', 'EXECUTE'),
    true,
    'SEC-06: service_role can execute private.expire_reservation_holds'
);

-- ============================================================================
-- 3. ATOMIC CANCELLATION & INVENTORY RELEASE TESTS
-- ============================================================================

-- Create a 3-passenger held booking for Alice via create_reservation_hold
with hold_res as (
    select public.create_reservation_hold(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-lifecycle-test-101',
        3,
        'quote-lifecycle-001',
        450000,
        'LKR',
        'idem-lifecycle-cancel-001',
        'req_lifecycle_hash_001',
        900
    ) as res
)
select is(
    (select res->>'success' from hold_res),
    'true',
    'CANC-01: Alice creates 3-passenger held reservation'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    3,
    'CANC-02: held_capacity is 3 after Alice reservation'
);

-- Bob attempts to cancel Alice's booking -> BOOKING_NOT_FOUND
with alice_b as (
    select id from public.booking_reservations
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-lifecycle-cancel-001'
),
bob_cancel as (
    select private.cancel_reservation_hold(
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        (select id from alice_b),
        'Unauthorized attempt'
    ) as res
)
select is(
    (select res->>'error_code' from bob_cancel),
    'BOOKING_NOT_FOUND',
    'CANC-03: Bob cannot cancel Alice booking (returns BOOKING_NOT_FOUND)'
);

-- Alice cancels her own booking -> cancelled & held_capacity becomes 0
with alice_b as (
    select id from public.booking_reservations
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-lifecycle-cancel-001'
),
alice_cancel as (
    select private.cancel_reservation_hold(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        (select id from alice_b),
        'User changed plans'
    ) as res
)
select is(
    (select res->'booking'->>'status' from alice_cancel),
    'cancelled',
    'CANC-04: Alice cancellation transitions booking to cancelled'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    0,
    'CANC-05: held_capacity returns to 0 after Alice cancellation'
);

-- Repeat cancellation by Alice -> INVALID_STATE_TRANSITION, no double release
with alice_b as (
    select id from public.booking_reservations
    where user_id = '00000000-0000-0000-0000-0000000000a1'::uuid
      and idempotency_key = 'idem-lifecycle-cancel-001'
),
repeat_cancel as (
    select private.cancel_reservation_hold(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        (select id from alice_b),
        'Duplicate click'
    ) as res
)
select is(
    (select res->>'error_code' from repeat_cancel),
    'INVALID_STATE_TRANSITION',
    'CANC-06: Repeat cancellation rejected with INVALID_STATE_TRANSITION'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    0,
    'CANC-07: held_capacity remains 0 (no negative capacity or double release)'
);

-- ============================================================================
-- 4. IDEMPOTENCY AFTER TERMINAL TRANSITION (NO RESURRECTION)
-- ============================================================================

with replay_res as (
    select public.create_reservation_hold(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        'dep-lifecycle-test-101',
        3,
        'quote-lifecycle-001',
        450000,
        'LKR',
        'idem-lifecycle-cancel-001',
        'req_lifecycle_hash_001',
        900
    ) as res
)
select is(
    (select res->'booking'->>'status' from replay_res),
    'cancelled',
    'IDEM-01: Replaying reserve idempotency key after cancellation returns cancelled, never held'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    0,
    'IDEM-02: Replaying reserve after cancellation allocates 0 capacity'
);

-- ============================================================================
-- 5. CONFIRMED BOOKING PROTECTION
-- ============================================================================

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values (
    '11111111-1111-1111-1111-111111111111'::uuid,
    '00000000-0000-0000-0000-0000000000a1'::uuid,
    'dep-lifecycle-test-101',
    2,
    'quote-confirmed-001',
    300000,
    'LKR',
    'confirmed',
    'idem-confirmed-booking-001',
    null
);

with conf_cancel as (
    select private.cancel_reservation_hold(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        '11111111-1111-1111-1111-111111111111'::uuid,
        'Attempt cancel confirmed'
    ) as res
)
select is(
    (select res->>'error_code' from conf_cancel),
    'INVALID_STATE_TRANSITION',
    'CONF-01: Confirmed booking cannot be cancelled via hold cancellation endpoint'
);

-- ============================================================================
-- 6. HOLD EXPIRATION WORKER TESTS
-- ============================================================================

-- Create an overdue hold (2 passengers) and an active hold (4 passengers)
insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values
    (
        '22222222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        'dep-lifecycle-test-101',
        2,
        'quote-overdue-001',
        300000,
        'LKR',
        'held',
        'idem-overdue-hold-001',
        now() - interval '5 minutes'
    ),
    (
        '33333333-3333-3333-3333-333333333333'::uuid,
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        'dep-lifecycle-test-101',
        4,
        'quote-active-001',
        600000,
        'LKR',
        'held',
        'idem-active-hold-001',
        now() + interval '10 minutes'
    );

update public.departure_inventory
set held_capacity = 6
where departure_id = 'dep-lifecycle-test-101';

with exp_res as (
    select private.expire_reservation_holds(50) as res
)
select is(
    (select (res->>'expired_count')::integer from exp_res),
    1,
    'EXP-01: Expiry worker expires exactly 1 overdue hold'
);

select is(
    (select status from public.booking_reservations where id = '22222222-2222-2222-2222-222222222222'::uuid),
    'expired',
    'EXP-02: Overdue booking status updated to expired'
);

select is(
    (select status from public.booking_reservations where id = '33333333-3333-3333-3333-333333333333'::uuid),
    'held',
    'EXP-03: Non-expired active hold remains held'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    4,
    'EXP-04: held_capacity reduced from 6 to 4 after overdue 2-seat hold expired'
);

-- Repeated expiry run processes 0 holds and leaves held_capacity at 4
with exp_res2 as (
    select private.expire_reservation_holds(50) as res
)
select is(
    (select (res->>'expired_count')::integer from exp_res2),
    0,
    'EXP-05: Repeated expiry run is idempotent (0 expired)'
);

select is(
    (select held_capacity from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    4,
    'EXP-06: held_capacity remains 4 after repeated expiry run'
);

-- Attempting to cancel already-expired booking fails with INVALID_STATE_TRANSITION
with exp_cancel as (
    select private.cancel_reservation_hold(
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        '22222222-2222-2222-2222-222222222222'::uuid,
        'Late cancel'
    ) as res
)
select is(
    (select res->>'error_code' from exp_cancel),
    'INVALID_STATE_TRANSITION',
    'EXP-07: Cancelling expired hold returns INVALID_STATE_TRANSITION'
);

-- ============================================================================
-- 7. AUTHORITATIVE BOOKING LOOKUP TESTS
-- ============================================================================

with lookup_ok as (
    select private.get_booking_for_user(
        '00000000-0000-0000-0000-0000000000b2'::uuid,
        '22222222-2222-2222-2222-222222222222'::uuid
    ) as res
)
select is(
    (select res->'booking'->>'status' from lookup_ok),
    'expired',
    'GET-01: Authoritative lookup returns persisted expired status for owner'
);

with lookup_denied as (
    select private.get_booking_for_user(
        '00000000-0000-0000-0000-0000000000a1'::uuid,
        '22222222-2222-2222-2222-222222222222'::uuid
    ) as res
)
select is(
    (select res->>'error_code' from lookup_denied),
    'BOOKING_NOT_FOUND',
    'GET-02: Cross-user booking lookup returns BOOKING_NOT_FOUND'
);

-- ============================================================================
-- 8. DIRECT CLIENT WRITE DEFENSE & INVENTORY BOUNDS
-- ============================================================================

select throws_ok(
    $$
    set local role authenticated;
    update public.booking_reservations set status = 'cancelled' where id = '33333333-3333-3333-3333-333333333333'::uuid;
    $$,
    '42501',
    null,
    'RLS-01: Direct client UPDATE on booking_reservations is denied'
);

reset role;

select throws_ok(
    $$
    set local role authenticated;
    update public.departure_inventory set held_capacity = 0 where departure_id = 'dep-lifecycle-test-101';
    $$,
    '42501',
    null,
    'RLS-02: Direct client UPDATE on departure_inventory is denied'
);

reset role;

select ok(
    (select held_capacity >= 0 and allocated_capacity >= 0 and (held_capacity + allocated_capacity) <= total_capacity
     from public.departure_inventory where departure_id = 'dep-lifecycle-test-101'),
    'INV-01: Inventory capacity invariants preserved after all lifecycle operations'
);

select * from finish();

rollback;
