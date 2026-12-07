# Feature 10 — Backend Deployment Security Audit

- **Privileged RPCs**: `apply_verified_subscription_event`, `enqueue_trusted_notification_event`, and `claim_notification_outbox_batch` are revoked from `PUBLIC`, `authenticated`, and `anon`.
- **RLS**: Enabled across all user-scoped tables (`user_notifications`, `notification_preferences`, `push_device_registrations`, `user_subscriptions`, `user_entitlements`).
- **Secrets**: Zero service-role keys or webhook secrets in client code.
