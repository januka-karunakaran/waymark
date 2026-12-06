-- Feature 08.1: pgTAP tests for subscription foundation tables, RLS & grants
BEGIN;

SELECT plan(7);

SELECT has_table('public', 'subscription_plans', 'subscription_plans table exists');
SELECT has_table('public', 'user_subscriptions', 'user_subscriptions table exists');
SELECT has_table('public', 'user_entitlements', 'user_entitlements table exists');

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_entitlements', 'INSERT'),
  'authenticated role cannot INSERT into user_entitlements'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_entitlements', 'UPDATE'),
  'authenticated role cannot UPDATE user_entitlements'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.user_subscriptions', 'INSERT'),
  'authenticated role cannot INSERT into user_subscriptions'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.user_entitlements', 'SELECT'),
  'authenticated role can SELECT own user_entitlements'
);

SELECT * FROM finish();
ROLLBACK;
