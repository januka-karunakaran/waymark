# Feature 07.3 — Mobile Security, Error Handling & Observability Audit

## 1. Error Classification & Stack-Trace Protection
- `classifySafeError` (`mobile/src/features/reliability/services/ErrorClassifier.ts`) maps errors to operational categories (`auth`, `network`, `booking`, `payment`, `ticket`, `notification`, `configuration`, `unexpected`), strips JWTs, Bearer tokens, PEM keys, and local filesystem paths, and replaces raw SQL/stack traces with safe user-facing messages plus a non-PII `correlationId`.

## 2. Diagnostic Event Hygiene & Retention
- `buildSafeDiagnosticEvent` (`DiagnosticsSanitizer.ts`) recursively redacts `password`, `token`, `accessToken`, `refreshToken`, `serviceRoleKey`, `privateKey`, `signingSecret`, `qrCredential`, `secureVerificationReference`, `expoPushToken`, `cardNumber`, `cvv`, `email`, `phone`, `passportNumber`, `healthInfo`, and `preciseLocation`.
- Third-party monitoring remains disabled (`UnconfiguredDiagnosticsSink`) until authorized credentials and a privacy/retention policy (e.g. 30-day diagnostic log TTL) are approved.

## 3. RLS, RPC & Fail-Closed Provider Review
- Verified zero `service_role` keys in `mobile/src/`.
- Confirmed `UnavailablePaymentService`, `UnavailableTicketService`, `UnavailableBookingHistoryService`, `UnavailableNotificationService`, and `Unconfigured*` backend adapters remain fail-closed.
