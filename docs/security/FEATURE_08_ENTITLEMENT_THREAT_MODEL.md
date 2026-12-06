# Feature 08 — Entitlement Threat Model

- **Server-Authoritative Entitlements**: `user_entitlements` and `user_subscriptions` are read-only (`SELECT`) for `authenticated` users. Clients cannot `INSERT`, `UPDATE`, or `DELETE`.
- **Financial Flow Separation**: Digital membership entitlements (`billingDomain: 'digital_membership'`) are strictly isolated from transport ticket purchases and never unlock or issue transit tickets.
- **No Client Clock Authority**: Entitlement expiry is evaluated against server-verified `valid_until` timestamps.
