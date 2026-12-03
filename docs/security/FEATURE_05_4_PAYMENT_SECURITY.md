# Waymark Mobile — Feature 05.4: Payment Gateway & Secure Checkout
## Payment Security Specification (Task 05.4.1)

**Document:** `docs/security/FEATURE_05_4_PAYMENT_SECURITY.md`
**Owner:** Sathu (`Sathurjanv23 <sathurjanv.23@uom.lk>`)
**Reviewer:** Janu (`januka-karunakaran <karunakaranj.23@uom.lk>`)
**Date:** December 3, 2026

---

## 1. Zero Client Financial Authority
- `validateCheckoutRequest` strictly rejects client-supplied `amountMinorUnits`, `totalAmountMinorUnits`, `amount`, `price`, `currency`, `status`, `paymentStatus`, `isPaid`, `userId`, `merchantId`, and `merchantSecret`.
- `validateCheckoutRequest` rejects raw card credential fields (`cardNumber`, `pan`, `cvv`, `cvc`, `pin`, `trackData`) with `SENSITIVE_INPUT_REJECTED`.

## 2. Fail-Closed Default
- `createPaymentService()` returns `UnavailablePaymentService`.
- All payment mutations fail closed with `NOT_CONFIGURED` until an approved merchant gateway is wired server-side.

## 3. Database & RLS Controls
- `public.payment_intents`: `SELECT` restricted to `auth.uid() = user_id`; zero client writes.
- `public.payment_webhook_events` & `public.payment_reconciliations`: `REVOKE ALL` from `public`, `anon`, and `authenticated` (`service_role` only).
- Unique constraints prevent duplicate payment intents per `(user_id, idempotency_key)` and duplicate webhook processing per `(provider_code, provider_event_id)`.

## 4. Secrets & Data Retention
- No merchant secrets, webhook signing keys, or service-role keys are permitted in `mobile/` or `EXPO_PUBLIC_*` environment variables.
- Webhook event summaries carry a 90-day `expires_at` retention bound and never store raw card credentials.

## 5. Task 05.4.2 Checkout Session & URL Security
- **Hosted URL Allowlist:** `validateHostedCheckoutUrl` rejects non-HTTPS schemes, embedded credentials, and untrusted hostnames.
- **Return Signal Isolation:** Deep-link / browser return flags only trigger a server `getPaymentStatus` refresh and cannot assert payment confirmation.
- **Privileged Checkout RPCs:** `private.initiate_payment_checkout`, `private.attach_provider_checkout_session`, and `private.get_payment_intent_for_user` are restricted strictly to `service_role`.

## 6. Task 05.4.3 Webhook Verification & Reconciliation Security
- **Raw-Body Signature Verification:** `payment-webhooks` verifies cryptographic signatures against the exact raw HTTP body bytes before JSON parsing and rejects missing, malformed, or tampered payloads (`401 UNAUTHORIZED_WEBHOOK`).
- **Replay, Environment & Size Guards:** Enforces `MAX_WEBHOOK_PAYLOAD_BYTES`, rejects mismatched `environment` (`sandbox` vs `production`) and stale `eventTimestamp` values, and hashes raw payloads (`event_hash`) to detect conflicting `provider_event_id` replays (`409 IDEMPOTENCY_CONFLICT`).
- **Amount & Currency Integrity:** `private.reconcile_payment_webhook_event` compares provider `observed_amount_minor_units` and `observed_currency` against the server-created `payment_intents` row; any mismatch quarantines the payment as `reconciliation_required` and never marks it `succeeded`.
- **Out-of-Order & Late-Payment Safety:** Monotonic state guards prevent `pending`/`processing`/`failed` events from regressing an already `succeeded` payment. Payments arriving after a booking hold expired or was cancelled are recorded as `late_payment_hold_expired` without resurrecting expired holds, allocating seats, confirming bookings, or triggering automated refunds.
- **Fail-Closed Defaults:** Unconfigured webhook verifiers, repositories, and status reconcilers return `NOT_CONFIGURED` (`503`) and never trust unsigned webhooks or client-supplied status.

## 7. Task 05.4.4 Concurrency Race Fix & Final Security Audit
- **Concurrent Webhook Duplicate Race Fix (`20261203230000_waymark_payment_webhook_race_fix.sql`):** Eliminated the race where two concurrent transactions inserting the same `(provider_code, provider_event_id)` could cause the losing transaction to swallow `unique_violation` and return `ignored_duplicate` without verifying `event_hash`. Now uses `ON CONFLICT (provider_code, provider_event_id) DO NOTHING` and re-reads the committed row under lock to enforce `IDEMPOTENCY_CONFLICT` on hash mismatch.
- **Test-Double Isolation:** `createPaymentService()` (`UnavailablePaymentService`), `booking-payments` (`UnconfiguredPaymentProvider`, `UnconfiguredPaymentRepository`), and `payment-webhooks` (`UnconfiguredWebhookVerifier`, `UnconfiguredWebhookEventRepository`, `UnconfiguredPaymentStatusReconciler`) all fail closed by default; `TestDouble*` classes are never auto-selected or exported from production factories.
- **RLS & Privilege Hardening:** Verified in PostgreSQL (`feature_05_4_payment_final_qa.test.sql`) that `anon` has zero access, `authenticated` can only `SELECT` own `payment_intents` (`auth.uid() = user_id`), and `private.reconcile_payment_webhook_event` is restricted to `service_role` with `pg_catalog`-first `search_path`.
- **Remaining Security Blockers:** No approved merchant account, no live provider webhook signing keys, no Supabase staging deployment, and no live operator/fare authority configured. Live payment collection remains **DISABLED**.
