#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set to an isolated test PostgreSQL instance}"

echo "=== Waymark 05.3.4 Cancellation & Expiry Concurrency Test Harness ==="

# Setup fixtures
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000201'::uuid, 'conc_lifecycle@waymark.local', '{"name":"LifecycleUser"}'::jsonb, now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
  id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
  departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values
  ('dep-lc-conc-1', 'op-lc', 'n1', 'Origin', 'n2', 'Dest', now() + interval '5 days', now() + interval '5 days 2 hours', 'LC-1', 'operator_verified', 'available')
on conflict (id) do nothing;

insert into public.departure_inventory (departure_id, total_capacity, allocated_capacity, held_capacity)
values ('dep-lc-conc-1', 20, 0, 0)
on conflict (departure_id) do update set total_capacity = 20, allocated_capacity = 0, held_capacity = 0;

delete from public.booking_reservations where departure_id = 'dep-lc-conc-1';
delete from public.booking_idempotency_records where idempotency_key like 'idem-lc-conc-%';
SQL

# Scenario A: Concurrent repeated cancellation
echo "--- Scenario A: Concurrent repeated cancellation ---"
BOOKING_A=$(psql "$DATABASE_URL" -t -A -c "select (public.create_reservation_hold('00000000-0000-0000-0000-000000000201'::uuid, 'dep-lc-conc-1', 4, 'q-lc', 40000, 'LKR', 'idem-lc-conc-a-0001', 'hash-lc-a', 900)->'booking'->>'id');")
for i in 1 2 3; do
  psql "$DATABASE_URL" -t -A -c "select private.cancel_reservation_hold('00000000-0000-0000-0000-000000000201'::uuid, '$BOOKING_A'::uuid, 'Race cancel');" > "/tmp/lc_a_$i.out" &
done
wait

HELD_A=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-lc-conc-1';")
echo "Scenario A -> held_capacity=$HELD_A (expected 0)"
test "$HELD_A" -eq 0

# Scenario B: Cancellation vs Expiration race on overdue hold
echo "--- Scenario B: Cancellation vs Expiration race ---"
BOOKING_B=$(psql "$DATABASE_URL" -t -A -c "select (public.create_reservation_hold('00000000-0000-0000-0000-000000000201'::uuid, 'dep-lc-conc-1', 3, 'q-lc', 30000, 'LKR', 'idem-lc-conc-b-0001', 'hash-lc-b', 900)->'booking'->>'id');")
psql "$DATABASE_URL" -c "update public.booking_reservations set hold_expires_at = now() - interval '2 minutes' where id = '$BOOKING_B'::uuid;" > /dev/null

psql "$DATABASE_URL" -t -A -c "select private.cancel_reservation_hold('00000000-0000-0000-0000-000000000201'::uuid, '$BOOKING_B'::uuid, 'Race vs expiry');" > /tmp/lc_b_cancel.out &
psql "$DATABASE_URL" -t -A -c "select private.expire_reservation_holds(50);" > /tmp/lc_b_expire.out &
wait

HELD_B=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-lc-conc-1';")
STATUS_B=$(psql "$DATABASE_URL" -t -A -c "select status from public.booking_reservations where id = '$BOOKING_B'::uuid;")
echo "Scenario B -> status=$STATUS_B, held_capacity=$HELD_B (expected 0)"
test "$HELD_B" -eq 0
test "$STATUS_B" = "cancelled" -o "$STATUS_B" = "expired"

# Scenario C: Two concurrent expiry workers
echo "--- Scenario C: Two concurrent expiry workers ---"
for j in 1 2 3 4; do
  BID=$(psql "$DATABASE_URL" -t -A -c "select (public.create_reservation_hold('00000000-0000-0000-0000-000000000201'::uuid, 'dep-lc-conc-1', 2, 'q-lc', 20000, 'LKR', 'idem-lc-conc-c-'||$j||'0000000', 'hash-lc-c', 900)->'booking'->>'id');")
  psql "$DATABASE_URL" -c "update public.booking_reservations set hold_expires_at = now() - interval '5 minutes' where id = '$BID'::uuid;" > /dev/null
done

psql "$DATABASE_URL" -t -A -c "select private.expire_reservation_holds(10);" > /tmp/lc_c_w1.out &
psql "$DATABASE_URL" -t -A -c "select private.expire_reservation_holds(10);" > /tmp/lc_c_w2.out &
wait

HELD_C=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-lc-conc-1';")
echo "Scenario C -> held_capacity=$HELD_C (expected 0)"
test "$HELD_C" -eq 0

echo "=== ALL CANCELLATION & EXPIRY CONCURRENCY SCENARIOS PASSED ==="
