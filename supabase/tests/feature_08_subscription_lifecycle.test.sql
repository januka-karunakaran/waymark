-- Feature 08.3: pgTAP tests for subscription_webhook_events & lifecycle RPC privileges
BEGIN;

SELECT plan(3);

SELECT has_table('public', 'subscription_webhook_events', 'subscription_webhook_events table exists');

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.subscription_webhook_events', 'SELECT'),
  'authenticated role cannot SELECT subscription_webhook_events'
);

SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.apply_verified_subscription_event(text,text,text,uuid,text,text,text,timestamptz,boolean,timestamptz)',
    'EXECUTE'
  ),
  'authenticated role cannot execute apply_verified_subscription_event'
);

SELECT * FROM finish();
ROLLBACK;
