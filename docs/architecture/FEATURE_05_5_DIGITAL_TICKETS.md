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

## 5. Task 05.5.2 Handoff (Signed QR Verification & Revocation)
- Implement signed credential format (issuer, credential ID, booking/ticket linkage, audience, validity window, key ID, algorithm allowlist), server-side verification endpoint, single-use atomic consumption, and authorized revocation.
- **Blockers:** Approved operator issuing authority, KMS/server-only signing keys, and deployed Supabase ticketing Edge Functions.
