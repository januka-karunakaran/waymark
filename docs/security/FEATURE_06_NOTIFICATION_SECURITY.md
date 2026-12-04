# Feature 06 — Notification Security & Privacy

## Trust Boundaries
- Clients **cannot** `INSERT`, `DELETE`, or directly `UPDATE` `public.user_notifications`.
- `event_source`, `category`, `title`, `body`, and `user_id` are server-authoritative.
- Read-state updates are restricted to `mark_notification_read(uuid)` and `mark_all_notifications_read()` `SECURITY DEFINER` RPCs enforcing `auth.uid() = user_id`.
- `notification_event_records` and `notification_delivery_attempts` are inaccessible to `authenticated` and `anon` roles.
- Sensitive fields (`qrPayload`, `paymentToken`, `cardNumber`, `cvv`, `authToken`, `signingKey`) are prohibited from notification payloads.
