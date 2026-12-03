#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set to an isolated test PostgreSQL instance}"

echo "=== Waymark 05.4.4 Payment Webhook Concurrency Test Harness ==="

# Setup isolated fixtures
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id, email, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000401'::uuid, 'pay_conc@waymark.local', '{"name":"PayConcUser"}'::jsonb, now(), now())
on conflict (id) do nothing;

insert into public.bookable_departures (
  id, operator_id, origin_node_id, origin_name, destination_node_id, destination_name,
  departure_time, arrival_time, service_identifier, inventory_source, bookable_status
) values
  ('dep-pay-conc-1', 'op-pay', 'n1', 'Origin', 'n2', 'Dest', now() + interval '5 days', now() + interval '5 days 2 hours', 'PC-1', 'operator_verified', 'available')
on conflict (id) do nothing;

insert into public.departure_inventory (departure_id, total_capacity, allocated_capacity, held_capacity)
values ('dep-pay-conc-1', 30, 0, 0)
on conflict (departure_id) do update set total_capacity = 30, allocated_capacity = 0, held_capacity = 0;

delete from public.payment_reconciliations where booking_id in (select id from public.booking_reservations where departure_id = 'dep-pay-conc-1');
delete from public.payment_webhook_events where provider_event_id like 'evt-conc-%';
delete from public.payment_intents where idempotency_key like 'idem-pay-conc-%';
delete from public.booking_reservations where departure_id = 'dep-pay-conc-1';
delete from public.booking_idempotency_records where idempotency_key like 'idem-pay-conc-%';
SQL

create_held_booking_and_intent() {
  local suffix="$1"
  local b_id
  b_id=$(psql "$DATABASE_URL" -t -A -c "select (public.create_reservation_hold('00000000-0000-0000-0000-000000000401'::uuid, 'dep-pay-conc-1', 2, 'q-pc', 25000, 'LKR', 'idem-pay-conc-book-$suffix-0001', 'hash-b-$suffix', 900)->'booking'->>'id');")
  local pi_id
  pi_id=$(psql "$DATABASE_URL" -t -A -c "select (private.initiate_payment_checkout('00000000-0000-0000-0000-000000000401'::uuid, '$b_id'::uuid, 'payhere', 'idem-pay-conc-pi-$suffix-0001', 'hash-pi-$suffix')->'payment_intent'->>'id');")
  echo "$b_id|$pi_id"
}

# Group A — Identical event race (same provider, event ID, hash)
echo "--- Group A: Identical event race ---"
PAIR_A=$(create_held_booking_and_intent "a")
BOOK_A="${PAIR_A%%|*}"
PI_A="${PAIR_A##*|}"

psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-same-001', 'payment.succeeded', '$PI_A'::uuid, null, 'tx-a-1', 'succeeded', 25000, 'LKR', 'hash_same_a', '{}'::jsonb);" > /tmp/pay_a1.out &
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-same-001', 'payment.succeeded', '$PI_A'::uuid, null, 'tx-a-1', 'succeeded', 25000, 'LKR', 'hash_same_a', '{}'::jsonb);" > /tmp/pay_a2.out &
wait

COUNT_EVT_A=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.payment_webhook_events where provider_code = 'payhere' and provider_event_id = 'evt-conc-same-001';")
COUNT_REC_A=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.payment_reconciliations where payment_intent_id = '$PI_A'::uuid;")
STATUS_PI_A=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_A'::uuid;")
echo "Group A -> events=$COUNT_EVT_A, reconciliations=$COUNT_REC_A, intent_status=$STATUS_PI_A"
test "$COUNT_EVT_A" -eq 1
test "$COUNT_REC_A" -eq 1
test "$STATUS_PI_A" = "succeeded"

# Group B — Conflicting event race (same provider, same event ID, DIFFERENT hash)
echo "--- Group B: Conflicting event race ---"
PAIR_B=$(create_held_booking_and_intent "b")
BOOK_B="${PAIR_B%%|*}"
PI_B="${PAIR_B##*|}"

# Force deterministic overlap: Tx 1 inserts & sleeps 1s before committing; Tx 2 races on same event ID with different hash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<SQL > /tmp/pay_b1.out &
begin;
select private.reconcile_payment_webhook_event('payhere', 'evt-conc-conflict-001', 'payment.succeeded', '$PI_B'::uuid, null, 'tx-b-1', 'succeeded', 25000, 'LKR', 'hash_alpha', '{}'::jsonb);
select pg_sleep(1);
commit;
SQL
sleep 0.2
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-conflict-001', 'payment.succeeded', '$PI_B'::uuid, null, 'tx-b-2', 'succeeded', 25000, 'LKR', 'hash_beta_conflict', '{}'::jsonb);" > /tmp/pay_b2.out &
wait

HASH_B=$(psql "$DATABASE_URL" -t -A -c "select event_hash from public.payment_webhook_events where provider_code = 'payhere' and provider_event_id = 'evt-conc-conflict-001';")
STATUS_PI_B=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_B'::uuid;")
echo "Group B -> committed_hash=$HASH_B, intent_status=$STATUS_PI_B, tx2=$(cat /tmp/pay_b2.out)"
test "$HASH_B" = "hash_alpha"
test "$STATUS_PI_B" = "succeeded"
grep -q '"IDEMPOTENCY_CONFLICT"' /tmp/pay_b2.out

