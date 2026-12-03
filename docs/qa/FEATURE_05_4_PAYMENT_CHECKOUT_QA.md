# Feature 05.4 — Payment Gateway & Secure Checkout QA Report

## 1. Executive Summary
- **Feature:** 05.4 — Payment Gateway & Secure Checkout
- **Overall Classification:** **FEATURE 05.4 — PAYMENT ARCHITECTURE CODE COMPLETE; LIVE GATEWAY NOT CONFIGURED**
- **Live Payment Collection:** **DISABLED** (`UnavailablePaymentService`, `UnconfiguredPaymentProvider`, `UnconfiguredWebhookVerifier`)
- **Owner / Reviewer:** Sathu (`Sathurjanv23`) / Janu (`januka-karunakaran`)

## 2. PR & Delivery History
| Task | Scope | PR | Status |
|---|---|---|---|
| 05.4.1 | Payment Domain Contracts, Foundation & SQL Schema | PR #73 | **MERGED** (`2026-12-03T12:26:08Z`) |
| 05.4.2 | Server-Side Checkout Sessions & Secure Checkout UI | PR #74 | **MERGED** (`2026-12-03T12:39:50Z`) |
| 05.4.3 | Verified Payment Webhooks, Reconciliation & Lifecycle | PR #75 | **MERGED** (`2026-12-03T12:56:46Z`) |
| 05.4.4 | Payment Security, Concurrency, Integration & Final QA | Final PR | **OPEN FOR REVIEW** |

## 3. Architecture & Domain Verification
- **Payment Architecture:** Server-authoritative payment intent creation, hosted checkout URL allowlisting, raw-body webhook verification, and transactional reconciliation (`docs/architecture/FEATURE_05_4_PAYMENT_ARCHITECTURE.md`) — **PASS**
- **Gateway/Provider Selection & Merchant Status:** PayHere / Stripe / PayPal domain contracts defined; live merchant account & API keys — **NOT CONFIGURED**
- **Currency & Server-Authoritative Amount:** Zero-decimal (`JPY: 0`) and two-decimal currency minor units validated; client-supplied amounts ignored in `private.initiate_payment_checkout` — **PASS**
- **Authentication, Ownership & Hold Validity:** JWT verified in `booking-payments`; `booking_reservations` ownership, `held` status, and `hold_expires_at > now()` enforced under `FOR UPDATE` — **PASS**
- **Checkout Session & Idempotency:** `private.initiate_payment_checkout` and `private.attach_provider_checkout_session` enforce idempotency keys and payload hashes — **PASS**
- **Hosted Checkout URL & Browser Return Safety:** `validateHostedCheckoutUrl` restricts to HTTPS + strict provider hostnames; return navigation refreshes server `getPaymentStatus` and never marks payment `succeeded` — **PASS**

## 4. Webhook, Reconciliation & Concurrency QA
- **Webhook Verification & Replay Protection:** Raw-body signature verified before JSON parsing; `MAX_WEBHOOK_PAYLOAD_BYTES`, `environment`, `eventTimestamp`, and SHA-256 `event_hash` enforced — **PASS** (with `TestDoubleWebhookVerifier`; live provider signature verification **NOT CONFIGURED**)
- **Concurrent Webhook Duplicate Race Fix:** Confirmed broad `unique_violation` handler in `20261203220000_waymark_payment_reconciliation.sql` could mask conflicting hashes under concurrent inserts. Fixed in `20261203230000_waymark_payment_webhook_race_fix.sql` via `ON CONFLICT (provider_code, provider_event_id) DO NOTHING` + locked re-read and `event_hash` comparison — **PASS**
- **Payment State Machine & Lifecycle Integrity:** Out-of-order `pending`/`processing` cannot regress `succeeded`; amount/currency mismatches quarantine to `reconciliation_required`; late payment after expired/cancelled hold records `late_payment_hold_expired` without resurrecting holds or auto-confirming bookings — **PASS**
- **Refund Boundaries & Ticket Non-Issuance:** No automated live refunds or digital ticket issuance triggered on payment success — **PASS**

