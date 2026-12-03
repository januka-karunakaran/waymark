# Feature 05.5 — Digital Ticket Security Specification

## 1. Trust Boundaries
- **Zero Client Issuance Authority:** Mobile clients cannot mint, sign, or activate tickets. `TicketService` exposes read-only queries and defaults to `UnavailableTicketService`.
- **Server-Only Eligibility Gate:** `private.evaluate_ticket_issuance_eligibility(...)` runs `SECURITY DEFINER` with `set search_path = pg_catalog, public, private, pg_temp` and `EXECUTE` restricted strictly to `service_role`.

## 2. RLS & Privilege Isolation
- `public.digital_tickets`: RLS enabled; `anon` has zero access; `authenticated` may only `SELECT` own rows (`auth.uid() = user_id`). Direct `INSERT`/`UPDATE`/`DELETE` is revoked from `public`, `anon`, and `authenticated`.
- `public.ticket_issuance_records` and `public.ticket_verification_events`: RLS enabled; zero grants for `public`, `anon`, and `authenticated` (`service_role` only).

## 3. Credential & PII Minimization
- `public.digital_tickets` stores `verification_key_id` and `credential_digest` — **never** private signing keys or raw secrets.
- `validateNoClientSigningSecrets()` rejects private keys, HMAC secrets, or service-role keys in client payloads.
- Locally generated QR artwork or unverified booking IDs must never be presented as genuine boarding passes.

## 4. Task 05.5.2 Cryptographic Verification, Replay & Revocation Security
- **Algorithm & Key Pinning:** Only `ES256` asymmetric signatures are accepted; `alg: none`, unknown `kid`, and `compromised` keys are rejected before any ticket state transition.
- **Scanner Authorization:** `verifyTicketHandler` requires an authenticated `ScannerAuthority` and never trusts client-supplied `isTrustedScanner`, `role`, or `operatorId` flags.
- **Single-Use Anti-Replay:** Static QR payloads can be copied, so `private.consume_digital_ticket` acquires a row-level `FOR UPDATE` lock and transitions `valid -> used` atomically; concurrent or repeated scans receive `ALREADY_USED` and log `duplicate_scan`.
- **Revocation Isolation:** `private.revoke_digital_ticket` is `service_role`-only, idempotent, and decoupled from payment refunds.

## 5. Task 05.5.3 Booking History & QR Presentation Privacy
- **Owner-Scoped History:** `public.get_my_booking_history` derives identity exclusively from `auth.uid()` and never accepts a client-supplied `userId`.
- **Auth Lifecycle & Cache Clearing:** `MyBookingsScreen`, `BookingDetailScreen`, `MyTicketsScreen`, and `TicketDetailScreen` clear cached state on logout/account switch and discard stale in-flight responses via monotonic request epochs.
- **QR Credential Guard:** QR boarding credentials are never constructed from booking IDs, route params, or unsigned local JSON, and are hidden whenever ticket status is `used`, `void`, `cancelled`, or `refunded`.

## 6. Task 05.5.4 Final Security Audit & Remaining Blockers
- **Verified Invariant:** `evaluate_ticket_issuance_eligibility`, `consume_digital_ticket`, and `revoke_digital_ticket` all enforce `SECURITY DEFINER`, `pg_catalog`-first `search_path`, and `service_role` execute-only; `get_my_booking_history` enforces `auth.uid()` owner-scoping.
- **Remaining Blockers:** No approved transport operator issuing authority, no live operator confirmation API, no production KMS/server signing key provisioning, and no deployed Supabase ticketing Edge Functions. Live digital ticket issuance and offline verification remain **DISABLED**.
