-- Forward-only correction for the initial RPC privilege boundary.
-- Public wrappers are the only authenticated entry points. They execute as the
-- migration owner, call the private SECURITY DEFINER implementations, enforce
-- a database-backed per-user/per-operation limit, and write audit events in the
-- same transaction. No caller-supplied identity is trusted.
BEGIN;

CREATE OR REPLACE FUNCTION private.consume_team_rpc_rate_limit(p_operation text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_key_hash text;
BEGIN
  IF v_user_id IS NULL
     OR p_operation NOT IN (
       'create_team_invitation',
       'accept_team_invitation',
       'revoke_team_invitation',
       'manage_team_member'
     ) THEN
    RETURN false;
  END IF;

  v_key_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(v_user_id::text || ':' || p_operation, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  -- The existing atomic limiter is callable by this postgres-owned definer
  -- function. The service-role-only public endpoint is not granted to clients.
  RETURN public.consume_api_rate_limit(v_key_hash, 60, 60);
END;
$function$;

REVOKE ALL ON FUNCTION private.consume_team_rpc_rate_limit(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_team_invitation(
  p_team_id uuid,
  p_email text,
  p_role text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF NOT private.consume_team_rpc_rate_limit('create_team_invitation') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMIT_EXCEEDED');
  END IF;

  v_result := private.create_team_invitation_impl(p_team_id, p_email, p_role, p_token_hash);
  IF v_result->>'ok' = 'true' THEN
    INSERT INTO public.team_audit_events
      (team_id, actor_user_id, event_type, details)
    VALUES (
      p_team_id, auth.uid(), 'team.invitation.created',
      pg_catalog.jsonb_build_object(
        'invitation_id', v_result->'invitation_id',
        'role', p_role
      )
    );
  END IF;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.accept_team_invitation(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF NOT private.consume_team_rpc_rate_limit('accept_team_invitation') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMIT_EXCEEDED');
  END IF;

  v_result := private.accept_team_invitation_impl(p_token_hash);
  IF v_result->>'ok' = 'true' AND coalesce((v_result->>'already_accepted')::boolean, false) = false THEN
    INSERT INTO public.team_audit_events
      (team_id, actor_user_id, event_type, details)
    VALUES (
      (v_result->>'team_id')::uuid, auth.uid(), 'team.invitation.accepted',
      pg_catalog.jsonb_build_object('invitation_id', v_result->'invitation_id')
    );
  END IF;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_team_invitation(
  p_team_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF NOT private.consume_team_rpc_rate_limit('revoke_team_invitation') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMIT_EXCEEDED');
  END IF;

  v_result := private.revoke_team_invitation_impl(p_team_id, p_invitation_id);
  IF v_result->>'ok' = 'true' AND coalesce((v_result->>'already_revoked')::boolean, false) = false THEN
    INSERT INTO public.team_audit_events
      (team_id, actor_user_id, event_type, details)
    VALUES (
      p_team_id, auth.uid(), 'team.invitation.revoked',
      pg_catalog.jsonb_build_object('invitation_id', p_invitation_id)
    );
  END IF;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.manage_team_member(
  p_team_id uuid,
  p_user_id uuid,
  p_action text,
  p_role text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF NOT private.consume_team_rpc_rate_limit('manage_team_member') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMIT_EXCEEDED');
  END IF;

  v_result := private.manage_team_member_impl(p_team_id, p_user_id, p_action, p_role);
  IF v_result->>'ok' = 'true' THEN
    INSERT INTO public.team_audit_events
      (team_id, actor_user_id, subject_user_id, event_type, details)
    VALUES (
      p_team_id, auth.uid(), p_user_id,
      CASE WHEN p_action = 'set_role'
        THEN 'team.member.role_changed'
        ELSE 'team.member.removed' END,
      pg_catalog.jsonb_build_object(
        'action', p_action,
        'previous_role', v_result->'previous_role',
        'new_role', v_result->'role'
      )
    );
  END IF;
  RETURN v_result;
END;
$function$;

-- The wrappers are deliberately SECURITY DEFINER: they are the narrow,
-- authenticated entry point that may call private implementations. All
-- authorization still derives from auth.uid() inside the implementation.
-- Supabase migrations run as postgres; make the definer owner explicit.
ALTER FUNCTION public.create_team_invitation(uuid, text, text, text) OWNER TO postgres;
ALTER FUNCTION public.accept_team_invitation(text) OWNER TO postgres;
ALTER FUNCTION public.revoke_team_invitation(uuid, uuid) OWNER TO postgres;
ALTER FUNCTION public.manage_team_member(uuid, uuid, text, text) OWNER TO postgres;
ALTER FUNCTION private.consume_team_rpc_rate_limit(text) OWNER TO postgres;

REVOKE ALL ON FUNCTION private.create_team_invitation_impl(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.manage_team_member_impl(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.accept_team_invitation_impl(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.revoke_team_invitation_impl(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.consume_team_rpc_rate_limit(text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_team_invitation(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.manage_team_member(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.accept_team_invitation(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.revoke_team_invitation(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_team_invitation(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_team_member(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_team_invitation(uuid, uuid) TO authenticated;

COMMIT;
