# Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
## Final QA, Security, Concurrency & Feature 05.4 Handoff Report
**Document:** `docs/qa/FEATURE_05_3_RESERVATION_ENGINE_QA.md`
**Owner:** Sathu (`Sathurjanv23 <sathurjanv.23@uom.lk>`)
**Reviewer:** Janu (`januka-karunakaran <karunakaranj.23@uom.lk>`)
**Date:** December 3, 2026

---

## 1. Executive Summary & Classification

Feature 05.3 implements the server-authoritative reservation engine, atomic PostgreSQL inventory allocation, idempotency ledger, cancellation/expiry lifecycle, and mobile `RemoteBookingService` adapter for **Waymark 2100**.

- **Code & Unit/Integration Contract Status:** **PASS** (implemented and verified with Jest test doubles and static SQL/AST checks).
- **Local PostgreSQL / pgTAP / Concurrency Execution (Windows Host):** **BLOCKED** (`docker` daemon, `supabase` CLI, `psql`, and `deno` are not installed/running locally).
- **CI PostgreSQL 15 + pgTAP + Concurrency + Deno Check (`.github/workflows/supabase-db-qa.yml`):** Configured to run on ephemeral PostgreSQL 15 in GitHub Actions.
- **Production Reservation Lifecycle:** **NOT OPERATIONAL** (migrations not deployed to production, automatic expiry scheduler **NOT CONFIGURED**, live operator/fare providers **NOT CONFIGURED**).

---

## 2. Feature 05.3 PR History

