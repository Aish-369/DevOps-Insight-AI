BEGIN;

DO $member_rpc_grants$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.manage_team_member(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.manage_team_member_impl(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.manage_team_member(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.manage_team_member_impl(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.manage_team_member(uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.manage_team_member_impl(uuid,uuid,text,text)', 'EXECUTE')
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.manage_team_member(uuid,uuid,text,text)'::regprocedure)
     OR (SELECT proowner::regrole::text FROM pg_proc WHERE oid = 'public.manage_team_member(uuid,uuid,text,text)'::regprocedure) <> 'postgres'
     OR NOT (SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.manage_team_member(uuid,uuid,text,text)'::regprocedure) THEN
    RAISE EXCEPTION 'Member management RPC least-privilege wrapper or owner is unsafe';
  END IF;
END
$member_rpc_grants$;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('50000000-0000-0000-0000-000000000001', 'membership-owner@example.test', now()),
  ('50000000-0000-0000-0000-000000000002', 'membership-admin@example.test', now()),
  ('50000000-0000-0000-0000-000000000003', 'membership-member@example.test', now()),
  ('50000000-0000-0000-0000-000000000004', 'membership-promote@example.test', now()),
  ('50000000-0000-0000-0000-000000000005', 'membership-second-owner@example.test', now()),
  ('50000000-0000-0000-0000-000000000006', 'membership-other-owner@example.test', now());

INSERT INTO public.teams (id, name, owner_id) VALUES
  ('51000000-0000-0000-0000-000000000001', 'Membership RPC Team One', '50000000-0000-0000-0000-000000000001'),
  ('51000000-0000-0000-0000-000000000002', 'Membership RPC Team Two', '50000000-0000-0000-0000-000000000006');

INSERT INTO public.team_members(team_id, user_id, role) VALUES
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'admin'),
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', 'member'),
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000004', 'member'),
  ('51000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000005', 'owner');

DO $member_rbac$
DECLARE result jsonb;
BEGIN
  -- Admin may change a member to member and remove a member, but cannot promote.
  PERFORM set_config('request.jwt.claim.sub', '50000000-0000-0000-0000-000000000002', true);
  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    'set_role', 'admin'
  );
  IF result->>'code' <> 'OWNER_PERMISSION_REQUIRED' THEN
    RAISE EXCEPTION 'Admin promotion was not rejected: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    'set_role', 'member'
  );
  IF result->>'ok' <> 'true' THEN RAISE EXCEPTION 'Admin member role operation failed: %', result; END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000005',
    'remove', NULL
  );
  IF result->>'code' <> 'OWNER_MEMBERSHIP_PROTECTED' THEN
    RAISE EXCEPTION 'Admin removed an owner: %', result;
  END IF;

  -- Owner can promote a member and remove an administrator.
  PERFORM set_config('request.jwt.claim.sub', '50000000-0000-0000-0000-000000000001', true);
  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000004',
    'set_role', 'admin'
  );
  IF result->>'ok' <> 'true' OR result->>'role' <> 'admin' THEN
    RAISE EXCEPTION 'Owner promotion failed: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000004',
    'remove', NULL
  );
  IF result->>'ok' <> 'true' OR result->>'previous_role' <> 'admin' THEN
    RAISE EXCEPTION 'Owner removal of admin failed: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001',
    'remove', NULL
  );
  IF result->>'code' <> 'SELF_MANAGEMENT_BLOCKED' THEN
    RAISE EXCEPTION 'Self-removal was not rejected: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000005',
    'set_role', 'owner'
  );
  IF result->>'code' <> 'OWNER_MEMBERSHIP_PROTECTED' THEN
    RAISE EXCEPTION 'Owner role mutation was not rejected: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000006',
    'remove', NULL
  );
  IF result->>'code' <> 'TEAM_MEMBER_NOT_FOUND' THEN
    RAISE EXCEPTION 'Cross-workspace member mutation was not rejected: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    'set_role', 'owner'
  );
  IF result->>'code' <> 'INVALID_ROLE' THEN
    RAISE EXCEPTION 'Invalid owner role assignment was not rejected: %', result;
  END IF;

  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000003',
    NULL, NULL
  );
  IF result->>'code' <> 'INVALID_MEMBER' THEN
    RAISE EXCEPTION 'Null action was not rejected: %', result;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '50000000-0000-0000-0000-000000000003', true);
  result := public.manage_team_member(
    '51000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002',
    'remove', NULL
  );
  IF result->>'code' <> 'TEAM_ADMIN_REQUIRED' THEN
    RAISE EXCEPTION 'Member was able to manage another membership: %', result;
  END IF;

  IF EXISTS (SELECT 1 FROM public.team_members WHERE team_id='51000000-0000-0000-0000-000000000001' AND user_id='50000000-0000-0000-0000-000000000004') THEN
    RAISE EXCEPTION 'Removed member still has membership';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id='51000000-0000-0000-0000-000000000001' AND user_id='50000000-0000-0000-0000-000000000005' AND role='owner') THEN
    RAISE EXCEPTION 'Protected owner membership changed';
  END IF;
END
$member_rbac$;

ROLLBACK;
