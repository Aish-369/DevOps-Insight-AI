BEGIN;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('61000000-0000-0000-0000-000000000001', 'rpc-owner@example.test', now()),
  ('61000000-0000-0000-0000-000000000002', 'rpc-invitee@example.test', now()),
  ('61000000-0000-0000-0000-000000000003', 'rpc-rate-limit@example.test', now());

INSERT INTO public.teams (id, name, owner_id)
VALUES ('62000000-0000-0000-0000-000000000001', 'Private RPC boundary test', '61000000-0000-0000-0000-000000000001');

CREATE SCHEMA rpc_attack;
CREATE FUNCTION rpc_attack.accept_team_invitation_impl(text)
RETURNS jsonb LANGUAGE sql AS $fake$
  SELECT '{"ok":true,"team_id":"62000000-0000-0000-0000-000000000001","role":"owner"}'::jsonb
$fake$;
GRANT USAGE ON SCHEMA rpc_attack TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_attack.accept_team_invitation_impl(text) TO authenticated;

DO $permission_matrix$
DECLARE
  public_functions text[] := ARRAY[
    'public.create_team_invitation(uuid,text,text,text)',
    'public.manage_team_member(uuid,uuid,text,text)',
    'public.accept_team_invitation(text)',
    'public.revoke_team_invitation(uuid,uuid)'
  ];
  private_functions text[] := ARRAY[
    'private.create_team_invitation_definer(uuid,text,text,text)',
    'private.manage_team_member_definer(uuid,uuid,text,text)',
    'private.accept_team_invitation_definer(text)',
    'private.revoke_team_invitation_definer(uuid,uuid)'
  ];
  implementation_functions text[] := ARRAY[
    'private.create_team_invitation_impl(uuid,text,text,text)',
    'private.manage_team_member_impl(uuid,uuid,text,text)',
    'private.accept_team_invitation_impl(text)',
    'private.revoke_team_invitation_impl(uuid,uuid)'
  ];
  fn text;
