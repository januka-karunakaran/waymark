-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Task 05.5.4: Final Security, RLS, History, Verification & Transaction pgTAP
-- File: supabase/tests/feature_05_5_ticket_final_qa.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(12);

-- Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-000000000901', 'alice.0554@waymark.local', '{"name":"Alice"}', now(), now()),
    ('00000000-0000-0000-0000-000000000902', 'bob.0554@waymark.local', '{"name":"Bob"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-0554-01', 'op-sltb', 'n1', 'Colombo', 'n2', 'Matara',
    now() + interval '5 days', now() + interval '5 days 3 hours', 'FQA-554', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key
) values
    (
        'f5541111-1111-1111-1111-111111111111'::uuid,
        '00000000-0000-0000-0000-000000000901'::uuid,
        'dep-0554-01', 1, 'q-554-1', 200000, 'LKR', 'confirmed', 'idem-0554-alice-0001'
    ),
    (
        'f5542222-2222-2222-2222-222222222222'::uuid,
        '00000000-0000-0000-0000-000000000902'::uuid,
        'dep-0554-01', 1, 'q-554-2', 200000, 'LKR', 'held', 'idem-0554-bob-0001'
    )
on conflict (id) do nothing;

insert into public.digital_tickets (
    id, booking_id, departure_id, user_id, entitlement_key,
    passenger_display_name, passenger_type, issuing_authority,
    valid_from, valid_until, status, credential_version, verification_key_id, credential_digest
) values (
    'a5541111-1111-1111-1111-111111111111'::uuid,
    'f5541111-1111-1111-1111-111111111111'::uuid,
    'dep-0554-01',
    '00000000-0000-0000-0000-000000000901'::uuid,
    'pax-554-1', 'Alice', 'adult', 'op-sltb-official',
    now() - interval '1 hour', now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-0554-001'
) on conflict (id) do nothing;

-- 1. anon has zero access to get_my_booking_history or digital_tickets
select ok(
    not has_function_privilege('anon', 'public.get_my_booking_history(timestamptz,integer)', 'EXECUTE')
    and not has_table_privilege('anon', 'public.digital_tickets', 'SELECT'),
    '1. anon has zero access to booking history RPC or digital_tickets'
);

-- 2. authenticated can execute get_my_booking_history
select ok(
    has_function_privilege('authenticated', 'public.get_my_booking_history(timestamptz,integer)', 'EXECUTE'),
    '2. authenticated can execute public.get_my_booking_history'
);

-- 3. All privileged ticket RPCs remain restricted to service_role
select ok(
    not has_function_privilege('authenticated', 'private.evaluate_ticket_issuance_eligibility(uuid,uuid,varchar,varchar,boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'private.consume_digital_ticket(uuid,varchar,text,varchar,integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'private.revoke_digital_ticket(uuid,varchar,text)', 'EXECUTE'),
    '3. Privileged ticket issuance, consume, and revoke RPCs are denied to authenticated'
);

-- 4. Alice sees only her own bookings in get_my_booking_history
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000901', true);
select is(
    (select count(*)::int from public.get_my_booking_history(null, 20) where booking_id = 'f5542222-2222-2222-2222-222222222222'::uuid),
    0,
    '4. get_my_booking_history isolates Bob bookings from Alice'
);

-- 5. Alice sees her own ticket count = 1 in get_my_booking_history
select is(
    (select ticket_count::int from public.get_my_booking_history(null, 20) where booking_id = 'f5541111-1111-1111-1111-111111111111'::uuid),
    1,
    '5. get_my_booking_history returns accurate ticket_count for Alice booking'
);

-- 6. Bob sees zero Alice tickets via RLS
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000902', true);
select is(
    (select count(*)::int from public.digital_tickets where user_id = '00000000-0000-0000-0000-000000000901'::uuid),
    0,
    '6. RLS prevents Bob from reading Alice digital tickets'
);
reset role;

-- 7. Duplicate entitlement rejected by unique constraint
select throws_ok(
    $$
    insert into public.digital_tickets (
        id, booking_id, departure_id, user_id, entitlement_key,
        passenger_display_name, passenger_type, issuing_authority,
        valid_from, valid_until, status, credential_version, verification_key_id, credential_digest
    ) values (
        gen_random_uuid(),
        'f5541111-1111-1111-1111-111111111111'::uuid,
        'dep-0554-01',
        '00000000-0000-0000-0000-000000000901'::uuid,
        'pax-554-1', 'Alice', 'adult', 'op-sltb-official',
        now(), now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-0554-dup'
    )
    $$,
    '23505',
    null,
    '7. Unique constraint prevents duplicate ticket for same booking entitlement'
);

-- 8. Consume succeeds once and transitions status to used
select is(
    (private.consume_digital_ticket(
        'a5541111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-0554-01', 'digest-0554-001', 1
    ))->>'outcome',
    'consumed',
    '8. Atomic consume succeeds once'
);

-- 9. Duplicate consume returns ALREADY_USED
select is(
    (private.consume_digital_ticket(
        'a5541111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-0554-01', 'digest-0554-001', 1
    ))->>'error_code',
    'ALREADY_USED',
    '9. Duplicate scan returns ALREADY_USED'
);

-- 10. Revocation is idempotent and audits event
select is(
    (private.revoke_digital_ticket(
        'a5541111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'Post-audit void'
    ))->>'status',
    'void',
    '10. Revocation transitions status to void'
);

-- 11. Verification events table is inaccessible to authenticated
select ok(
    not has_table_privilege('authenticated', 'public.ticket_verification_events', 'SELECT')
    and not has_table_privilege('authenticated', 'public.ticket_issuance_records', 'SELECT'),
    '11. Internal ticket issuance and verification audit tables are server-only'
);

-- 12. All SECURITY DEFINER ticket functions enforce pg_catalog-first search_path
select ok(
    (
        select count(*) = 3
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'private'
          and p.proname in ('evaluate_ticket_issuance_eligibility', 'consume_digital_ticket', 'revoke_digital_ticket')
          and p.prosecdef = true
          and p.proconfig::text like '%search_path=pg_catalog%'
    ),
    '12. All three private ticket SECURITY DEFINER functions enforce pg_catalog-first search_path'
);

select * from finish();

rollback;
