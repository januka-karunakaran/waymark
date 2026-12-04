# Feature 06 — Notifications, Travel Alerts & User Preferences Architecture

## Scope
Feature 06 delivers private in-app notifications, trusted booking/payment/ticket lifecycle alerts, operator travel updates (when authoritative feeds exist), push notification delivery infrastructure, and user notification preferences.

## Task 06.1 — Foundation
- **Domain Contracts**: `mobile/src/features/notifications/types/`
- **Validation**: `mobile/src/features/notifications/validation/notificationValidation.ts`
- **Service Abstraction**: `NotificationService` & fail-closed `UnavailableNotificationService`
- **Database Schema**: `supabase/migrations/20261204100000_waymark_notifications_foundation.sql`
  - `public.user_notifications`
  - `public.notification_preferences`
  - `public.notification_event_records`
  - `public.notification_delivery_attempts`