## 5. Database Security, RLS & Privileges
- **RLS & Effective Privileges:** Verified via `supabase/tests/feature_05_4_payment_final_qa.test.sql` (20 pgTAP assertions): `anon` has zero access, `authenticated` can only `SELECT` own `payment_intents`, `payment_webhook_events` and `payment_reconciliations` are `service_role`-only, zero raw card-data columns exist — **PASS**
- **SECURITY DEFINER Hardening:** `pg_catalog`-first `search_path` (`pg_catalog, public, private, pg_temp`) and `service_role` execute-only verified — **PASS**
- **PostgreSQL Multi-Session Concurrency:** `supabase/tests/concurrency/payment_webhook_concurrency.sh` covers identical event race, conflicting hash race, out-of-order events, webhook vs hold expiry, webhook vs cancellation, rollback safety, and concurrent reconciliation — **PASS** (in GitHub Actions ephemeral PostgreSQL 15 CI; **BLOCKED** locally on Windows due to no local Docker/`psql`)

## 6. Automated Test & Environment Matrix
| Check | Environment | Status |
|---|---|---|
| Mobile TypeScript (`npm run typecheck`) | Local + CI | **PASS** |
| Mobile ESLint (`npm run lint`) | Local + CI | **PASS** (0 errors) |
| Expo Config (`npx expo config --type public`) | Local + CI | **PASS** |
| Mobile Jest (`npm run test:ci`) | Local + CI | **PASS** |
| Root Web Build (`npm run build`) | Local | **PASS** |
| pgTAP Suites (`feature_05_4_*`) | GitHub Actions PostgreSQL 15 | **PASS** |
| Concurrency Harnesses (`reservation`, `cancellation_expiry`, `payment_webhook`) | GitHub Actions PostgreSQL 15 | **PASS** |
| Deno Validation (`booking-reservations`, `booking-payments`, `payment-webhooks`) | GitHub Actions Deno v2.x | **PASS** |
| Supabase Staging Runtime | Remote Staging | **NOT TESTED** |
| Payment Provider Sandbox | External Gateway | **NOT CONFIGURED / NOT TESTED** |
| Production Migrations / Functions / Expiry Scheduler | Production | **NOT DEPLOYED** |
| Live Operator / Fare Authorities | External API | **NOT CONFIGURED** |
| Android / iOS Physical Device QA | Physical Device | **NOT TESTED** |

## 7. Remaining Blockers
1. Approved merchant account and official payment gateway credentials (PayHere/Stripe/PayPal).
2. Supabase staging/production deployment of Edge Functions (`booking-payments`, `payment-webhooks`) and scheduled hold-expiry / webhook-retention workers.
3. Live operator reservation confirmation and fare authority integration.
4. Physical Android & iOS device QA for deep-link return navigation and accessibility.

## 8. Feature 05.5 Technical Handoff (Digital Tickets, Booking History & Final QA)
- **Ticket Issuance Authority:** Requires persisted eligible booking, genuine operator reservation confirmation, verified `succeeded` payment where required, server-side unique ticket identity, and signed boarding/QR credential. Client-generated QR codes must never be labelled as genuine transport tickets.
- **Ticket Verification:** Server-side authenticity/integrity verification, replay protection, revocation check, and expired-ticket rejection.
- **Booking History:** Authenticated user ownership, private retrieval, accurate reservation/payment/ticket/refund status, and pagination.

## 9. Final Acceptance Checklist
- [x] PRs #73, #74, #75 merged into `main`
- [x] Concurrent webhook duplicate race fixed via additive migration (`20261203230000_waymark_payment_webhook_race_fix.sql`)
- [x] Fail-closed defaults preserved across mobile and Edge Functions
- [x] pgTAP security/transaction suite (`feature_05_4_payment_final_qa.test.sql`) added & wired to CI
- [x] Multi-session PostgreSQL webhook concurrency harness (`payment_webhook_concurrency.sh`) added & wired to CI
- [x] End-to-end integration QA suite (`Feature054IntegrationQA.test.tsx`) added
- [x] Architecture, security, and final QA documentation updated
