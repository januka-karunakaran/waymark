-- Feature 06.2: pgTAP tests for notification outbox, travel alerts & privileges
BEGIN;

SELECT plan(6);

SELECT has_table('public', 'notification_outbox', 'notification_outbox table exists');
SELECT has_table('public', 'travel_alerts', 'travel_alerts table exists');

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.notification_outbox', 'SELECT'),
  'authenticated role cannot SELECT notification_outbox'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.travel_alerts', 'INSERT'),
  'authenticated role cannot INSERT into travel_alerts'
);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.enqueue_trusted_notification_event(text,text,text,uuid,text,text,jsonb)', 'EXECUTE'),
  'authenticated role cannot execute enqueue_trusted_notification_event'
);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.claim_notification_outbox_batch(integer)', 'EXECUTE'),
  'authenticated role cannot execute claim_notification_outbox_batch'
);

SELECT * FROM finish();
ROLLBACK;
