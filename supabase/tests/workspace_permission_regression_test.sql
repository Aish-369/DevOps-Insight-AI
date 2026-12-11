BEGIN;

-- Isolated fixtures: this test runs after the schema migrations in the
-- PostgreSQL CI service and rolls every row back at the end.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('20000000-0000-0000-0000-000000000001', 'db-owner-one@example.test', '{"full_name":"DB Owner One"}'),
  ('20000000-0000-0000-0000-000000000002', 'db-owner-two@example.test', '{"full_name":"DB Owner Two"}'),
  ('20000000-0000-0000-0000-000000000003', 'db-admin-one@example.test', '{"full_name":"DB Admin One"}'),
  ('20000000-0000-0000-0000-000000000004', 'db-member-one@example.test', '{"full_name":"DB Member One"}'),
  ('20000000-0000-0000-0000-000000000005', 'db-outsider@example.test', '{"full_name":"DB Outsider"}'),
  ('20000000-0000-0000-0000-000000000006', 'db-owner-three@example.test', '{"full_name":"DB Owner Three"}');

INSERT INTO public.teams (id, name, owner_id) VALUES
  ('21000000-0000-0000-0000-000000000001', 'Permission Team One', '20000000-0000-0000-0000-000000000001'),
  ('21000000-0000-0000-0000-000000000002', 'Permission Team Two', '20000000-0000-0000-0000-000000000002');

INSERT INTO public.team_members (team_id, user_id, role) VALUES
  ('21000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'admin'),
  ('21000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004', 'member');

INSERT INTO public.team_invitations
  (team_id, email, role, invited_by, status, expires_at, token_hash)
VALUES
  ('21000000-0000-0000-0000-000000000001', 'invite-one@example.test', 'member',
   '20000000-0000-0000-0000-000000000001', 'pending', now() + interval '7 days', repeat('a', 64)),
  ('21000000-0000-0000-0000-000000000002', 'invite-two@example.test', 'member',
   '20000000-0000-0000-0000-000000000002', 'pending', now() + interval '7 days', repeat('b', 64));

INSERT INTO public.team_messages (id, team_id, sender_id, body) VALUES
  ('22000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', 'Team One owner message'),
  ('22000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000002', 'Team Two owner message');

-- Owner: sees only the owned workspace, cannot manage membership rows directly.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000001', true);
DO $owner_isolation$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM public.teams;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Owner can see another workspace or cannot see their own workspace';
  END IF;
  IF (SELECT count(*) FROM public.team_messages) <> 1 THEN
    RAISE EXCEPTION 'Owner can read messages outside their workspace';
  END IF;
  IF has_table_privilege(current_user, 'public.team_members', 'INSERT')
     OR has_table_privilege(current_user, 'public.team_members', 'UPDATE')
     OR has_table_privilege(current_user, 'public.team_members', 'DELETE') THEN
    RAISE EXCEPTION 'Owner has direct membership mutation privileges';
  END IF;
END
$owner_isolation$;

-- Admin: can update workspace metadata and read invitations for their own team,
-- but cannot see or mutate a different workspace.
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000003', true);
DO $admin_permissions$
DECLARE affected integer;
BEGIN
  IF (SELECT count(*) FROM public.teams) <> 1 THEN
    RAISE EXCEPTION 'Admin workspace SELECT isolation failed';
  END IF;
  IF (SELECT count(email) FROM public.team_invitations) <> 1 THEN
    RAISE EXCEPTION 'Admin cannot read own-team invitations or can read another team invitation';
  END IF;
  UPDATE public.teams SET name = 'Permission Team One Updated'
  WHERE id = '21000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN
    RAISE EXCEPTION 'Admin cannot update own workspace metadata';
  END IF;
  UPDATE public.teams SET name = 'Cross-workspace mutation'
  WHERE id = '21000000-0000-0000-0000-000000000002';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'Admin updated a workspace they do not belong to';
  END IF;
  IF has_table_privilege(current_user, 'public.team_invitations', 'INSERT')
     OR has_table_privilege(current_user, 'public.team_invitations', 'UPDATE')
     OR has_table_privilege(current_user, 'public.team_members', 'INSERT') THEN
    RAISE EXCEPTION 'Admin can bypass invitation or membership Edge Function authorization';
  END IF;
END
$admin_permissions$;

-- Member: read-only workspace access; no invitation visibility or admin writes.
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000004', true);
DO $member_permissions$
DECLARE affected integer;
BEGIN
  IF (SELECT count(*) FROM public.teams) <> 1 THEN
    RAISE EXCEPTION 'Member cannot read their workspace or can read another workspace';
  END IF;
  IF (SELECT count(*) FROM public.team_invitations) <> 0 THEN
    RAISE EXCEPTION 'Member can read workspace invitations';
  END IF;
  UPDATE public.teams SET name = 'Member escalation'
  WHERE id = '21000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'Member updated workspace metadata';
  END IF;
  IF has_table_privilege(current_user, 'public.team_members', 'INSERT')
     OR has_table_privilege(current_user, 'public.team_invitations', 'INSERT') THEN
    RAISE EXCEPTION 'Member can directly create membership or invitation rows';
  END IF;
  UPDATE public.team_messages SET body = 'Member changed another user message'
  WHERE id = '22000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 0 THEN
    RAISE EXCEPTION 'Member edited a message authored by another user';
  END IF;
END
$member_permissions$;

-- Unauthenticated/outsider identity: authenticated role with no membership
-- must see no workspace, messages or invitation rows.
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000005', true);
DO $outsider_isolation$
BEGIN
  IF (SELECT count(*) FROM public.teams) <> 0
     OR (SELECT count(*) FROM public.team_messages) <> 0
     OR (SELECT count(*) FROM public.team_invitations) <> 0 THEN
    RAISE EXCEPTION 'Non-member can access workspace data';
  END IF;
END
$outsider_isolation$;

RESET ROLE;

-- The owner INSERT ... RETURNING contract must remain valid, and the trigger
-- must create the owner membership without granting direct membership INSERT.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '20000000-0000-0000-0000-000000000006', true);
DO $create_workspace_returning$
DECLARE created_team_id uuid;
BEGIN
  INSERT INTO public.teams (name, owner_id)
  VALUES ('Created Through Returning', '20000000-0000-0000-0000-000000000006')
  RETURNING id INTO created_team_id;
  PERFORM set_config('test.created_team_id', created_team_id::text, true);
END
$create_workspace_returning$;
RESET ROLE;

DO $owner_membership_creation$
DECLARE created_team_id uuid := current_setting('test.created_team_id')::uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE team_id = created_team_id
      AND user_id = '20000000-0000-0000-0000-000000000006'
      AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Team creation did not atomically create owner membership';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND policyname = 'teams_select_member_or_owner' AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Required owner SELECT policy for INSERT RETURNING is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND policyname IN ('teams_select_member', 'teams_select_owner')
  ) THEN
    RAISE EXCEPTION 'Legacy duplicate workspace SELECT policies remain';
  END IF;
  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND cmd = 'SELECT' AND roles @> ARRAY['authenticated']::name[]
  ) <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one authenticated workspace SELECT policy';
  END IF;
END
$owner_membership_creation$;

ROLLBACK;
