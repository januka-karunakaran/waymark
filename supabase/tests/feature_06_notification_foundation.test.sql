-- Feature 06.1: pgTAP tests for notification foundation schema, RLS & grants
BEGIN;

SELECT plan(10);

SELECT has_table('public', 'user_notifications', 'user_notifications table exists');
SELECT has_table('public', 'notification_preferences', 'notification_preferences table exists');
SELECT has_table('public', 'notification_event_records', 'notification_event_records table exists');
SELECT has_table('public', 'notification_delivery_attempts', 'notification_delivery_attempts table exists');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE relname = 'user_notifications' AND relnamespace = 'public'::regnamespace),
  'RLS enabled on user_notifications'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE relname = 'notification_preferences' AND relnamespace = 'public'::regnamespace),
  'RLS enabled on notification_preferences'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_notifications', 'INSERT'),
  'authenticated role cannot INSERT into user_notifications'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_notifications', 'UPDATE'),
  'authenticated role cannot directly UPDATE user_notifications'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.notification_event_records', 'SELECT'),
  'authenticated role cannot SELECT notification_event_records'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.mark_notification_read(uuid)', 'EXECUTE'),
  'authenticated role can execute mark_notification_read'
);

SELECT * FROM finish();
ROLLBACK;
