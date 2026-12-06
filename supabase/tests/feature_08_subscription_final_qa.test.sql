-- Feature 08.5: Final Security & Schema QA for Subscriptions
BEGIN;

SELECT plan(4);

SELECT has_table('public', 'subscription_plans', 'subscription_plans exists');
SELECT has_table('public', 'user_subscriptions', 'user_subscriptions exists');
SELECT has_table('public', 'user_entitlements', 'user_entitlements exists');
SELECT has_table('public', 'subscription_webhook_events', 'subscription_webhook_events exists');

SELECT * FROM finish();
ROLLBACK;
