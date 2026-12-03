-- ============================================================================
-- Waymark Mobile — Feature 05.3: Secure Reservation Engine & Booking Lifecycle
-- Migration: 20261203150000_waymark_security_definer_hardening.sql
-- Task 05.3.4: SECURITY DEFINER Search Path & Schema Create Hardening
-- Description:
--   1. Explicitly revokes CREATE privilege on schema `public` and `private`
--      from `public`, `anon`, and `authenticated` to prevent shadow-object
--      injection attacks.
--   2. Pins `search_path = pg_catalog, public, private, pg_temp` on all
--      privileged SECURITY DEFINER reservation & lifecycle functions so
--      pg_catalog is always resolved first and pg_temp is strictly last.
--   3. Preserves exact function signatures and service_role-only grants.
-- ============================================================================

-- 1. Prevent untrusted roles from creating shadow objects in public or private
revoke create on schema public from public, anon, authenticated;
revoke create on schema private from public, anon, authenticated;

-- 2. Pin pg_catalog first in search_path for all SECURITY DEFINER functions
alter function public.create_reservation_hold(
    uuid, varchar, integer, varchar, bigint, varchar, varchar, varchar, integer
) set search_path = pg_catalog, public, pg_temp;

alter function private.cancel_reservation_hold(
    uuid, uuid, text
) set search_path = pg_catalog, public, private, pg_temp;

alter function private.expire_reservation_holds(
    integer
) set search_path = pg_catalog, public, private, pg_temp;

alter function private.get_booking_for_user(
    uuid, uuid
) set search_path = pg_catalog, public, private, pg_temp;
