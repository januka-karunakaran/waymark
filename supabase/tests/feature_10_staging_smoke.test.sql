-- Feature 10.2: Staging Deployment Smoke Test
BEGIN;

SELECT plan(4);

SELECT has_table('public', 'user_notifications', 'user_notifications exists');
SELECT has_table('public', 'user_entitlements', 'user_entitlements exists');
SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.apply_verified_subscription_event(text,text,text,uuid,text,text,text,timestamptz,boolean,timestamptz)',
    'EXECUTE'
  ),
  'authenticated cannot execute apply_verified_subscription_event'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.claim_notification_outbox_batch(integer)', 'EXECUTE'),
  'authenticated cannot execute claim_notification_outbox_batch'
);

SELECT * FROM finish();
ROLLBACK;
