BEGIN;

CREATE TABLE IF NOT EXISTS public.webhook_replay_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id text NOT NULL REFERENCES public.webhook_events(delivery_id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number BETWEEN 1 AND 8),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'accepted', 'failed', 'processed')),
  github_delivery_id bigint,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT webhook_replay_requests_idempotency_key_key UNIQUE (idempotency_key),
  CONSTRAINT webhook_replay_requests_delivery_attempt_key UNIQUE (delivery_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS webhook_replay_requests_team_created_idx
  ON public.webhook_replay_requests (team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS webhook_replay_requests_delivery_created_idx
  ON public.webhook_replay_requests (delivery_id, created_at DESC);

ALTER TABLE public.webhook_replay_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS webhook_replay_requests_deny_client
  ON public.webhook_replay_requests;
CREATE POLICY webhook_replay_requests_deny_client
  ON public.webhook_replay_requests
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

REVOKE ALL ON TABLE public.webhook_replay_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.webhook_replay_requests TO service_role;

CREATE OR REPLACE FUNCTION public.claim_webhook_replay(
  p_delivery_id text,
  p_team_id uuid,
  p_requested_by uuid,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event public.webhook_events%ROWTYPE;
  v_existing public.webhook_replay_requests%ROWTYPE;
  v_installation_team_id uuid;
  v_last_attempt integer;
  v_attempt_number integer;
  v_request_id uuid;
BEGIN
  IF p_delivery_id IS NULL
     OR p_delivery_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR p_team_id IS NULL
     OR p_requested_by IS NULL
     OR p_idempotency_key IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REQUEST');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.team_members AS tm
    WHERE tm.team_id = p_team_id
      AND tm.user_id = p_requested_by
      AND tm.role IN ('owner', 'admin')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  END IF;

  SELECT *
  INTO v_existing
  FROM public.webhook_replay_requests
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.delivery_id <> p_delivery_id
       OR v_existing.team_id <> p_team_id
       OR v_existing.requested_by <> p_requested_by THEN
      RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REUSED');
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'request_id', v_existing.id,
      'attempt_number', v_existing.attempt_number,
      'status', v_existing.status
    );
  END IF;

  SELECT *
  INTO v_event
  FROM public.webhook_events
  WHERE delivery_id = p_delivery_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DELIVERY_NOT_FOUND');
  END IF;

  -- Recheck after the event row lock so concurrent retries with the same key
  -- observe the first committed request and return it idempotently.
  SELECT *
  INTO v_existing
  FROM public.webhook_replay_requests
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.delivery_id <> p_delivery_id
       OR v_existing.team_id <> p_team_id
       OR v_existing.requested_by <> p_requested_by THEN
      RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REUSED');
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'request_id', v_existing.id,
      'attempt_number', v_existing.attempt_number,
      'status', v_existing.status
    );
  END IF;

  IF v_event.status = 'processed' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DELIVERY_ALREADY_PROCESSED');
  END IF;

  IF v_event.dead THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DELIVERY_DEAD_LETTERED');
  END IF;

  IF v_event.status NOT IN ('failed', 'unmatched')
     OR (v_event.status = 'unmatched'
         AND v_event.last_error IS DISTINCT FROM 'INSTALLATION_NOT_MAPPED') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DELIVERY_NOT_RETRYABLE');
  END IF;

  IF v_event.received_at > now() + interval '5 minutes'
     OR v_event.received_at < now() - interval '3 days' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'DELIVERY_EXPIRED');
  END IF;

  IF v_event.installation_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INSTALLATION_NOT_MAPPED');
  END IF;

  SELECT gi.team_id
  INTO v_installation_team_id
  FROM public.github_installations AS gi
  WHERE gi.installation_id = v_event.installation_id
    AND gi.deleted_at IS NULL
    AND gi.suspended_at IS NULL
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INSTALLATION_NOT_MAPPED');
  END IF;

  IF v_installation_team_id <> p_team_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKSPACE_MISMATCH');
  END IF;

  SELECT COALESCE(MAX(wrr.attempt_number), 0)
  INTO v_last_attempt
  FROM public.webhook_replay_requests AS wrr
  WHERE wrr.delivery_id = p_delivery_id;

  v_attempt_number := GREATEST(COALESCE(v_event.attempts, 0), v_last_attempt) + 1;
  IF v_attempt_number > 8 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'MAX_ATTEMPTS_REACHED');
  END IF;

  SELECT *
  INTO v_existing
  FROM public.webhook_replay_requests AS wrr
  WHERE wrr.delivery_id = p_delivery_id
    AND wrr.status IN ('requested', 'accepted')
    AND wrr.created_at > now() - interval '2 minutes'
  ORDER BY wrr.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'REPLAY_ALREADY_REQUESTED',
      'request_id', v_existing.id,
      'attempt_number', v_existing.attempt_number,
      'status', v_existing.status
    );
  END IF;

  INSERT INTO public.webhook_replay_requests (
    delivery_id,
    team_id,
    requested_by,
    idempotency_key,
    attempt_number,
    status
  )
  VALUES (
    p_delivery_id,
    p_team_id,
    p_requested_by,
    p_idempotency_key,
    v_attempt_number,
    'requested'
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_request_id;

  IF v_request_id IS NULL THEN
    SELECT *
    INTO v_existing
    FROM public.webhook_replay_requests
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND AND v_existing.delivery_id = p_delivery_id
       AND v_existing.team_id = p_team_id
       AND v_existing.requested_by = p_requested_by THEN
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent', true,
        'request_id', v_existing.id,
        'attempt_number', v_existing.attempt_number,
        'status', v_existing.status
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'IDEMPOTENCY_KEY_REUSED');
  END IF;

  INSERT INTO public.team_audit_events (
    team_id,
    actor_user_id,
    event_type,
    details
  )
  VALUES (
    p_team_id,
    p_requested_by,
    'webhook.delivery.replay_requested',
    jsonb_build_object(
      'request_id', v_request_id,
      'delivery_id', p_delivery_id,
      'event_type', v_event.event_type,
      'attempt_number', v_attempt_number
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'request_id', v_request_id,
    'attempt_number', v_attempt_number,
    'status', 'requested'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_webhook_replay(text, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_replay(text, uuid, uuid, uuid)
  TO service_role;

COMMIT;
