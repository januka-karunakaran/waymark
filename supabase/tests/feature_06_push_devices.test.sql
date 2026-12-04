-- Feature 06.3: pgTAP tests for push_device_registrations & RLS
BEGIN;

SELECT plan(5);

SELECT has_table('public', 'push_device_registrations', 'push_device_registrations table exists');

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE relname = 'push_device_registrations' AND relnamespace = 'public'::regnamespace),
  'RLS enabled on push_device_registrations'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.push_device_registrations', 'INSERT'),
  'authenticated role cannot directly INSERT into push_device_registrations'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.register_push_device(text,text,text)', 'EXECUTE'),
  'authenticated role can execute register_push_device'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.revoke_push_device(text)', 'EXECUTE'),
  'authenticated role can execute revoke_push_device'
);

SELECT * FROM finish();
ROLLBACK;
