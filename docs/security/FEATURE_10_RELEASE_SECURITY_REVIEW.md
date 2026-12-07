# Feature 10 — Release Security Review

- Zero secrets in `EXPO_PUBLIC_*` or committed `.env` files.
- All unconfigured external providers (billing, push, operator feeds, payment webhooks) fail closed.
- Privileged RPCs (`apply_verified_subscription_event`, `claim_notification_outbox_batch`) are revoked from `authenticated` and `anon`.