# Group C — Different event IDs on same payment (out-of-order pending vs succeeded)
echo "--- Group C: Different IDs, same payment (out-of-order) ---"
PAIR_C=$(create_held_booking_and_intent "c")
PI_C="${PAIR_C##*|}"
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-c-succ', 'payment.succeeded', '$PI_C'::uuid, null, 'tx-c-1', 'succeeded', 25000, 'LKR', 'hash_c1', '{}'::jsonb);" > /tmp/pay_c1.out &
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-c-pend', 'payment.pending', '$PI_C'::uuid, null, null, 'pending', 25000, 'LKR', 'hash_c2', '{}'::jsonb);" > /tmp/pay_c2.out &
wait
STATUS_PI_C=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_C'::uuid;")
echo "Group C -> intent_status=$STATUS_PI_C (expected succeeded)"
test "$STATUS_PI_C" = "succeeded"

# Group D — Webhook vs Hold Expiry race
echo "--- Group D: Webhook vs Hold Expiry race ---"
PAIR_D=$(create_held_booking_and_intent "d")
BOOK_D="${PAIR_D%%|*}"
PI_D="${PAIR_D##*|}"
psql "$DATABASE_URL" -c "update public.booking_reservations set hold_expires_at = now() - interval '1 minute' where id = '$BOOK_D'::uuid;" > /dev/null

psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-d-late', 'payment.succeeded', '$PI_D'::uuid, null, 'tx-d-1', 'succeeded', 25000, 'LKR', 'hash_d1', '{}'::jsonb);" > /tmp/pay_d1.out &
psql "$DATABASE_URL" -t -A -c "select private.expire_reservation_holds(50);" > /tmp/pay_d2.out &
wait

STATUS_PI_D=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_D'::uuid;")
STATUS_BOOK_D=$(psql "$DATABASE_URL" -t -A -c "select status from public.booking_reservations where id = '$BOOK_D'::uuid;")
echo "Group D -> intent_status=$STATUS_PI_D, booking_status=$STATUS_BOOK_D"
test "$STATUS_PI_D" = "reconciliation_required"
test "$STATUS_BOOK_D" != "confirmed"

# Group E — Webhook vs Cancellation race
echo "--- Group E: Webhook vs Cancellation race ---"
PAIR_E=$(create_held_booking_and_intent "e")
BOOK_E="${PAIR_E%%|*}"
PI_E="${PAIR_E##*|}"

psql "$DATABASE_URL" -t -A -c "select private.cancel_reservation_hold('00000000-0000-0000-0000-000000000401'::uuid, '$BOOK_E'::uuid, 'Concurrent cancel');" > /tmp/pay_e1.out &
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-e-pay', 'payment.succeeded', '$PI_E'::uuid, null, 'tx-e-1', 'succeeded', 25000, 'LKR', 'hash_e1', '{}'::jsonb);" > /tmp/pay_e2.out &
wait

STATUS_BOOK_E=$(psql "$DATABASE_URL" -t -A -c "select status from public.booking_reservations where id = '$BOOK_E'::uuid;")
STATUS_PI_E=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_E'::uuid;")
echo "Group E -> booking_status=$STATUS_BOOK_E, intent_status=$STATUS_PI_E"
test "$STATUS_BOOK_E" = "cancelled"
test "$STATUS_PI_E" = "succeeded" -o "$STATUS_PI_E" = "reconciliation_required"

# Group F — Database rollback preserves zero orphan processed-event state
echo "--- Group F: Database rollback on failure ---"
PAIR_F=$(create_held_booking_and_intent "f")
PI_F="${PAIR_F##*|}"
psql "$DATABASE_URL" <<SQL || true
begin;
select private.reconcile_payment_webhook_event('payhere', 'evt-conc-f-rb', 'payment.succeeded', '$PI_F'::uuid, null, 'tx-f-1', 'succeeded', 25000, 'LKR', 'hash_f1', '{}'::jsonb);
rollback;
SQL

COUNT_EVT_F=$(psql "$DATABASE_URL" -t -A -c "select count(*) from public.payment_webhook_events where provider_event_id = 'evt-conc-f-rb';")
STATUS_PI_F=$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_F'::uuid;")
echo "Group F -> orphan_events=$COUNT_EVT_F, intent_status=$STATUS_PI_F"
test "$COUNT_EVT_F" -eq 0
test "$STATUS_PI_F" = "pending"

# Group G — Concurrent reconciliation across independent intents
echo "--- Group G: Concurrent reconciliation ---"
PAIR_G1=$(create_held_booking_and_intent "g1")
PAIR_G2=$(create_held_booking_and_intent "g2")
PI_G1="${PAIR_G1##*|}"
PI_G2="${PAIR_G2##*|}"
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-g1', 'payment.succeeded', '$PI_G1'::uuid, null, 'tx-g1', 'succeeded', 25000, 'LKR', 'hash_g1', '{}'::jsonb);" > /tmp/pay_g1.out &
psql "$DATABASE_URL" -t -A -c "select private.reconcile_payment_webhook_event('payhere', 'evt-conc-g2', 'payment.succeeded', '$PI_G2'::uuid, null, 'tx-g2', 'succeeded', 100, 'LKR', 'hash_g2', '{}'::jsonb);" > /tmp/pay_g2.out &
wait
test "$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_G1'::uuid;")" = "succeeded"
test "$(psql "$DATABASE_URL" -t -A -c "select status from public.payment_intents where id = '$PI_G2'::uuid;")" = "reconciliation_required"

echo "=== All 05.4.4 Payment Webhook Concurrency Assertions Passed ==="
