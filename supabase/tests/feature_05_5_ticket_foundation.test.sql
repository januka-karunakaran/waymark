-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Task 05.5.1: Ticket Foundation Schema, RLS, Privileges & Eligibility pgTAP
-- File: supabase/tests/feature_05_5_ticket_foundation.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(12);

-- Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-000000000601', 'alice.tkt@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-000000000602', 'bob.tkt@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-tkt-01', 'op-tkt', 'n1', 'Colombo', 'n2', 'Kandy',
    now() + interval '5 days', now() + interval '5 days 3 hours', 'TKT-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values
    (
        'e5551111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-000000000601'::uuid,
        'dep-tkt-01', 1, 'q-tkt-1', 150000, 'LKR', 'held', 'idem-tkt-held-0001', now() + interval '15 minutes'
    ),
    (
        'e5552222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-000000000601'::uuid,
        'dep-tkt-01', 1, 'q-tkt-2', 150000, 'LKR', 'confirmed', 'idem-tkt-conf-0001', null
    )
on conflict (id) do nothing;

-- 1. RLS enabled on all three ticket tables
select ok(
    (select count(*) = 3 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('digital_tickets', 'ticket_issuance_records', 'ticket_verification_events') and c.relrowsecurity),
    '1. RLS enabled on digital_tickets, ticket_issuance_records, and ticket_verification_events'
);

-- 2. anon has zero privileges on ticket tables
select ok(
    not has_table_privilege('anon', 'public.digital_tickets', 'SELECT')
    and not has_table_privilege('anon', 'public.ticket_issuance_records', 'SELECT')
    and not has_table_privilege('anon', 'public.ticket_verification_events', 'SELECT'),
    '2. anon has zero privileges on ticket tables'
);

-- 3. authenticated has zero write privileges on digital_tickets and zero access to internal tables
select ok(
    not has_table_privilege('authenticated', 'public.digital_tickets', 'INSERT')
    and not has_table_privilege('authenticated', 'public.digital_tickets', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.digital_tickets', 'DELETE')
    and not has_table_privilege('authenticated', 'public.ticket_issuance_records', 'SELECT')
    and not has_table_privilege('authenticated', 'public.ticket_verification_events', 'SELECT'),
    '3. authenticated cannot mutate digital_tickets or read internal ticket tables'
);

-- 4. private.evaluate_ticket_issuance_eligibility restricted strictly to service_role
select ok(
    not has_function_privilege(
        'authenticated',
        'private.evaluate_ticket_issuance_eligibility(uuid,uuid,varchar,varchar,boolean)',
        'EXECUTE'
    )
    and has_function_privilege(
        'service_role',
        'private.evaluate_ticket_issuance_eligibility(uuid,uuid,varchar,varchar,boolean)',
        'EXECUTE'
    ),
    '4. Eligibility gate RPC is executable only by service_role'
);

-- 5. No signing private key columns exist on digital_tickets
select ok(
    not exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'digital_tickets'
          and column_name ~* '(private_key|signing_secret|hmac_secret|raw_qr_secret)'
    ),
    '5. Zero signing private key columns exist on digital_tickets'
);

-- 6. Unconfigured issuer rejected
select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000601'::uuid,
        'e5552222-2222-2222-2222-222222222222'::uuid,
        'pax-1', 'unconfigured', true
    ))->>'error_code',
    'NOT_CONFIGURED',
    '6. Unconfigured issuer is rejected'
);

-- 7. Held booking cannot issue ticket
select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000601'::uuid,
        'e5551111-1111-1111-1111-111111111111'::uuid,
        'pax-1', 'op-sltb-01', true
    ))->>'error_code',
    'BOOKING_NOT_ELIGIBLE',
    '7. Held booking is rejected by eligibility gate'
);

-- 8. Confirmed booking without succeeded payment is rejected
select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000601'::uuid,
        'e5552222-2222-2222-2222-222222222222'::uuid,
        'pax-1', 'op-sltb-01', true
    ))->>'error_code',
    'PAYMENT_VERIFICATION_REQUIRED',
    '8. Confirmed booking without verified payment is rejected'
);

-- 9. Confirmed booking + succeeded payment + authorized issuer is eligible
insert into public.payment_intents (
    id, booking_id, user_id, amount_minor_units, currency, provider_code, status, idempotency_key
) values (
    'b5552222-2222-2222-2222-222222222222'::uuid,
    'e5552222-2222-2222-2222-222222222222'::uuid,
    '00000000-0000-0000-0000-000000000601'::uuid,
    150000, 'LKR', 'payhere', 'succeeded', 'idem-tkt-pi-0001'
);

select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000601'::uuid,
        'e5552222-2222-2222-2222-222222222222'::uuid,
        'pax-1', 'op-sltb-01', true
    ))->>'eligible',
    'true',
    '9. Confirmed booking with succeeded payment and valid issuer is eligible'
);

-- 10. Bob cannot evaluate/issue ticket for Alice booking
select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000602'::uuid,
        'e5552222-2222-2222-2222-222222222222'::uuid,
        'pax-1', 'op-sltb-01', true
    ))->>'error_code',
    'FORBIDDEN',
    '10. Cross-user ticket eligibility check is forbidden'
);

-- 11. Duplicate entitlement rejected once ticket exists
insert into public.digital_tickets (
    id, booking_id, departure_id, user_id, entitlement_key,
    passenger_display_name, passenger_type, issuing_authority,
    valid_from, valid_until, status, credential_version, verification_key_id, credential_digest
) values (
    'c5552222-2222-2222-2222-222222222222'::uuid,
    'e5552222-2222-2222-2222-222222222222'::uuid,
    'dep-tkt-01',
    '00000000-0000-0000-0000-000000000601'::uuid,
    'pax-1', 'Alice', 'adult', 'op-sltb-01',
    now(), now() + interval '5 days', 'valid', 1, 'key-v1', 'digest-tkt-001'
);

select is(
    (private.evaluate_ticket_issuance_eligibility(
        '00000000-0000-0000-0000-000000000601'::uuid,
        'e5552222-2222-2222-2222-222222222222'::uuid,
        'pax-1', 'op-sltb-01', true
    ))->>'error_code',
    'DUPLICATE_ISSUANCE',
    '11. Duplicate ticket issuance for same entitlement is rejected'
);

-- 12. RLS prevents Bob from reading Alice digital ticket
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000602', true);
select is(
    (select count(*)::int from public.digital_tickets where user_id = '00000000-0000-0000-0000-000000000601'::uuid),
    0,
    '12. RLS prevents Bob from reading Alice digital tickets'
);
reset role;

select * from finish();

rollback;
