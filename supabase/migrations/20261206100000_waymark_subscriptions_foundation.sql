-- Feature 08.1: Waymark Subscription & Entitlement Foundation
-- Strictly separated from transport ticket payments.

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('free', 'premium')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly')),
  planning_price_lkr integer NULL,
  apple_product_id text NULL,
  google_product_id text NULL,
  is_store_configured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES public.subscription_plans(code),
  provider text NOT NULL CHECK (provider IN ('apple_app_store', 'google_play', 'revenuecat')),
  provider_transaction_id text NOT NULL UNIQUE,
  lifecycle_state text NOT NULL CHECK (
    lifecycle_state IN (
      'INACTIVE',
      'ACTIVE',
      'TRIALING',
      'GRACE_PERIOD',
      'BILLING_RETRY',
      'CANCELED',
      'EXPIRED',
      'REVOKED'
    )
  ),
  current_period_start timestamptz NULL,
  current_period_end timestamptz NULL,
  canceled_at timestamptz NULL,
  expires_at timestamptz NULL,
  auto_renew_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_state
  ON public.user_subscriptions (user_id, lifecycle_state);

CREATE TABLE IF NOT EXISTS public.user_entitlements (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tier text NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'premium')),
  lifecycle_state text NOT NULL DEFAULT 'INACTIVE' CHECK (
    lifecycle_state IN (
      'INACTIVE',
      'ACTIVE',
      'TRIALING',
      'GRACE_PERIOD',
      'BILLING_RETRY',
      'CANCELED',
      'EXPIRED',
      'REVOKED'
    )
  ),
  valid_until timestamptz NULL,
  source_subscription_id uuid NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;

-- Plans are readable by authenticated users; writable only by service_role
DROP POLICY IF EXISTS subscription_plans_select_auth ON public.subscription_plans;
CREATE POLICY subscription_plans_select_auth
  ON public.subscription_plans
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.subscription_plans FROM authenticated, anon;
GRANT SELECT ON public.subscription_plans TO authenticated;

-- Subscriptions & entitlements: owner-scoped SELECT only; no client INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS user_subscriptions_select_own ON public.user_subscriptions;
CREATE POLICY user_subscriptions_select_own
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.user_subscriptions FROM authenticated, anon;
GRANT SELECT ON public.user_subscriptions TO authenticated;

DROP POLICY IF EXISTS user_entitlements_select_own ON public.user_entitlements;
CREATE POLICY user_entitlements_select_own
  ON public.user_entitlements
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.user_entitlements FROM authenticated, anon;
GRANT SELECT ON public.user_entitlements TO authenticated;
