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

## 4. Remaining Security Blockers
- No approved transport operator issuing authority or live operator confirmation API.
- No production KMS/server signing key provisioning or deployed ticketing Edge Functions.
- Live digital ticket issuance remains **DISABLED**.
