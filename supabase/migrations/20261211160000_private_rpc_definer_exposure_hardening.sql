BEGIN;

-- Move the privileged implementations out of PostgREST's exposed schema.
-- Public RPC names and signatures remain stable for existing clients.
DO $move_private_rpc$
BEGIN
  IF to_regprocedure('private.accept_team_invitation_definer(text)') IS NULL THEN
    EXECUTE 'ALTER FUNCTION public.accept_team_invitation(text) SET SCHEMA private';
    EXECUTE 'ALTER FUNCTION private.accept_team_invitation(text) RENAME TO accept_team_invitation_definer';
  ELSE
    EXECUTE 'DROP FUNCTION IF EXISTS public.accept_team_invitation(text)';
  END IF;

  IF to_regprocedure('private.create_team_invitation_definer(uuid,text,text,text)') IS NULL THEN
    EXECUTE 'ALTER FUNCTION public.create_team_invitation(uuid,text,text,text) SET SCHEMA private';
    EXECUTE 'ALTER FUNCTION private.create_team_invitation(uuid,text,text,text) RENAME TO create_team_invitation_definer';
  ELSE
    EXECUTE 'DROP FUNCTION IF EXISTS public.create_team_invitation(uuid,text,text,text)';
  END IF;

  IF to_regprocedure('private.manage_team_member_definer(uuid,uuid,text,text)') IS NULL THEN
    EXECUTE 'ALTER FUNCTION public.manage_team_member(uuid,uuid,text,text) SET SCHEMA private';
    EXECUTE 'ALTER FUNCTION private.manage_team_member(uuid,uuid,text,text) RENAME TO manage_team_member_definer';
  ELSE
    EXECUTE 'DROP FUNCTION IF EXISTS public.manage_team_member(uuid,uuid,text,text)';
  END IF;

  IF to_regprocedure('private.revoke_team_invitation_definer(uuid,uuid)') IS NULL THEN
    EXECUTE 'ALTER FUNCTION public.revoke_team_invitation(uuid,uuid) SET SCHEMA private';
    EXECUTE 'ALTER FUNCTION private.revoke_team_invitation(uuid,uuid) RENAME TO revoke_team_invitation_definer';
  ELSE
    EXECUTE 'DROP FUNCTION IF EXISTS public.revoke_team_invitation(uuid,uuid)';
  END IF;
END
$move_private_rpc$;

-- Only the authenticated role can invoke the private SECURITY DEFINER
-- implementations. The private schema is not exposed through PostgREST.
REVOKE ALL ON FUNCTION private.accept_team_invitation_definer(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.create_team_invitation_definer(uuid, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.manage_team_member_definer(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.revoke_team_invitation_definer(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.accept_team_invitation_definer(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.create_team_invitation_definer(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.manage_team_member_definer(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.revoke_team_invitation_definer(uuid, uuid) TO authenticated;

-- Exposed wrappers run as the caller and delegate to narrowly scoped private
-- SECURITY DEFINER functions that retain auth.uid(), rate limiting and audit.
CREATE FUNCTION public.accept_team_invitation(p_token_hash text)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.accept_team_invitation_definer(p_token_hash);
$function$;

CREATE FUNCTION public.create_team_invitation(
  p_team_id uuid,
  p_email text,
  p_role text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.create_team_invitation_definer(
    p_team_id, p_email, p_role, p_token_hash
  );
$function$;

CREATE FUNCTION public.manage_team_member(
  p_team_id uuid,
  p_user_id uuid,
  p_action text,
  p_role text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.manage_team_member_definer(
    p_team_id, p_user_id, p_action, p_role
  );
$function$;

CREATE FUNCTION public.revoke_team_invitation(
  p_team_id uuid,
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO ''
AS $function$
  SELECT private.revoke_team_invitation_definer(p_team_id, p_invitation_id);
$function$;

REVOKE ALL ON FUNCTION public.accept_team_invitation(text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.create_team_invitation(uuid, text, text, text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.manage_team_member(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.revoke_team_invitation(uuid, uuid) FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_team_invitation(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_team_member(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_team_invitation(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
