#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set to an isolated test PostgreSQL instance}"

echo "=== Waymark 05.5.2 Ticket Consumption & Revocation Concurrency Harness ==="

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000750'::uuid, 'tkt_conc@waymark.local', '{"name":"TktConc"}'::jsonb, now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
  id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
  departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values
  ('dep-tkt-conc-1', 'op-sltb', 'n1', 'Origin', 'n2', 'Dest', now() + interval '5 days', now() + interval '5 days 2 hours', 'TC-1', 'operator_verified', 'available')
on conflict (id) do nothing;

insert into public.booking_reservations (
  id, user_id, departure_id, passenger_count, fare_quote_id,
  total_amount_minor_units, currency, status, idempotency_key
) values (
  'b7501111-1111-1111-1111-111111111111'::uuid,
  '00000000-0000-0000-0000-000000000750'::uuid,
  'dep-tkt-conc-1', 2, 'q-tc', 100000, 'LKR', 'confirmed', 'idem-tkt-conc-book-0001'
) on conflict (id) do nothing;

delete from public.ticket_verification_events where ticket_id in (
  'c7501111-1111-1111-1111-111111111111'::uuid,
  'c7502222-2222-2222-2222-222222222222'::uuid
);
delete from public.digital_tickets where id in (
  'c7501111-1111-1111-1111-111111111111'::uuid,
  'c7502222-2222-2222-2222-222222222222'::uuid
);

insert into public.digital_tickets (
  id, booking_id, departure_id, user_id, entitlement_key,
  passenger_display_name, passenger_type, issuing_authority,
  valid_from, valid_until, status, credential_version, verification_key_id, credential_digest
) values
  (
    'c7501111-1111-1111-1111-111111111111'::uuid,
    'b7501111-1111-1111-1111-111111111111'::uuid,
    'dep-tkt-conc-1',
    '00000000-0000-0000-0000-000000000750'::uuid,
    'pax-conc-1', 'Alice', 'adult', 'op-sltb-official',
    now() - interval '1 hour', now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-conc-001'
  ),
  (
    'c7502222-2222-2222-2222-222222222222'::uuid,
    'b7501111-1111-1111-1111-111111111111'::uuid,
    'dep-tkt-conc-1',
    '00000000-0000-0000-0000-000000000750'::uuid,
    'pax-conc-2', 'Bob', 'adult', 'op-sltb-official',
    now() - interval '1 hour', now() + interval '5 days', 'valid', 1, 'kid-v1', 'digest-conc-002'
  );
SQL

# Group A: Two concurrent scanners trying to consume the same single-use ticket
echo "--- Group A: Concurrent single-use ticket consumption ---"
psql "$DATABASE_URL" -t -A -c "select private.consume_digital_ticket('c7501111-1111-1111-1111-111111111111'::uuid, 'op-sltb-official', 'dep-tkt-conc-1', 'digest-conc-001', 1);" > /tmp/tkt_a1.out &
psql "$DATABASE_URL" -t -A -c "select private.consume_digital_ticket('c7501111-1111-1111-1111-111111111111'::uuid, 'op-sltb-official', 'dep-tkt-conc-1', 'digest-conc-001', 1);" > /tmp/tkt_a2.out &
wait

CONSUMED_CNT=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.ticket_verification_events where ticket_id = 'c7501111-1111-1111-1111-111111111111'::uuid and verification_outcome = 'valid';")
DUP_CNT=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.ticket_verification_events where ticket_id = 'c7501111-1111-1111-1111-111111111111'::uuid and verification_outcome = 'duplicate_scan';")
echo "Group A -> consumed=$CONSUMED_CNT (expected 1), duplicate_scan=$DUP_CNT (expected 1)"
test "$CONSUMED_CNT" -eq 1
test "$DUP_CNT" -eq 1

# Group B: Concurrent consume vs revoke on second ticket
echo "--- Group B: Concurrent consume vs revoke ---"
psql "$DATABASE_URL" -t -A -c "select private.consume_digital_ticket('c7502222-2222-2222-2222-222222222222'::uuid, 'op-sltb-official', 'dep-tkt-conc-1', 'digest-conc-002', 1);" > /tmp/tkt_b1.out &
psql "$DATABASE_URL" -t -A -c "select private.revoke_digital_ticket('c7502222-2222-2222-2222-222222222222'::uuid, 'op-sltb-official', 'Concurrent revoke');" > /tmp/tkt_b2.out &
wait

STATUS_B=$(psql "$DATABASE_URL" -t -A -c "select status from public.digital_tickets where id = 'c7502222-2222-2222-2222-222222222222'::uuid;")
echo "Group B -> final status=$STATUS_B (expected used or void)"
test "$STATUS_B" = "used" -o "$STATUS_B" = "void"

echo "=== All 05.5.2 Ticket Concurrency Assertions Passed ==="
