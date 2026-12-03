#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set to an isolated test PostgreSQL instance}"

echo "=== Waymark 05.3.4 Reservation Concurrency Test Harness ==="

# Setup isolated fixtures
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
select
  ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid,
  'conc_user_' || i || '@waymark.local',
  '{"name":"ConcurrencyUser"}'::jsonb,
  now(),
  now()
from generate_series(1, 50) as i
on conflict (id) do nothing;

insert into public.bookable_departures (
  id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
  departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values
  ('dep-conc-a', 'op-conc', 'n1', 'Origin A', 'n2', 'Dest B', now() + interval '5 days', now() + interval '5 days 2 hours', 'CONC-A', 'operator_verified', 'available'),
  ('dep-conc-b', 'op-conc', 'n1', 'Origin A', 'n2', 'Dest B', now() + interval '5 days', now() + interval '5 days 2 hours', 'CONC-B', 'operator_verified', 'available'),
  ('dep-conc-c', 'op-conc', 'n1', 'Origin A', 'n2', 'Dest B', now() + interval '5 days', now() + interval '5 days 2 hours', 'CONC-C', 'operator_verified', 'available'),
  ('dep-conc-d', 'op-conc', 'n1', 'Origin A', 'n2', 'Dest B', now() + interval '5 days', now() + interval '5 days 2 hours', 'CONC-D', 'operator_verified', 'available'),
  ('dep-conc-e', 'op-conc', 'n1', 'Origin A', 'n2', 'Dest B', now() + interval '5 days', now() + interval '5 days 2 hours', 'CONC-E', 'operator_verified', 'available')
on conflict (id) do nothing;

insert into public.departure_inventory (departure_id, total_capacity, allocated_capacity, held_capacity) values
  ('dep-conc-a', 1, 0, 0),
  ('dep-conc-b', 5, 0, 0),
  ('dep-conc-c', 12, 0, 0),
  ('dep-conc-d', 10, 0, 0),
  ('dep-conc-e', 10, 0, 0)
on conflict (departure_id) do update
  set total_capacity = excluded.total_capacity, allocated_capacity = 0, held_capacity = 0;

delete from public.booking_reservations where departure_id like 'dep-conc-%';
delete from public.booking_idempotency_records where idempotency_key like 'idem-conc-%';
SQL

# Scenario A: Two users competing for 1 seat
echo "--- Scenario A: 2 concurrent users, 1 seat ---"
for i in 1 2; do
  psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold(('00000000-0000-0000-0000-00000000010'||$i)::uuid, 'dep-conc-a', 1, 'q-a', 10000, 'LKR', 'idem-conc-a-user-000'||$i, 'hash-a', 900);" > "/tmp/conc_a_$i.out" &
done
wait

HELD_A=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-conc-a';")
COUNT_A=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.booking_reservations where departure_id = 'dep-conc-a' and status = 'held';")
echo "Scenario A -> held_capacity=$HELD_A, bookings=$COUNT_A"
test "$HELD_A" -eq 1
test "$COUNT_A" -eq 1

# Scenario B: Ten users competing for 5 seats
echo "--- Scenario B: 10 concurrent users, 5 seats ---"
for i in $(seq -w 1 10); do
  psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold(('00000000-0000-0000-0000-0000000001'||'$i')::uuid, 'dep-conc-b', 1, 'q-b', 10000, 'LKR', 'idem-conc-b-user-00'||'$i', 'hash-b', 900);" > "/tmp/conc_b_$i.out" &
done
wait

HELD_B=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-conc-b';")
COUNT_B=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.booking_reservations where departure_id = 'dep-conc-b' and status = 'held';")
echo "Scenario B -> held_capacity=$HELD_B, bookings=$COUNT_B"
test "$HELD_B" -eq 5
test "$COUNT_B" -eq 5

# Scenario C: 50 concurrent attempts against 12 seats
echo "--- Scenario C: 50 concurrent users, 12 seats ---"
START_MS=$(date +%s%3N)
for i in $(seq -w 1 50); do
  psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold(('00000000-0000-0000-0000-0000000001'||'$i')::uuid, 'dep-conc-c', 1, 'q-c', 10000, 'LKR', 'idem-conc-c-user-00'||'$i', 'hash-c', 900);" > "/tmp/conc_c_$i.out" &
done
wait
END_MS=$(date +%s%3N)

HELD_C=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-conc-c';")
COUNT_C=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.booking_reservations where departure_id = 'dep-conc-c' and status = 'held';")
echo "Scenario C -> held_capacity=$HELD_C, bookings=$COUNT_C, duration_ms=$((END_MS - START_MS))"
test "$HELD_C" -eq 12
test "$COUNT_C" -eq 12

# Scenario D: Concurrent identical idempotency keys
echo "--- Scenario D: 5 concurrent identical idempotency keys ---"
for i in $(seq 1 5); do
  psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold('00000000-0000-0000-0000-000000000101'::uuid, 'dep-conc-d', 2, 'q-d', 20000, 'LKR', 'idem-conc-d-same-key-0001', 'hash-d', 900);" > "/tmp/conc_d_$i.out" &
done
wait

HELD_D=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-conc-d';")
COUNT_D=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.booking_reservations where departure_id = 'dep-conc-d';")
echo "Scenario D -> held_capacity=$HELD_D, bookings=$COUNT_D"
test "$HELD_D" -eq 2
test "$COUNT_D" -eq 1

# Scenario E: Conflicting idempotency payload
echo "--- Scenario E: Conflicting idempotency payload ---"
psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold('00000000-0000-0000-0000-000000000101'::uuid, 'dep-conc-e', 2, 'q-e', 20000, 'LKR', 'idem-conc-e-conflict-0001', 'hash-e1', 900);" > /dev/null
CONFLICT_RES=$(psql "$DATABASE_URL" -t -A -c "select public.create_reservation_hold('00000000-0000-0000-0000-000000000101'::uuid, 'dep-conc-e', 3, 'q-e', 30000, 'LKR', 'idem-conc-e-conflict-0001', 'hash-e2', 900);")
echo "Scenario E -> conflict_res=$CONFLICT_RES"
echo "$CONFLICT_RES" | grep -q "IDEMPOTENCY_CONFLICT"
HELD_E=$(psql "$DATABASE_URL" -t -A -c "select held_capacity from public.departure_inventory where departure_id = 'dep-conc-e';")
test "$HELD_E" -eq 2

echo "=== ALL RESERVATION CONCURRENCY SCENARIOS PASSED ==="
