# Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
## Payment Gateway Architecture & Provider Selection Specification (Task 05.4.1)

**Document:** `docs/architecture/FEATURE_05_4_PAYMENT_ARCHITECTURE.md`
**Milestone:** Feature 05 — Ticketing, Booking & Payments
**Subfeature:** 05.4 — Payment Gateway & Secure Checkout
**Task:** 05.4.1 — Gateway Contracts & Secure Foundation
**Owner:** Sathu (`Sathurjanv23 <sathurjanv.23@uom.lk>`)
**Reviewer:** Janu (`januka-karunakaran <karunakaranj.23@uom.lk>`)
**Status:** TASK 05.4.1 FOUNDATION COMPLETE · LIVE PAYMENT GATEWAY NOT CONFIGURED
**Date:** December 3, 2026

---

## 1. Existing Reservation Dependencies
Feature 05.4 builds directly on Feature 05.3 (`booking-reservations`):
- A payment intent may only be initiated for an authenticated user's active **`held`** booking in `public.booking_reservations`.
- Hold expiration (`hold_expires_at`) is authoritative on the server; creating a checkout session never extends an inventory hold automatically.
- Live operator inventory and fare authorities remain unconfigured in production; therefore `UnavailablePaymentService` is the active default.

---

## 2. Payment Domain Contracts
Implemented in `mobile/src/features/payments/`:
- `types/paymentTypes.ts`: `PaymentProviderCode`, `PaymentReadinessState`, `PaymentStatus`, `RefundStatus`, `PaymentErrorCode`, `PaymentProviderCapability`, `PaymentIntentRecord`, `PaymentVerificationOutcome`, `WebhookEventIdentity`, `RefundStatusRecord`.
- `types/checkoutTypes.ts`: `CheckoutSessionRequest` (contains only `bookingId`, `idempotencyKey`, and optional navigation URLs — never amount, currency, or status) and `CheckoutSession`.
- `services/PaymentService.ts`: Provider-independent interface (`getReadiness`, `createCheckoutSession`, `getPaymentStatus`, `cancelCheckoutSession`, `getRefundStatus`).
- `services/UnavailablePaymentService.ts`: Production-safe fallback returning `not_configured` readiness and `NOT_CONFIGURED` errors without generating fake intents, URLs, or confirmations.

---

## 3. Provider Selection Matrix
No merchant account or business approval has been provisioned yet. Candidate providers evaluated against Waymark's Sri Lanka (`LKR`) and international transit requirements:

| Criterion | PayHere (Sri Lanka) | Stripe | PayPal |
| :--- | :--- | :--- | :--- |
| **Merchant Eligibility (LK)** | Native Sri Lankan business onboarding | Not natively supported in Sri Lanka (requires US/UK/SG entity) | Restricted LK merchant receiving |
| **LKR Support** | Native (`LKR` & `USD`) | Not a primary LK settlement currency | Not supported as primary merchant currency |
| **Hosted Checkout** | Checkout API / Hosted Checkout | Checkout Sessions | Orders v2 Checkout |
| **Webhook Signature** | `md5sig` over `merchant_id + order_id + payhere_amount + payhere_currency + status_code + strtoupper(md5(merchant_secret))` (`application/x-www-form-urlencoded`) | `Stripe-Signature` HMAC-SHA256 over raw body + timestamp tolerance | Asymmetric certificate signature verification headers |
| **Current Project Status** | **NOT CONFIGURED** (no merchant account) | **NOT CONFIGURED** (ineligible without foreign entity) | **NOT CONFIGURED** |

**Decision:** Keep the architecture provider-independent with `UnavailablePaymentService` active until Waymark provisions an approved merchant account.

---

## 4. Payment Trust Boundaries
- Mobile UI may only request checkout for a `bookingId`.
- Backend Edge Functions + PostgreSQL strictly control authoritative amount, currency, merchant credentials, payment verification, booking confirmation, and ticket eligibility.
- Checkout redirect success (`returnUrl`) is a navigation signal only and NEVER marks a payment `succeeded`.

---

## 5. Server-Authoritative Pricing & 6. Currency Handling
- All amounts are represented in non-negative safe integer minor units (`amountMinorUnits`, `bigint > 0`).
- `paymentValidation.ts` enforces `CURRENCY_EXPONENTS` (`JPY: 0`, `USD/EUR/GBP/LKR/AUD/CAD/CHF/SGD: 2`) so zero-decimal currencies are never miscalculated.
- Floating-point arithmetic is forbidden for authoritative financial totals.

---

## 7. Checkout-Session & 8. Payment-Status Lifecycle
- **Statuses:** `not_configured`, `pending`, `requires_action`, `processing`, `succeeded`, `failed`, `cancelled`, `refund_pending`, `refunded`, `reconciliation_required`.
- Redirecting back to the app leaves the payment in `pending` / `processing` until server-side verification or signed webhook reconciliation confirms the outcome.

---

## 9. Webhook Verification & 10. Idempotency Design
- `public.payment_webhook_events` enforces `unique (provider_code, provider_event_id)` for replay protection.
- `public.payment_intents` enforces `unique (user_id, idempotency_key)` and partial unique indexes on `(provider_code, provider_session_id)` and `(provider_code, provider_transaction_ref)`.

---