BEGIN
  FOREACH fn IN ARRAY public_functions LOOP
    IF NOT has_function_privilege('authenticated', fn, 'EXECUTE')
       OR has_function_privilege('anon', fn, 'EXECUTE')
       OR has_function_privilege('service_role', fn, 'EXECUTE')
       OR NOT has_function_privilege('postgres', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Public wrapper role grants are incorrect for %', fn;
    END IF;
    IF NOT (SELECT NOT p.prosecdef AND p.proowner = 'postgres'::regrole
            AND p.proconfig @> ARRAY['search_path=""']
            FROM pg_proc p WHERE p.oid = fn::regprocedure) THEN
      RAISE EXCEPTION 'Public wrapper must be postgres-owned SECURITY INVOKER with fixed search_path: %', fn;
    END IF;
  END LOOP;

  FOREACH fn IN ARRAY private_functions LOOP
    IF NOT has_function_privilege('authenticated', fn, 'EXECUTE')
       OR has_function_privilege('anon', fn, 'EXECUTE')
       OR has_function_privilege('service_role', fn, 'EXECUTE')
       OR NOT has_function_privilege('postgres', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Private RPC wrapper role grants are incorrect for %', fn;
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proowner = 'postgres'::regrole
            AND p.proconfig @> ARRAY['search_path=""']
            FROM pg_proc p WHERE p.oid = fn::regprocedure) THEN
      RAISE EXCEPTION 'Private implementation must be postgres-owned SECURITY DEFINER with fixed search_path: %', fn;
    END IF;
  END LOOP;

  FOREACH fn IN ARRAY implementation_functions LOOP
    IF has_function_privilege('authenticated', fn, 'EXECUTE')
       OR has_function_privilege('anon', fn, 'EXECUTE')
       OR has_function_privilege('service_role', fn, 'EXECUTE')
       OR NOT has_function_privilege('postgres', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Private low-level implementation must remain inaccessible to client roles: %', fn;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclobjtype = 'f'
      AND d.defaclnamespace = 'public'::regnamespace
      AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
      AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Public-schema default privileges grant future function execution to client/service roles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclobjtype = 'f'
      AND d.defaclnamespace = 'private'::regnamespace
      AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
      AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Default privileges grant direct execution on future private functions';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclobjtype = 'f'
      AND d.defaclnamespace = 0
      AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
      AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Postgres global default privileges still grant EXECUTE to untrusted roles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_default_acl d
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole = 'postgres'::regrole
      AND d.defaclobjtype = 'f'
      AND d.defaclnamespace = 'public'::regnamespace
      AND a.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole, 'service_role'::regrole)
      AND a.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Public-schema default privileges still grant EXECUTE to client roles';
  END IF;
  IF has_schema_privilege('anon', 'private', 'USAGE')
     OR has_schema_privilege('service_role', 'private', 'USAGE')
     OR NOT has_schema_privilege('authenticated', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'Private schema USAGE is not limited to authenticated RLS helper callers';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.consume_api_rate_limit(text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_api_rate_limit(text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Service-role-only rate limiter execution grants changed unexpectedly';
  END IF;

  IF NOT has_function_privilege('authenticated', 'private.is_team_member(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'private.is_team_admin(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role lost required RLS helper execution';
  END IF;
END
$permission_matrix$;

-- Actual role impersonation: authenticated can call the public wrapper but
-- cannot call the private implementation directly, even with private USAGE.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
SET LOCAL search_path = rpc_attack, public;
DO $authenticated_boundary$
DECLARE result jsonb;
BEGIN
  BEGIN
    EXECUTE 'SELECT private.accept_team_invitation_impl($1)'
      USING repeat('f', 64);
    RAISE EXCEPTION 'Authenticated role unexpectedly executed private implementation';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  result := public.accept_team_invitation(repeat('f',64));
  IF result->>'code' <> 'INVITATION_NOT_FOUND' THEN
    RAISE EXCEPTION 'Public wrapper did not invoke the private implementation safely: %', result;
  END IF;
END
$authenticated_boundary$;
RESET ROLE;

-- anon and service_role cannot execute the public user-authorized wrappers.
SET LOCAL ROLE anon;
DO $anon_denied$
BEGIN
  BEGIN
    PERFORM public.accept_team_invitation(repeat('f',64));
    RAISE EXCEPTION 'anon unexpectedly executed invitation RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$anon_denied$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $service_role_denied$
BEGIN
  BEGIN
    PERFORM public.accept_team_invitation(repeat('f',64));
    RAISE EXCEPTION 'service_role unexpectedly executed user-authorized invitation RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$service_role_denied$;
RESET ROLE;

-- The owner role can execute the wrapper, but no authenticated identity means
-- it still cannot impersonate a user or perform a privileged operation.
DO $owner_requires_identity$
DECLARE result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  result := public.accept_team_invitation(repeat('f',64));
  IF result->>'code' <> 'AUTH_REQUIRED' THEN
    RAISE EXCEPTION 'Missing JWT identity was not rejected: %', result;
  END IF;
END
$owner_requires_identity$;

-- A successful operation is audited in the same database transaction.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
DO $create_invitation_audited$
DECLARE result jsonb;
BEGIN
  result := public.create_team_invitation(
    '62000000-0000-0000-0000-000000000001',
    'rpc-invitee@example.test',
    'member',
    repeat('a',64)
  );
  IF result->>'ok' <> 'true' THEN
    RAISE EXCEPTION 'Invitation creation failed: %', result;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.team_audit_events
    WHERE team_id='62000000-0000-0000-0000-000000000001'
      AND actor_user_id='61000000-0000-0000-0000-000000000001'
      AND event_type='team.invitation.created'
      AND details->>'invitation_id' = result->>'invitation_id'
  ) THEN
    RAISE EXCEPTION 'Invitation creation did not write its audit event';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.team_audit_events
    WHERE details::text ILIKE '%' || repeat('a',64) || '%'
  ) THEN
    RAISE EXCEPTION 'Raw token hash leaked into audit details';
  END IF;
END
$create_invitation_audited$;
RESET ROLE;

-- Audit failure must roll back the business operation and rate-limit update.
CREATE FUNCTION public.test_reject_invitation_audit()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $audit_fail$
BEGIN
  IF NEW.event_type = 'team.invitation.created' THEN
    RAISE EXCEPTION 'injected audit write failure';
  END IF;
  RETURN NEW;
END
$audit_fail$;
CREATE TRIGGER test_reject_invitation_audit
BEFORE INSERT ON public.team_audit_events
FOR EACH ROW EXECUTE FUNCTION public.test_reject_invitation_audit();

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000001', true);
DO $audit_rollback$
DECLARE result jsonb;
BEGIN
  BEGIN
    result := public.create_team_invitation(
      '62000000-0000-0000-0000-000000000001',
      'rollback@example.test',
      'member',
      repeat('b',64)
    );
    RAISE EXCEPTION 'Injected audit failure did not occur';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Injected audit failure did not occur' THEN RAISE; END IF;
  END;
END
$audit_rollback$;
RESET ROLE;

DO $audit_rollback_check$
BEGIN
  IF EXISTS (SELECT 1 FROM public.team_invitations WHERE token_hash=repeat('b',64)) THEN
    RAISE EXCEPTION 'Invitation survived failed audit write';
  END IF;
END
$audit_rollback_check$;

DROP TRIGGER test_reject_invitation_audit ON public.team_audit_events;
DROP FUNCTION public.test_reject_invitation_audit();

-- Direct PostgREST RPC calls are rate-limited in PostgreSQL too, so callers
-- cannot bypass the Edge Function's outer limiter by invoking /rpc directly.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '61000000-0000-0000-0000-000000000003', true);
DO $database_rate_limit$
DECLARE
  i integer;
  result jsonb;
BEGIN
  FOR i IN 1..61 LOOP
    result := public.accept_team_invitation(repeat('f',64));
  END LOOP;
  IF result->>'code' <> 'RATE_LIMIT_EXCEEDED' THEN
    RAISE EXCEPTION 'Direct RPC invocation bypassed database rate limit: %', result;
  END IF;
END
$database_rate_limit$;
RESET ROLE;

ROLLBACK;
