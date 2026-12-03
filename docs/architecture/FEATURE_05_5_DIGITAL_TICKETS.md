# Feature 05.5 — Digital Tickets, Booking History & Final QA Architecture

## 1. Overview & Operational Status
- **Status:** Task 05.5.1 Foundation Implemented (`LIVE BOARDING TICKETS — DISABLED`)
- **Critical Boundary:** No approved transport operator ticket issuing authority or live operator confirmation API is configured. `createTicketService()` defaults to `UnavailableTicketService`, and `UnconfiguredTicketIssuingAuthority` fails closed (`NOT_CONFIGURED`).

## 2. Ticket Domain & Service Contracts
- Reuses `Ticket`, `TicketStatus`, `TicketPassenger`, and `PassengerType` from `mobile/src/features/booking/types/ticketTypes.ts`.
- Read-only mobile queries are defined in `mobile/src/features/tickets/services/TicketService.ts` (`getReadiness`, `getTicketsForBooking`, `getTicketById`, `getTicketVerificationStatus`, `getTicketHistory`).
- Mobile clients have **no** `issueTicket()` method; issuance is strictly server-side behind `TicketIssuingAuthority`.

## 3. Ticket Issuance Trust Boundary & Eligibility Policy
`evaluateTicketIssuanceEligibility()` (TypeScript) and `private.evaluate_ticket_issuance_eligibility(...)` (PostgreSQL) enforce:
1. Authenticated booking owner (`auth.uid() = booking_reservations.user_id`).
2. Configured, non-placeholder `issuing_authority`.
3. `booking_reservations.status = 'confirmed'` (explicitly rejects `'held'`, `'expired'`, `'cancelled'`).
4. Genuine operator reservation confirmation.
5. Verified payment (`payment_intents.status = 'succeeded'`) when payment is required.
6. Valid `bookable_departures` row (`bookable_status = 'available'`).
7. Valid passenger association and zero duplicate ticket for `(booking_id, entitlement_key)`.

## 4. Database Design (`20261203240000_waymark_ticket_foundation.sql`)
- `public.digital_tickets`: Stores ticket UUID, `booking_id`, `departure_id`, `user_id`, `entitlement_key`, minimized passenger display fields, `issuing_authority`, `operator_ticket_ref`, validity window (`valid_until > valid_from`), lifecycle `status`, `credential_version`, `verification_key_id`, `credential_digest`, and revocation fields.
- `public.ticket_issuance_records`: Idempotent issuance audit (`unique (booking_id, idempotency_key)`).
- `public.ticket_verification_events`: Server-only verification/scan audit log.
- **Unique Constraints:** Prevent duplicate issuance per `(booking_id, entitlement_key)`, duplicate `(issuing_authority, operator_ticket_ref)`, duplicate `credential_digest`, and reuse of `(booking_id, entitlement_key, credential_version)`.

## 5. Task 05.5.2 Signed QR Credentials, Verification & Revocation
- **Credential Format (`supabase/functions/ticket-verification/crypto/credentialCrypto.ts`):** Compact JWS signed with ECDSA P-256 (`ES256` allowlist only; rejects `alg: none`, `HS256`, etc.) carrying `iss`, `aud`, `sub` (ticket ID), `jti`, `bkg`, `dep`, `ent`, `ver`, `iat`, `nbf`, and `exp`.
- **Key Management:** `KeyRegistry` resolves public verification keys by `(issuer, kid)` and rejects `compromised` or unknown keys. Production defaults to `UnconfiguredKeyRegistry` and `UnconfiguredScannerAuthority`.
- **Atomic Single-Use Consumption & Revocation (`20261203250000_waymark_ticket_verification_lifecycle.sql`):** `private.consume_digital_ticket(...)` locks `public.digital_tickets` `FOR UPDATE` so concurrent scanners cannot double-consume a single-use ticket (`ALREADY_USED` + `duplicate_scan` audit). `private.revoke_digital_ticket(...)` performs idempotent, auditable server-side revocation (`void`) without triggering automatic payment refunds.
- **Offline Limitation:** Offline QR verification is **DISABLED** because revocation freshness and single-use anti-replay cannot be guaranteed without an operational scanner sync protocol.

## 6. Task 05.5.3 Booking History & My Tickets UI
- **History Backend (`20261203260000_waymark_booking_history_queries.sql` & `BookingHistoryService.ts`):** `public.get_my_booking_history(p_cursor, p_limit)` enforces `auth.uid()` owner-scoping and deterministic `(created_at desc, id desc)` pagination (`1..50`). Production `createBookingHistoryService()` defaults to `UnavailableBookingHistoryService` (`NOT_CONFIGURED`).
- **Mobile Routes:**
  - `mobile/app/booking/history.tsx` (**My Bookings** — `FlatList` with `RefreshControl`, pagination, guest guard, empty/error states, and epoch-based stale-response isolation on account switch/logout).
  - `mobile/app/booking/history/[bookingId].tsx` (**Booking Details** — distinguishes `held`, `awaiting_payment`, `Paid — Awaiting Operator Confirmation`, `confirmed`, `ticket_issued`, `expired`, and `cancelled`).
  - `mobile/app/booking/tickets.tsx` (**My Tickets** — truthful unavailable/empty state when unconfigured).
  - `mobile/app/booking/tickets/[ticketId].tsx` (**Ticket Details** — displays QR credential only for persisted `valid` tickets; hides/disables QR for `used`, `void`, `cancelled`, or `refunded` tickets).

## 7. Task 05.5.4 Final Integration QA & Feature 05.1–05.5 Alignment
- **End-to-End Integration QA (`mobile/src/features/tickets/__tests__/Feature055IntegrationQA.test.tsx` & `supabase/tests/feature_05_5_ticket_final_qa.test.sql`):** Verifies fail-closed defaults, booking/payment/operator eligibility, ECDSA P-256 verification, atomic consumption, revocation, owner-scoped history (`get_my_booking_history`), and guest/cross-user isolation.
- **Classification:** `FEATURE 05.5 — DIGITAL TICKETING CODE COMPLETE; REAL ISSUANCE NOT CONFIGURED` (`PRODUCTION BOARDING TICKETS — DISABLED`).
