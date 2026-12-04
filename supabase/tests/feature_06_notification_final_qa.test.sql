-- Feature 06.5: Final Security & Schema QA for Notifications
BEGIN;

SELECT plan(4);

SELECT has_table('public', 'user_notifications', 'user_notifications exists');
SELECT has_table('public', 'notification_outbox', 'notification_outbox exists');
SELECT has_table('public', 'travel_alerts', 'travel_alerts exists');
SELECT has_table('public', 'push_device_registrations', 'push_device_registrations exists');

SELECT * FROM finish();
ROLLBACK;
