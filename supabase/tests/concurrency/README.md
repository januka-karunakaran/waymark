# Waymark Feature 05.3 — PostgreSQL Concurrency Test Harness

This directory contains genuine multi-session PostgreSQL concurrency tests for the Feature 05.3 reservation and lifecycle engine. Unlike JavaScript `Promise.all()` unit tests, these scripts launch independent `psql` client connections in parallel against an isolated PostgreSQL instance.

## Files
- `reservation_concurrency.sh`: Tests atomic `public.create_reservation_hold` under concurrent contention:
  - **Scenario A:** 2 concurrent users competing for 1 seat (`total_capacity = 1`).
  - **Scenario B:** 10 concurrent users competing for 5 seats (`total_capacity = 5`).
  - **Scenario C:** 50 concurrent reservation attempts against limited capacity (`total_capacity = 12`).
  - **Scenario D:** Concurrent identical idempotency keys (allocated once, safe replay).
  - **Scenario E:** Conflicting idempotency payload (`IDEMPOTENCY_CONFLICT`, zero extra allocation).
  - **Scenario F:** Failure rollback verification (no partial inventory or orphan booking).
- `cancellation_expiry_concurrency.sh`: Tests `private.cancel_reservation_hold` and `private.expire_reservation_holds`:
  - **Scenario A:** Repeated concurrent cancellations (released once, second fails cleanly).
  - **Scenario B:** Cancellation vs expiration race on an overdue hold (exactly one wins, zero double-release).
  - **Scenario C:** Two concurrent expiry workers (`FOR UPDATE SKIP LOCKED`).
  - **Scenario D:** Expiry batch with missing-inventory row (subtransaction rollback preserves valid rows).
  - **Scenario E:** Idempotent reserve replay after terminal transition (never resurrects hold).
  - **Scenario F:** Future hold protection against premature expiry.

## Execution
Executed automatically in CI by `.github/workflows/supabase-db-qa.yml` against an ephemeral PostgreSQL 15 service container, or locally with:

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/waymark_test" bash supabase/tests/concurrency/reservation_concurrency.sh
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/waymark_test" bash supabase/tests/concurrency/cancellation_expiry_concurrency.sh
```
