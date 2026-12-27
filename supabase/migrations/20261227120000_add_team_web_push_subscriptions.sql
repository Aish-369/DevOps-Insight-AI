BEGIN;

CREATE TABLE IF NOT EXISTS public.web_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  expiration_time timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT web_push_subscriptions_endpoint_key UNIQUE (endpoint),
  CONSTRAINT web_push_subscriptions_team_user_endpoint_key UNIQUE (team_id, user_id, endpoint),
  CONSTRAINT web_push_subscriptions_endpoint_https CHECK (endpoint LIKE 'https://%'),
  CONSTRAINT web_push_subscriptions_endpoint_length CHECK (length(endpoint) BETWEEN 32 AND 2048),
  CONSTRAINT web_push_subscriptions_p256dh_length CHECK (length(p256dh) BETWEEN 80 AND 100),
  CONSTRAINT web_push_subscriptions_auth_length CHECK (length(auth) BETWEEN 20 AND 32)
);

CREATE INDEX IF NOT EXISTS web_push_subscriptions_team_user_idx
  ON public.web_push_subscriptions (team_id, user_id);

ALTER TABLE public.web_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS web_push_subscriptions_deny_client
  ON public.web_push_subscriptions;
CREATE POLICY web_push_subscriptions_deny_client
  ON public.web_push_subscriptions
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE public.web_push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.web_push_subscriptions TO service_role;

COMMIT;
