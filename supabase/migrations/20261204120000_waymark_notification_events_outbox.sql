-- Feature 06.2: Authoritative Notification Outbox & Travel Alerts

CREATE TABLE IF NOT EXISTS public.notification_outbox (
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
  event_type text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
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
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processing', 'processed', 'failed', 'suppressed')
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_claimable
  ON public.notification_outbox (status, next_retry_at, created_at)
  WHERE status IN ('pending', 'failed');

CREATE TABLE IF NOT EXISTS public.travel_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id text NOT NULL UNIQUE,
  source_authority text NOT NULL,
  route_id text NULL,
  departure_id text NULL,
  status text NOT NULL CHECK (status IN ('active', 'resolved', 'cancelled')),
  severity text NOT NULL CHECK (severity IN ('info', 'advisory', 'disruption', 'critical')),
  headline text NOT NULL CHECK (char_length(trim(headline)) > 0 AND char_length(headline) <= 240),
  effective_from timestamptz NOT NULL,
  effective_until timestamptz NULL,
  source_updated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.travel_alerts ENABLE ROW LEVEL SECURITY;

-- Outbox is strictly internal (service_role only)
REVOKE ALL ON public.notification_outbox FROM authenticated, anon;

-- Travel alerts are readable by authenticated users, writable only by service_role
DROP POLICY IF EXISTS travel_alerts_select_authenticated ON public.travel_alerts;
CREATE POLICY travel_alerts_select_authenticated
  ON public.travel_alerts
  FOR SELECT
  TO authenticated
  USING (status = 'active');

REVOKE INSERT, UPDATE, DELETE ON public.travel_alerts FROM authenticated, anon;
GRANT SELECT ON public.travel_alerts TO authenticated;

-- Enqueue trusted event (idempotent on event_id)
CREATE OR REPLACE FUNCTION public.enqueue_trusted_notification_event(
  p_event_id text,
  p_event_source text,
  p_event_type text,
  p_user_id uuid,
  p_category text,
  p_priority text DEFAULT 'normal',
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.notification_outbox (
    event_id,
    event_source,
    event_type,
    user_id,
    category,
    priority,
    payload
  )
  VALUES (
    p_event_id,
    p_event_source,
    p_event_type,
    p_user_id,
    p_category,
    p_priority,
    COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.notification_outbox WHERE event_id = p_event_id;
  END IF;

  RETURN v_id;
END;
$$;

-- Claim outbox batch safely across concurrent workers
CREATE OR REPLACE FUNCTION public.claim_notification_outbox_batch(p_limit integer DEFAULT 25)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH claimed AS (
    SELECT id
    FROM public.notification_outbox
    WHERE status IN ('pending', 'failed')
      AND next_retry_at <= now()
      AND attempts < 5
    ORDER BY created_at ASC
    LIMIT GREATEST(1, LEAST(p_limit, 100))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_outbox AS o
  SET
    status = 'processing',
    attempts = o.attempts + 1
  FROM claimed
  WHERE o.id = claimed.id
  RETURNING o.*;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_trusted_notification_event(text, text, text, uuid, text, text, jsonb) FROM PUBLIC, authenticated, anon;
REVOKE ALL ON FUNCTION public.claim_notification_outbox_batch(integer) FROM PUBLIC, authenticated, anon;
