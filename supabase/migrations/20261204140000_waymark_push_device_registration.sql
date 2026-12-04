-- Feature 06.3: Secure Push Device Registration & Token Lifecycle

CREATE TABLE IF NOT EXISTS public.push_device_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  installation_id text NOT NULL,
  push_token text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  is_valid boolean NOT NULL DEFAULT true,
  registered_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz NULL,
  CONSTRAINT uq_push_device_installation_token UNIQUE (installation_id, push_token)
);

CREATE INDEX IF NOT EXISTS idx_push_device_user_active
  ON public.push_device_registrations (user_id, is_valid)
  WHERE is_valid = true AND revoked_at IS NULL;

ALTER TABLE public.push_device_registrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS push_device_select_own ON public.push_device_registrations;
CREATE POLICY push_device_select_own
  ON public.push_device_registrations
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.push_device_registrations FROM authenticated, anon;
GRANT SELECT ON public.push_device_registrations TO authenticated;

-- Register or rotate push device token safely; revokes any prior owner's active token
-- for the same installation_id or push_token to prevent cross-account leakage.
CREATE OR REPLACE FUNCTION public.register_push_device(
  p_installation_id text,
  p_push_token text,
  p_platform text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_platform NOT IN ('ios', 'android') THEN
    RAISE EXCEPTION 'Invalid platform' USING ERRCODE = '22023';
  END IF;

  -- Revoke any active registration for this installation or token belonging to another user
  UPDATE public.push_device_registrations
  SET
    is_valid = false,
    revoked_at = COALESCE(revoked_at, now())
  WHERE (installation_id = p_installation_id OR push_token = p_push_token)
    AND user_id <> v_uid
    AND is_valid = true;

  INSERT INTO public.push_device_registrations (
    user_id,
    installation_id,
    push_token,
    platform,
    is_valid,
    registered_at,
    last_seen_at,
    revoked_at
  )
  VALUES (
    v_uid,
    p_installation_id,
    p_push_token,
    p_platform,
    true,
    now(),
    now(),
    NULL
  )
  ON CONFLICT (installation_id, push_token) DO UPDATE
  SET
    user_id = EXCLUDED.user_id,
    platform = EXCLUDED.platform,
    is_valid = true,
    last_seen_at = now(),
    revoked_at = NULL
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_push_device(p_installation_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.push_device_registrations
  SET
    is_valid = false,
    revoked_at = COALESCE(revoked_at, now())
  WHERE user_id = v_uid
    AND installation_id = p_installation_id
    AND is_valid = true;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_device(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_device(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.revoke_push_device(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_push_device(text) TO authenticated;