## 11. Database Authorization & 12. Privacy & 13. PCI Scope
- Migration `supabase/migrations/20261203180000_waymark_payment_foundation.sql` enables RLS on all three tables.
- Authenticated users can only `SELECT` their own `payment_intents` (`auth.uid() = user_id`); zero direct client `INSERT`/`UPDATE`/`DELETE`.
- `payment_webhook_events` and `payment_reconciliations` have zero client grants (`service_role` only).
- **PCI-DSS Scope Minimization:** Zero card numbers (PAN), CVV/CVC, PINs, or track data are collected or stored; `payment_webhook_events.payload_summary` stores minimized non-PCI metadata with a 90-day `expires_at` retention timestamp.

---

## 14. Operational Blockers & 15. Task 05.4.2, 05.4.3 & 05.4.4 Handoff
- **Task 05.4.2 Implemented (Code-Complete; Live Gateway Not Configured):**
  - **Edge Function (`supabase/functions/booking-payments/`):** Verifies JWT, booking ownership, active `held` status, `hold_expires_at > now()`, server-authoritative amount/currency, and provider readiness before creating a session. Defaults to `UnconfiguredPaymentProvider` + `UnconfiguredPaymentRepository` (`503 NOT_CONFIGURED`).
  - **Database Procedures (`20261203200000_waymark_checkout_sessions.sql`):** `private.initiate_payment_checkout`, `private.attach_provider_checkout_session`, and `private.get_payment_intent_for_user` (`service_role` only, `pg_catalog`-first `search_path`).
  - **Mobile Adapter & UI:** `RemotePaymentService` + `validateHostedCheckoutUrl` (HTTPS-only strict provider hostname allowlist) + `mobile/app/booking/checkout.tsx` (**Secure Checkout** screen). Production `createPaymentService()` remains `UnavailablePaymentService` (`Secure payment is not available yet.`).
  - **Return URL Rule:** Returning from hosted checkout queries `getPaymentStatus` and renders `Payment Pending Verification`; browser returns never mark a payment `succeeded`.
- **Task 05.4.3 Implemented (Verified Webhooks & Reconciliation; Live Gateway Not Configured):**
  - **Webhook Edge Function (`supabase/functions/payment-webhooks/`):** Accepts raw HTTP POST bodies, enforces payload size limits (`MAX_WEBHOOK_PAYLOAD_BYTES`), verifies provider signatures against the raw body before JSON parsing, checks `environment` and `eventTimestamp` replay windows, hashes payloads (`SHA-256`), and delegates transactional reconciliation to the database. Defaults to `UnconfiguredWebhookVerifier`, `UnconfiguredWebhookEventRepository`, and `UnconfiguredPaymentStatusReconciler` (`503 NOT_CONFIGURED`).
  - **Database Reconciliation (`20261203220000_waymark_payment_reconciliation.sql`):** Adds `event_hash varchar(64)` to `public.payment_webhook_events` and implements `private.reconcile_payment_webhook_event(...)` (`SECURITY DEFINER`, `set search_path = pg_catalog, public, private, pg_temp`, `service_role` execute-only). Enforces transactional event deduplication, conflicting payload rejection (`IDEMPOTENCY_CONFLICT`), amount/currency mismatch quarantine (`reconciliation_required`), out-of-order regression protection, and late-payment handling for expired/cancelled holds (`late_payment_hold_expired` without resurrecting inventory holds or auto-confirming bookings).
  - **Checkout UI Status Sync:** `mobile/app/booking/checkout.tsx` renders `reconciliation_required` and `succeeded` (`Payment Verified — Awaiting Operator Confirmation`) distinctly without issuing digital tickets or confirming bookings client-side.
- **Task 05.4.4 Final QA & Hardening Implemented (Code-Complete; Live Gateway Not Configured):**
  - **Concurrent Webhook Race Fix (`20261203230000_waymark_payment_webhook_race_fix.sql`):** Replaced broad `unique_violation` exception catching with targeted `ON CONFLICT (provider_code, provider_event_id) DO NOTHING`. Competing sessions re-read the committed `event_hash` under `READ COMMITTED` and enforce `IDEMPOTENCY_CONFLICT` when hashes differ.
  - **Architecture Diagram (End-to-End Flow):**
    ```text
    Mobile Client (UnavailablePaymentService in prod | SecureCheckoutScreen)
        │  JWT + idempotencyKey (no client price authority)
        ▼
    supabase/functions/booking-payments (UnconfiguredPaymentProvider by default)
        │  service_role RPCs (pg_catalog-first search_path)
        ▼
    PostgreSQL (payment_intents, booking_reservations) ◄── Row-level FOR UPDATE locks
        ▲
        │  service_role RPC (private.reconcile_payment_webhook_event)
    supabase/functions/payment-webhooks (UnconfiguredWebhookVerifier by default)
        ▲
        │  Raw HTTP POST + Provider Signature (no JWT; fail-closed 503 until configured)
    External Payment Provider (NOT CONFIGURED)
    ```
  - **Deployment & Operational Readiness:** Live payment collection remains **DISABLED**. Deploying to production requires approved merchant credentials, provider-specific raw-body signature verification, Supabase Edge Function deployment, scheduled hold-expiry execution, and operator reservation confirmation integration.
  - **Feature 05.5 Handoff (Digital Tickets & Booking History):** Ticket issuance requires a persisted `booking_reservations` row, genuine operator confirmation, verified payment (`succeeded`) where required, server-side ticket generation with unique signed QR credentials, expiration/revocation support, and private user-owned booking history queries. Local QR generation must never be presented as an authorized transport ticket.
- **Blockers:** No approved merchant account, no provider API keys, unconfigured operator/fare authorities, and unverified Supabase staging deployment.