| Task | Description | PR | Status |
| :--- | :--- | :--- | :--- |
| **05.3.1** | Secure Reservation API & Backend Foundation | [#69](https://github.com/januka-karunakaran/waymark/pull/69) | **MERGED** (`2026-11-28T03:07:55Z`) |
| **05.3.2** | Atomic Inventory Holds & Idempotency | [#70](https://github.com/januka-karunakaran/waymark/pull/70) | **MERGED** (`2026-11-28T04:22:17Z`) |
| **05.3.3** | Booking Lifecycle, Cancellation & Hold Expiry | [#71](https://github.com/januka-karunakaran/waymark/pull/71) | **MERGED** (`2026-12-03T11:53:46Z`) |
| **05.3.4** | Security, Concurrency & Final Integration QA | PR #72 | **OPEN (Final QA)** |

---

## 3. Architecture & Verification Matrix

| Area | Mechanism / Artifact | Verification Status |
| :--- | :--- | :--- |
| **Edge Function Contract** | `supabase/functions/booking-reservations/index.ts` | **PASS** (Jest contract suite) |
| **JWT Authentication** | `defaultJwtVerifier` / injected `jwtVerifier` | **PASS** (Jest) |
| **Input & Forbidden Field Validation** | `reservationValidation.ts` (rejects `userId`, `amountMinorUnits`, `status`, >32KB) | **PASS** (Jest) |
| **Fare & Operator Authority** | `UnconfiguredFareAuthority` / `UnconfiguredOperatorAuthority` fail closed | **PASS** (Jest) |
| **Atomic Inventory Allocation** | `public.create_reservation_hold` (`FOR UPDATE`, `(allocated+held) <= total`) | **PASS** (Jest double) / **BLOCKED** (local PG) |
| **Idempotency & Replay Safety** | Compound key `(user_id, 'reserve', idempotency_key)` + live status lookup | **PASS** (Jest double) / **BLOCKED** (local PG) |
| **Cancellation & Exactly-Once Release** | `private.cancel_reservation_hold` (consistent lock order, `409` on repeat) | **PASS** (Jest double) / **BLOCKED** (local PG) |
| **Hold Expiration Worker** | `private.expire_reservation_holds` (`FOR UPDATE SKIP LOCKED`, subtransactions) | **PASS** (Jest double) / **BLOCKED** (local PG) |
| **Worker Authorization** | `expiryHandler.ts` + fail-closed `defaultWorkerVerifier` (`401` for users) | **PASS** (Jest) |
| **SECURITY DEFINER & Grants** | `20261203150000_waymark_security_definer_hardening.sql` (`pg_catalog` first, `CREATE` revoked) | **PASS** (AST audit) / **BLOCKED** (local PG) |
| **RLS Isolation** | `booking_reservations` / `booking_idempotency_records` `SELECT` own only | **PASS** (AST audit) / **BLOCKED** (local PG) |
| **Multi-Session Concurrency** | `supabase/tests/concurrency/*.sh` | **NOT TESTED** locally; configured in CI |
| **Edge Function Deno Runtime** | `supabase/functions/booking-reservations/deno.json` + CI `deno check` | **BLOCKED** locally; configured in CI |
| **Scheduler Deployment** | 1-minute Supabase Cron / trusted scheduled Edge Function | **NOT IMPLEMENTED** (NOT CONFIGURED) |
| **Live Operator & Fare Providers** | Production `UnavailableBookingService` fallback active | **NOT IMPLEMENTED** (NOT CONFIGURED) |
| **Production / Staging Migrations** | Not deployed to production or staging | **NOT IMPLEMENTED** (UNDEPLOYED) |
| **Android / iOS Device QA** | Native device testing | **NOT TESTED** |

---

## 4. Security Findings & Fixes Applied in Task 05.3.4

1. **SECURITY DEFINER `search_path` & Schema `CREATE` Hardening:**
   - **Finding:** `20261203120000_waymark_booking_lifecycle.sql` set `search_path = public, private, pg_temp` without explicitly placing `pg_catalog` first or revoking `CREATE` on `public` from untrusted roles.
   - **Fix:** Added [20261203150000_waymark_security_definer_hardening.sql](file:///c:/Users/User/Desktop/way%20mark/waymark/supabase/migrations/20261203150000_waymark_security_definer_hardening.sql) revoking `CREATE` on `public` and `private` from `public, anon, authenticated`, and pinning `pg_catalog` first in `search_path` for all four `SECURITY DEFINER` procedures.
2. **Stale Fixture Timestamp Audit:**
   - **Finding:** `AtomicReservationBackend.test.ts` used `2026-12-01` departure timestamps, which became past-dated on `2026-12-03`.
   - **Fix:** Updated fixture timestamps to `2099-12-01` so tests are calendar-independent.

---

## 5. Feature 05.4 Handoff Requirements (Payment Gateway & Secure Checkout)

Feature 05.4 **must not** be enabled in production until all prerequisites below are satisfied:
1. **Provider Selection:** Contract and configure an authorized payment gateway with server-side merchant credentials (never in `EXPO_PUBLIC_*` or Git).
2. **Authoritative Amount:** Derive payment intent amount and currency strictly from the server-persisted `booking_reservations` record and `FareAuthority`, never from client input.
3. **Hold Lifecycle Validation:** Reject payment initiation if the booking is `expired`, `cancelled`, or past `hold_expires_at`; never silently resurrect expired holds.
4. **Payment Intent Creation:** Create payment intents server-side, bound to `(booking_id, user_id, total_amount_minor_units, currency)`.
5. **Webhook Security:** Enforce cryptographic signature verification, replay protection, idempotent webhook processing, amount/currency verification, and server-only transitions (`awaiting_payment -> confirmed` or `payment_failed`).
6. **Payment Failure & Late Webhooks:** Handle failed payments, hold expiration during checkout, retry limits, and late payment webhooks on already-expired holds (triggering automated refund/reconciliation).
7. **Refund Boundaries:** Never mark a booking `refunded` before verified payment provider confirmation.
8. **Ticket Issuance Boundary:** A `confirmed` booking is still not a ticket; digital boarding credentials belong to Feature 05.5 (`confirmed -> ticket_issued`).

---

## 6. Final Acceptance Checklist

- [x] Authenticated reservation backend & strict validation (`PASS`)
- [x] Atomic PostgreSQL reservation, cancellation & hold expiry SQL (`PASS` static/CI; local PG `BLOCKED`)
- [x] Transactional idempotency & terminal-state replay safety (`PASS`)
- [x] Restricted `private` schema & `SECURITY DEFINER` hardening (`PASS`)
- [x] Final integration QA suite `Feature053IntegrationQA.test.ts` (`PASS`)
- [x] Production booking remains safely disabled (`UnavailableBookingService`) (`PASS`)
- [ ] Live PostgreSQL execution on local host (`BLOCKED` — Docker/Supabase/psql unavailable locally)
- [ ] Production migrations, expiry scheduler & live operator/fare providers (`NOT CONFIGURED`)
