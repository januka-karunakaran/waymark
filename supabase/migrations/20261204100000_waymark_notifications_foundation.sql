-- Feature 06.1: Waymark Notifications, Preferences & Security Foundation
-- Additive migration: user_notifications, notification_preferences,
-- notification_event_records, notification_delivery_attempts.

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  event_source text NOT NULL CHECK (
    event_source IN (
      'booking_service',
      'payment_service',
      'ticket_service',
      'operator_feed',
      'system_security'
    )
  ),
  category text NOT NULL CHECK (
    category IN (
      'booking_update',
      'reservation_expiry',
      'payment_status',
      'payment_reconciliation',
      'ticket_update',
      'travel_alert',
      'system_notice'
    )
  ),
  priority text NOT NULL DEFAULT 'normal' CHECK (
    priority IN ('low', 'normal', 'high', 'critical')
  ),
  title text NOT NULL CHECK (char_length(trim(title)) > 0 AND char_length(title) <= 200),
  body text NOT NULL CHECK (char_length(trim(body)) > 0 AND char_length(body) <= 1000),
  related_entity_type text NOT NULL DEFAULT 'none' CHECK (
    related_entity_type IN ('booking', 'payment', 'ticket', 'journey', 'departure', 'none')
  ),
  related_entity_id uuid NULL,
  deep_link_target text NOT NULL DEFAULT 'none' CHECK (
    deep_link_target IN (
      'booking_details',
      'payment_status',
      'ticket_details',
      'journey_details',
      'travel_alerts',
      'notifications_inbox',
      'notification_preferences',
      'none'
    )
  ),
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_notifications_user_event UNIQUE (user_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications (user_id, is_read)
  WHERE is_read = false;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  booking_alerts_enabled boolean NOT NULL DEFAULT true,
  ticket_updates_enabled boolean NOT NULL DEFAULT true,
  payment_updates_enabled boolean NOT NULL DEFAULT true,
  travel_alerts_enabled boolean NOT NULL DEFAULT true,
  product_announcements_enabled boolean NOT NULL DEFAULT false,
  push_enabled boolean NOT NULL DEFAULT false,
  quiet_hours_enabled boolean NOT NULL DEFAULT false,
  quiet_hours_start text NULL CHECK (
    quiet_hours_start IS NULL OR quiet_hours_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ),
  quiet_hours_end text NULL CHECK (
    quiet_hours_end IS NULL OR quiet_hours_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  ),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notification_event_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL UNIQUE,
  event_source text NOT NULL CHECK (
    event_source IN (
      'booking_service',
      'payment_service',
      'ticket_service',
      'operator_feed',
      'system_security'
    )
  ),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'processed', 'failed', 'suppressed')
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

CREATE TABLE IF NOT EXISTS public.notification_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.user_notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app', 'push')),
  status text NOT NULL CHECK (
    status IN ('pending', 'queued', 'sent', 'delivered', 'failed', 'suppressed')
  ),
  provider_message_id text NULL,
  error_code text NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

-- Enable RLS on all notification tables
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_event_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_delivery_attempts ENABLE ROW LEVEL SECURITY;

-- user_notifications: authenticated users can only SELECT their own rows.
-- INSERT/DELETE/direct UPDATE are revoked from authenticated/anon so clients
-- cannot forge authoritative notifications or tamper with event_source.
DROP POLICY IF EXISTS user_notifications_select_own ON public.user_notifications;
CREATE POLICY user_notifications_select_own
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.user_notifications FROM authenticated, anon;
GRANT SELECT ON public.user_notifications TO authenticated;

-- notification_preferences: owner-scoped SELECT, INSERT, UPDATE
DROP POLICY IF EXISTS notification_preferences_select_own ON public.notification_preferences;
CREATE POLICY notification_preferences_select_own
  ON public.notification_preferences
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS notification_preferences_insert_own ON public.notification_preferences;
CREATE POLICY notification_preferences_insert_own
  ON public.notification_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS notification_preferences_update_own ON public.notification_preferences;
CREATE POLICY notification_preferences_update_own
  ON public.notification_preferences
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE DELETE ON public.notification_preferences FROM authenticated, anon;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;

-- Internal event & delivery tables: no direct access for authenticated or anon
REVOKE ALL ON public.notification_event_records FROM authenticated, anon;
REVOKE ALL ON public.notification_delivery_attempts FROM authenticated, anon;

-- Controlled RPCs for read-state updates (owner-scoped via auth.uid())
CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id uuid)
RETURNS TABLE (id uuid, read_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  UPDATE public.user_notifications AS n
  SET
    is_read = true,
    read_at = COALESCE(n.read_at, v_now)
  WHERE n.id = p_notification_id
    AND n.user_id = v_uid
  RETURNING n.id, n.read_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.user_notifications
  SET
    is_read = true,
    read_at = COALESCE(read_at, now())
  WHERE user_id = v_uid
    AND is_read = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated;
