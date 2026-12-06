-- CI-only proposal until a Supabase CLI-generated timestamped migration is committed.
-- Apply only to the disposable PostgreSQL service used by Database Security CI.
BEGIN;

CREATE OR REPLACE FUNCTION private.accept_team_invitation_impl(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_user auth.users%ROWTYPE;
  v_invitation public.team_invitations%ROWTYPE;
  v_inviter_role text;
  v_existing_role text;
  v_rows integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN');
  END IF;

  SELECT * INTO v_user FROM auth.users WHERE id = v_user_id;
  IF NOT FOUND OR v_user.email IS NULL OR v_user.email_confirmed_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VERIFIED_EMAIL_REQUIRED');
  END IF;

  SELECT * INTO v_invitation
  FROM public.team_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_NOT_FOUND');
  END IF;

  -- Repeated requests are idempotent only for the user who already belongs
  -- to the invited team. Existing membership is never promoted by a retry.
  IF v_invitation.status = 'accepted' THEN
    SELECT role INTO v_existing_role
    FROM public.team_members
    WHERE team_id = v_invitation.team_id AND user_id = v_user_id;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'ok', true, 'team_id', v_invitation.team_id,
        'role', v_existing_role, 'already_accepted', true
      );
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_ALREADY_USED');
  END IF;

  IF v_invitation.status <> 'pending'
     OR v_invitation.accepted_at IS NOT NULL
     OR v_invitation.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_NOT_PENDING');
  END IF;

  IF v_invitation.expires_at <= now() THEN
    UPDATE public.team_invitations
    SET status = 'expired'
    WHERE id = v_invitation.id AND status = 'pending';
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_EXPIRED');
  END IF;

  IF lower(v_invitation.email) <> lower(v_user.email) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_EMAIL_MISMATCH');
  END IF;

  IF v_invitation.role NOT IN ('admin', 'member') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_ROLE_INVALID');
  END IF;

  SELECT role INTO v_inviter_role
  FROM public.team_members
  WHERE team_id = v_invitation.team_id
    AND user_id = v_invitation.invited_by;
  IF NOT FOUND OR v_inviter_role NOT IN ('owner', 'admin')
     OR (v_invitation.role = 'admin' AND v_inviter_role <> 'owner') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_ROLE_INVALID');
  END IF;

  SELECT role INTO v_existing_role
  FROM public.team_members
  WHERE team_id = v_invitation.team_id AND user_id = v_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.team_members(team_id, user_id, role)
    VALUES (v_invitation.team_id, v_user_id, v_invitation.role);
    v_existing_role := v_invitation.role;
  END IF;

  UPDATE public.team_invitations
  SET status = 'accepted', accepted_at = now()
  WHERE id = v_invitation.id AND status = 'pending'
    AND accepted_at IS NULL AND revoked_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Invitation state changed while locked';
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'team_id', v_invitation.team_id,
    'role', v_existing_role, 'already_accepted', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.revoke_team_invitation_impl(
  p_team_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_invitation public.team_invitations%ROWTYPE;
  v_actor_role text;
  v_rows integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF p_team_id IS NULL OR p_invitation_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INVITATION');
  END IF;

  SELECT * INTO v_invitation
  FROM public.team_invitations
  WHERE id = p_invitation_id AND team_id = p_team_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_NOT_FOUND');
  END IF;

  SELECT role INTO v_actor_role
  FROM public.team_members
  WHERE team_id = p_team_id AND user_id = v_user_id;
  IF NOT FOUND OR v_actor_role NOT IN ('owner', 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TEAM_ACCESS_DENIED');
  END IF;

  IF v_invitation.status = 'revoked' THEN
    RETURN jsonb_build_object('ok', true, 'already_revoked', true);
  END IF;
  IF v_invitation.status <> 'pending'
     OR v_invitation.accepted_at IS NOT NULL
     OR v_invitation.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_NOT_PENDING');
  END IF;

  UPDATE public.team_invitations
  SET status = 'revoked', revoked_at = now()
  WHERE id = v_invitation.id AND status = 'pending'
    AND accepted_at IS NULL AND revoked_at IS NULL;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Invitation state changed while locked';
  END IF;

  RETURN jsonb_build_object('ok', true, 'already_revoked', false);
END;
$function$;

REVOKE ALL ON FUNCTION private.accept_team_invitation_impl(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.revoke_team_invitation_impl(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.accept_team_invitation_impl(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.revoke_team_invitation_impl(uuid, uuid) TO authenticated;

-- Expose only SECURITY INVOKER RPC wrappers in the PostgREST schema. The
-- privileged implementations stay in the non-exposed private schema.
CREATE OR REPLACE FUNCTION public.accept_team_invitation(p_token_hash text)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.accept_team_invitation_impl(p_token_hash);
$function$;

CREATE OR REPLACE FUNCTION public.revoke_team_invitation(
  p_team_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.revoke_team_invitation_impl(p_team_id, p_invitation_id);
$function$;

REVOKE ALL ON FUNCTION public.accept_team_invitation(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_team_invitation(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_team_invitation(uuid, uuid) TO authenticated;

COMMIT;
