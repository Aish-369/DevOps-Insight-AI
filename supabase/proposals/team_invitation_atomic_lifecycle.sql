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
        'role', v_existing_role, 'invitation_id', v_invitation.id, 'already_accepted', true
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
    AND user_id = v_invitation.invited_by
  FOR UPDATE;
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
    'role', v_existing_role, 'invitation_id', v_invitation.id, 'already_accepted', false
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
  WHERE team_id = p_team_id AND user_id = v_user_id
  FOR UPDATE;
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

CREATE OR REPLACE FUNCTION private.create_team_invitation_impl(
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
  v_user_id uuid := auth.uid();
  v_user auth.users%ROWTYPE;
  v_inviter_role text;
  v_invitation_id uuid;
  v_expires_at timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF p_team_id IS NULL OR p_email IS NULL
     OR length(trim(p_email)) > 254
     OR trim(p_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     OR p_role IS NULL OR p_role NOT IN ('admin', 'member')
     OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_INVITATION');
  END IF;

  SELECT * INTO v_user FROM auth.users WHERE id = v_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF lower(v_user.email) = lower(trim(p_email)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SELF_INVITATION');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = p_team_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND');
  END IF;

  SELECT role INTO v_inviter_role
  FROM public.team_members
  WHERE team_id = p_team_id AND user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_inviter_role NOT IN ('owner', 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TEAM_ACCESS_DENIED');
  END IF;
  IF v_inviter_role = 'admin' AND p_role <> 'member' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ROLE_ESCALATION_DENIED');
  END IF;

  v_expires_at := now() + interval '7 days';
  BEGIN
    INSERT INTO public.team_invitations
      (team_id, email, role, invited_by, status, token_hash, expires_at)
    VALUES
      (p_team_id, lower(trim(p_email)), p_role, v_user_id, 'pending',
       p_token_hash, v_expires_at)
    RETURNING id INTO v_invitation_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVITATION_ALREADY_PENDING');
  END;

  RETURN jsonb_build_object('ok', true, 'invitation_id', v_invitation_id,
    'expires_at', v_expires_at);
END;
$function$;

CREATE OR REPLACE FUNCTION private.manage_team_member_impl(
  p_team_id uuid,
  p_user_id uuid,
  p_action text,
  p_role text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_rows integer;
BEGIN
  IF v_actor_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED');
  END IF;
  IF p_team_id IS NULL OR p_user_id IS NULL OR p_action IS NULL
     OR p_action NOT IN ('remove', 'set_role') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MEMBER');
  END IF;
  IF v_actor_id = p_user_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SELF_MANAGEMENT_BLOCKED');
  END IF;

  SELECT role INTO v_actor_role
  FROM public.team_members
  WHERE team_id = p_team_id AND user_id = v_actor_id
  FOR UPDATE;
  IF NOT FOUND OR v_actor_role NOT IN ('owner', 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TEAM_ADMIN_REQUIRED');
  END IF;

  SELECT role INTO v_target_role
  FROM public.team_members
  WHERE team_id = p_team_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TEAM_MEMBER_NOT_FOUND');
  END IF;
  IF v_target_role = 'owner' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OWNER_MEMBERSHIP_PROTECTED');
  END IF;
  IF v_actor_role = 'admin' AND v_target_role <> 'member' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OWNER_PERMISSION_REQUIRED');
  END IF;

  IF p_action = 'set_role' THEN
    IF p_role IS NULL OR p_role NOT IN ('member', 'admin') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ROLE');
    END IF;
    IF v_actor_role <> 'owner' AND p_role <> 'member' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'OWNER_PERMISSION_REQUIRED');
    END IF;

    UPDATE public.team_members
    SET role = p_role
    WHERE team_id = p_team_id AND user_id = p_user_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION 'Membership role update lost its locked target row';
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'action', 'set_role',
      'previous_role', v_target_role, 'role', p_role
    );
  END IF;

  DELETE FROM public.team_members
  WHERE team_id = p_team_id AND user_id = p_user_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'Membership removal lost its locked target row';
  END IF;
  RETURN jsonb_build_object(
    'ok', true, 'action', 'remove', 'previous_role', v_target_role
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.create_team_invitation_impl(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.manage_team_member_impl(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.accept_team_invitation_impl(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.revoke_team_invitation_impl(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.create_team_invitation_impl(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.manage_team_member_impl(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.accept_team_invitation_impl(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.revoke_team_invitation_impl(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_team_invitation(
  p_team_id uuid,
  p_email text,
  p_role text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.create_team_invitation_impl(p_team_id, p_email, p_role, p_token_hash);
$function$;

REVOKE ALL ON FUNCTION public.create_team_invitation(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_team_invitation(uuid, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_team_member(
  p_team_id uuid,
  p_user_id uuid,
  p_action text,
  p_role text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.manage_team_member_impl(p_team_id, p_user_id, p_action, p_role);
$function$;

REVOKE ALL ON FUNCTION public.manage_team_member(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_team_member(uuid, uuid, text, text) TO authenticated;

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
