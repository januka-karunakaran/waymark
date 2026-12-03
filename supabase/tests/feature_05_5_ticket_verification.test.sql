-- ============================================================================
-- Waymark Mobile — Feature 05.5: Digital Tickets, Booking History & Final QA
-- Task 05.5.2: Atomic Ticket Consumption, Revocation & Privilege pgTAP Suite
-- File: supabase/tests/feature_05_5_ticket_verification.test.sql
-- ============================================================================

begin;

create extension if not exists pgtap;

select plan(12);

-- Setup fixtures
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values
    ('00000000-0000-0000-0000-000000000701', 'alice.ver@waymark.local', '{"name":"Alice"}', now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
    id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
    departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values (
    'dep-ver-01', 'op-sltb', 'n1', 'Colombo', 'n2', 'Galle',
    now() + interval '5 days', now() + interval '5 days 2 hours', 'VER-1', 'operator_verified', 'available'
) on conflict (id) do nothing;

insert into public.booking_reservations (
    id, user_id, departure_id, passenger_count, fare_quote_id,
    total_amount_minor_units, currency, status, idempotency_key, hold_expires_at
) values (
    'f5521111-1111-1111-1111-111111111111'::uuid,
    '00000000-0000-0000-0000-000000000701'::uuid,
    'dep-ver-01', 1, 'q-ver-1', 120000, 'LKR', 'confirmed', 'idem-ver-conf-0001', null
) on conflict (id) do nothing;

insert into public.digital_tickets (
    id, booking_id, departure_id, user_id, entitlement_key,
    passenger_display_name, passenger_type, issuing_authority,
    valid_from, valid_until, status, credential_version, verification_key_id, credential_digest
) values
    (
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'f5521111-1111-1111-1111-111111111111'::uuid,
        'dep-ver-01',
        '00000000-0000-0000-0000-000000000701'::uuid,
        'pax-1', 'Alice', 'adult', 'op-sltb-official',
        now() - interval '1 hour', now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-ver-001'
    ),
    (
        'a5522222-2222-2222-2222-222222222222'::uuid,
        'f5521111-1111-1111-1111-111111111111'::uuid,
        'dep-ver-01',
        '00000000-0000-0000-0000-000000000701'::uuid,
        'pax-2', 'Alice Guest', 'adult', 'op-sltb-official',
        now() - interval '1 hour', now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-ver-002'
    ),
    (
        'a5523333-3333-3333-3333-333333333333'::uuid,
        'f5521111-1111-1111-1111-111111111111'::uuid,
        'dep-ver-01',
        '00000000-0000-0000-0000-000000000701'::uuid,
        'pax-3', 'Expired Pax', 'adult', 'op-sltb-official',
        now() - interval '5 days', now() - interval '1 hour', 'valid', 1, 'kid-v1', 'digest-ver-003'
    )
on conflict (id) do nothing;

-- 1. RPC privilege restriction: authenticated cannot invoke consume_digital_ticket or revoke_digital_ticket
select ok(
    not has_function_privilege('authenticated', 'private.consume_digital_ticket(uuid,varchar,text,varchar,integer)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'private.revoke_digital_ticket(uuid,varchar,text)', 'EXECUTE')
    and has_function_privilege('service_role', 'private.consume_digital_ticket(uuid,varchar,text,varchar,integer)', 'EXECUTE')
    and has_function_privilege('service_role', 'private.revoke_digital_ticket(uuid,varchar,text)', 'EXECUTE'),
    '1. consume_digital_ticket and revoke_digital_ticket restricted to service_role'
);

-- 2. Unauthorized verifier rejected
select is(
    (private.consume_digital_ticket(
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'unconfigured', 'dep-ver-01', 'digest-ver-001', 1
    ))->>'error_code',
    'UNAUTHORIZED_VERIFIER',
    '2. Unconfigured verifier identity is rejected'
);

-- 3. Scope mismatch (wrong departure) rejected
select is(
    (private.consume_digital_ticket(
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-other', 'digest-ver-001', 1
    ))->>'error_code',
    'SCOPE_MISMATCH',
    '3. Departure scope mismatch is rejected'
);

-- 4. Credential digest or version mismatch rejected
select is(
    (private.consume_digital_ticket(
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-ver-01', 'wrong-digest', 1
    ))->>'error_code',
    'CREDENTIAL_MISMATCH',
    '4. Credential digest mismatch is rejected'
);

-- 5. Valid single-use ticket consumption succeeds
select is(
    (private.consume_digital_ticket(
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-ver-01', 'digest-ver-001', 1
    ))->>'outcome',
    'consumed',
    '5. Valid ticket is consumed atomically'
);

-- 6. Ticket status transitioned to used
select is(
    (select status from public.digital_tickets where id = 'a5521111-1111-1111-1111-111111111111'::uuid),
    'used',
    '6. Consumed ticket status is used'
);

-- 7. Second scan of consumed ticket returns ALREADY_USED / duplicate_scan
select is(
    (private.consume_digital_ticket(
        'a5521111-1111-1111-1111-111111111111'::uuid,
        'op-sltb-official', 'dep-ver-01', 'digest-ver-001', 1
    ))->>'error_code',
    'ALREADY_USED',
    '7. Duplicate scan on consumed ticket returns ALREADY_USED'
);

-- 8. Expired ticket rejected
select is(
    (private.consume_digital_ticket(
        'a5523333-3333-3333-3333-333333333333'::uuid,
        'op-sltb-official', 'dep-ver-01', 'digest-ver-003', 1
    ))->>'error_code',
    'TICKET_EXPIRED',
    '8. Expired ticket cannot be consumed'
);

-- 9. Authorized revocation sets status to void
select is(
    (private.revoke_digital_ticket(
        'a5522222-2222-2222-2222-222222222222'::uuid,
        'op-sltb-official', 'Operator cancellation'
    ))->>'status',
    'void',
    '9. Revocation transitions ticket to void'
);

-- 10. Repeated revocation is idempotent
select is(
    (private.revoke_digital_ticket(
        'a5522222-2222-2222-2222-222222222222'::uuid,
        'op-sltb-official', 'Duplicate revoke'
    ))->>'already_revoked',
    'true',
    '10. Repeated revocation is idempotent'
);

-- 11. Revoked ticket cannot be consumed
select is(
    (private.consume_digital_ticket(
        'a5522222-2222-2222-2222-222222222222'::uuid,
        'op-sltb-official', 'dep-ver-01', 'digest-ver-002', 1
    ))->>'error_code',
    'TICKET_REVOKED',
    '11. Revoked ticket is rejected on scan'
);

-- 12. Verification events audited
select ok(
    (select count(*) >= 5 from public.ticket_verification_events
     where ticket_id in ('a5521111-1111-1111-1111-111111111111'::uuid, 'a5522222-2222-2222-2222-222222222222'::uuid)),
    '12. Verification and revocation events are audited in ticket_verification_events'
);

select * from finish();

rollback;
