-- Feature 08.3: Verified Subscription Lifecycle & Webhook Idempotency

CREATE TABLE IF NOT EXISTS public.subscription_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_event_id text NOT NULL UNIQUE,
  provider text NOT NULL CHECK (provider IN ('apple_app_store', 'google_play', 'revenuecat')),
  event_type text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_transaction_id text NOT NULL,
  event_occurred_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'ignored_stale', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

ALTER TABLE public.subscription_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subscription_webhook_events FROM authenticated, anon;

CREATE OR REPLACE FUNCTION public.apply_verified_subscription_event(
  p_provider_event_id text,
  p_provider text,
  p_event_type text,
  p_user_id uuid,
  p_plan_code text,
  p_provider_transaction_id text,
  p_new_state text,
  p_expires_at timestamptz,
  p_auto_renew boolean,
  p_event_occurred_at timestamptz
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_existing_sub public.user_subscriptions%ROWTYPE;
  v_sub_id uuid;
  v_tier text;
BEGIN
  -- 1. Idempotency check
  INSERT INTO public.subscription_webhook_events (
    provider_event_id,
    provider,
    event_type,
    user_id,
    provider_transaction_id,
    event_occurred_at,
    status
  )
  VALUES (
    p_provider_event_id,
    p_provider,
    p_event_type,
    p_user_id,
    p_provider_transaction_id,
    p_event_occurred_at,
    'pending'
  )
  ON CONFLICT (provider_event_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN 'duplicate_ignored';
  END IF;

  -- 2. Cross-account transaction binding check
  SELECT * INTO v_existing_sub
  FROM public.user_subscriptions
  WHERE provider_transaction_id = p_provider_transaction_id
  FOR UPDATE;

  IF FOUND AND v_existing_sub.user_id <> p_user_id THEN
    UPDATE public.subscription_webhook_events
    SET status = 'failed', last_error = 'Cross-account transaction ownership mismatch'
    WHERE provider_event_id = p_provider_event_id;
    RAISE EXCEPTION 'Cross-account transaction ownership mismatch' USING ERRCODE = '42501';
  END IF;

  -- 3. Out-of-order stale event check
  IF FOUND AND v_existing_sub.updated_at > p_event_occurred_at THEN
    UPDATE public.subscription_webhook_events
    SET status = 'ignored_stale', processed_at = now()
    WHERE provider_event_id = p_provider_event_id;
    RETURN 'ignored_stale';
  END IF;

  -- 4. Upsert subscription record
  INSERT INTO public.user_subscriptions (
    user_id,
    plan_code,
    provider,
    provider_transaction_id,
    lifecycle_state,
    expires_at,
    auto_renew_enabled,
    updated_at
  )
  VALUES (
    p_user_id,
    p_plan_code,
    p_provider,
    p_provider_transaction_id,
    p_new_state,
    p_expires_at,
    p_auto_renew,
    p_event_occurred_at
  )
  ON CONFLICT (provider_transaction_id) DO UPDATE
  SET
    lifecycle_state = EXCLUDED.lifecycle_state,
    expires_at = EXCLUDED.expires_at,
    auto_renew_enabled = EXCLUDED.auto_renew_enabled,
    updated_at = EXCLUDED.updated_at
  RETURNING id INTO v_sub_id;

  -- 5. Recalculate entitlement
  v_tier := CASE
    WHEN p_new_state IN ('ACTIVE', 'TRIALING', 'GRACE_PERIOD', 'BILLING_RETRY', 'CANCELED')
      AND p_expires_at IS NOT NULL
      AND p_expires_at > now()
    THEN 'premium'
    ELSE 'free'
  END;

  INSERT INTO public.user_entitlements (
    user_id,
    tier,
    lifecycle_state,
    valid_until,
    source_subscription_id,
    updated_at
  )
  VALUES (
    p_user_id,
    v_tier,
    p_new_state,
    p_expires_at,
    v_sub_id,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    tier = EXCLUDED.tier,
    lifecycle_state = EXCLUDED.lifecycle_state,
    valid_until = EXCLUDED.valid_until,
    source_subscription_id = EXCLUDED.source_subscription_id,
    updated_at = EXCLUDED.updated_at;

  UPDATE public.subscription_webhook_events
  SET status = 'processed', processed_at = now()
  WHERE provider_event_id = p_provider_event_id;

  RETURN 'processed';
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_subscription_event(
  text, text, text, uuid, text, text, text, timestamptz, boolean, timestamptz
) FROM PUBLIC, authenticated, anon;
