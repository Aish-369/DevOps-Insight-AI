BEGIN;

DO $$
DECLARE
  app_table text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'profiles','teams','team_members','team_invitations','team_projects',
    'github_installations','team_repositories','workflow_runs','workflow_jobs',
    'activity_events','webhook_events','failure_analyses','analysis_feedback',
    'alert_channels','alert_rules','alerts_sent','team_audit_events',
    'github_installation_states','team_ai_usage','workflow_run_attempts',
    'pending_workflow_jobs'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = app_table AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on public.%', app_table;
    END IF;
  END LOOP;

  IF has_table_privilege('anon', 'public.teams', 'SELECT') THEN
    RAISE EXCEPTION 'anon unexpectedly has SELECT on teams';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND policyname = 'teams_select_member_or_owner'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Workspace owners cannot select their newly created workspace';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND policyname = 'teams_update_admin'
      AND cmd = 'UPDATE'
  ) THEN
    RAISE EXCEPTION 'Workspace admins must not update workspace settings';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teams'
      AND policyname = 'teams_update_owner'
      AND cmd = 'UPDATE'
      AND roles = ARRAY['authenticated']::name[]
      AND qual LIKE '%owner_id%'
      AND with_check LIKE '%owner_id%'
  ) THEN
    RAISE EXCEPTION 'Workspace settings must be updateable by owners only';
  END IF;
  IF has_table_privilege('anon', 'public.profiles', 'INSERT') THEN
    RAISE EXCEPTION 'anon unexpectedly has INSERT on profiles';
  END IF;
  IF has_table_privilege('authenticated', 'public.team_members', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has INSERT on team_members';
  END IF;
  IF has_table_privilege('authenticated', 'public.team_invitations', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has INSERT on team_invitations';
  END IF;
  IF has_table_privilege('authenticated', 'public.team_members', 'DELETE') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has DELETE on team_members';
  END IF;
  IF has_function_privilege('authenticated', 'private.prevent_last_team_owner()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can execute the owner guard function directly';
  END IF;
  IF has_table_privilege('authenticated', 'public.webhook_events', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has SELECT on webhook_events';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.webhook_events'::regclass
      AND pg_get_constraintdef(oid) LIKE '%processing%'
  ) THEN
    RAISE EXCEPTION 'webhook processing state is not constrained in the schema';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'alerts_sent'
      AND column_name = 'attempt_count'
  ) THEN
    RAISE EXCEPTION 'alert delivery attempt counter is missing';
  END IF;
  IF has_table_privilege('anon', 'public.workflow_run_attempts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.workflow_run_attempts', 'SELECT')
     OR has_table_privilege('anon', 'public.pending_workflow_jobs', 'SELECT')
     OR has_table_privilege('authenticated', 'public.pending_workflow_jobs', 'SELECT') THEN
    RAISE EXCEPTION 'client roles can read internal workflow reconciliation tables';
  END IF;
  IF has_table_privilege('anon', 'private.api_rate_limits', 'SELECT')
     OR has_table_privilege('authenticated', 'private.api_rate_limits', 'SELECT') THEN
    RAISE EXCEPTION 'client roles can read shared rate-limit buckets';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'private' AND c.relname = 'api_rate_limits'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on private.api_rate_limits';
  END IF;
  IF NOT has_table_privilege('service_role', 'private.api_rate_limits', 'SELECT')
     OR NOT has_table_privilege('service_role', 'private.api_rate_limits', 'INSERT')
     OR NOT has_table_privilege('service_role', 'private.api_rate_limits', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'private.api_rate_limits', 'DELETE')
     OR NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'service_role lost its required private rate-limit access';
  END IF;
  IF has_function_privilege('anon', 'public.consume_api_rate_limit(text,integer,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_api_rate_limit(text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'browser roles can execute the internal rate-limit function';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.consume_api_rate_limit(text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service role cannot execute the shared rate-limit function';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.alerts_sent'::regclass
      AND conname = 'alerts_sent_status_check'
      AND pg_get_constraintdef(oid) LIKE '%delivery_unknown%'
  ) THEN
    RAISE EXCEPTION 'ambiguous provider-delivery state is not constrained';
  END IF;
  IF has_table_privilege('authenticated', 'public.github_installation_states', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has SELECT on github_installation_states';
  END IF;
  IF has_table_privilege('anon', 'public.team_ai_usage', 'SELECT')
     OR has_table_privilege('authenticated', 'public.team_ai_usage', 'SELECT') THEN
    RAISE EXCEPTION 'client roles can read private AI usage counters';
  END IF;
  IF has_function_privilege('anon', 'public.claim_team_ai_analysis(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_team_ai_analysis(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'client roles can claim server-side AI quota';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.claim_team_ai_analysis(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service role cannot claim AI quota';
  END IF;
  IF has_schema_privilege('anon', 'private', 'USAGE') THEN
    RAISE EXCEPTION 'anon unexpectedly has USAGE on private schema';
  END IF;
  IF has_table_privilege('authenticated', 'public.alert_rules', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can update alert_rules primary key';
  END IF;
  IF has_column_privilege('authenticated', 'public.analysis_feedback', 'team_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can move feedback to another team';
  END IF;
  IF has_column_privilege('authenticated', 'public.teams', 'owner_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can modify teams.owner_id';
  END IF;
  IF has_column_privilege('authenticated', 'public.team_projects', 'created_by', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can modify team_projects.created_by';
  END IF;
  IF has_column_privilege('authenticated', 'public.alert_channels', 'verified_at', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated can modify alert_channels.verified_at';
  END IF;
  IF has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE') THEN
    RAISE EXCEPTION 'browser roles can execute auth profile trigger function';
  END IF;
  IF has_function_privilege('anon', 'private.is_team_member(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute private.is_team_member';
  END IF;
  IF NOT has_function_privilege('authenticated', 'private.is_team_member(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute the RLS helper';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid IN (
      'public.accept_team_invitation(text)'::regprocedure,
      'public.create_team_invitation(uuid,text,text,text)'::regprocedure,
      'public.manage_team_member(uuid,uuid,text,text)'::regprocedure,
      'public.revoke_team_invitation(uuid,uuid)'::regprocedure
    )
    AND p.prosecdef
  ) THEN
    RAISE EXCEPTION 'Exposed invitation/member RPC wrappers must be SECURITY INVOKER';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid IN (
      'private.accept_team_invitation_definer(text)'::regprocedure,
      'private.create_team_invitation_definer(uuid,text,text,text)'::regprocedure,
      'private.manage_team_member_definer(uuid,uuid,text,text)'::regprocedure,
      'private.revoke_team_invitation_definer(uuid,uuid)'::regprocedure
    )
    AND (NOT p.prosecdef OR NOT (p.proconfig @> ARRAY['search_path=""']))
  ) THEN
    RAISE EXCEPTION 'Private RPC implementations must remain SECURITY DEFINER with fixed search_path';
  END IF;
  IF to_regprocedure('public.is_team_member(uuid)') IS NOT NULL
     OR to_regprocedure('public.is_team_admin(uuid)') IS NOT NULL
     OR to_regprocedure('public.add_team_owner_membership()') IS NOT NULL THEN
    RAISE EXCEPTION 'legacy exposed SECURITY DEFINER functions still exist';
  END IF;
  CREATE TABLE public.default_privilege_probe (id uuid);
  IF has_table_privilege('anon', 'public.default_privilege_probe', 'SELECT')
     OR has_table_privilege('authenticated', 'public.default_privilege_probe', 'SELECT') THEN
    RAISE EXCEPTION 'new public tables inherit broad default SELECT privileges';
  END IF;
  CREATE FUNCTION public.default_function_probe() RETURNS integer
  LANGUAGE sql AS 'SELECT 1';
  IF has_function_privilege('anon', 'public.default_function_probe()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.default_function_probe()', 'EXECUTE') THEN
    RAISE EXCEPTION 'new public functions inherit broad default EXECUTE privileges';
  END IF;
  DROP FUNCTION public.default_function_probe();
  DROP TABLE public.default_privilege_probe;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_id_auth_users_fkey'
  ) THEN
    RAISE EXCEPTION 'duplicate profiles foreign key remains';
  END IF;
END
$$;

INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-000000000001', 'owner-one@example.test', '{"full_name":"Owner One"}'),
  ('00000000-0000-0000-0000-000000000002', 'owner-two@example.test', '{"full_name":"Owner Two"}'),
  ('00000000-0000-0000-0000-000000000003', 'member-one@example.test', '{"full_name":"Member One"}');

DO $profile_trigger$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = '00000000-0000-0000-0000-000000000001'
      AND display_name = 'Owner One'
  ) THEN
    RAISE EXCEPTION 'auth.users profile creation trigger did not populate the owner profile';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = '00000000-0000-0000-0000-000000000003'
      AND display_name = 'Member One'
  ) THEN
    RAISE EXCEPTION 'auth.users profile creation trigger did not populate the member profile';
  END IF;
END
$profile_trigger$;

INSERT INTO public.teams(id, name, owner_id) VALUES
  ('10000000-0000-0000-0000-000000000001', 'Team One', '00000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'Team Two', '00000000-0000-0000-0000-000000000002');

INSERT INTO public.alert_rules(team_id, daily_ai_cap)
VALUES ('10000000-0000-0000-0000-000000000001', 1);

SET LOCAL ROLE service_role;
DO $ai_quota$
DECLARE
  first_claim boolean;
  second_claim boolean;
BEGIN
  SELECT public.claim_team_ai_analysis('10000000-0000-0000-0000-000000000001')
  INTO first_claim;
  SELECT public.claim_team_ai_analysis('10000000-0000-0000-0000-000000000001')
  INTO second_claim;
  IF first_claim IS DISTINCT FROM true OR second_claim IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Daily AI quota was not enforced atomically';
  END IF;
END
$ai_quota$;

DO $rate_limit$
DECLARE
  first_rate_claim boolean;
  second_rate_claim boolean;
  third_rate_claim boolean;
  independent_rate_claim boolean;
BEGIN
  SELECT public.consume_api_rate_limit(repeat('a', 64), 2, 3600)
    INTO first_rate_claim;
  SELECT public.consume_api_rate_limit(repeat('a', 64), 2, 3600)
    INTO second_rate_claim;
  SELECT public.consume_api_rate_limit(repeat('a', 64), 2, 3600)
    INTO third_rate_claim;
  SELECT public.consume_api_rate_limit(repeat('b', 64), 2, 3600)
    INTO independent_rate_claim;
  IF first_rate_claim IS DISTINCT FROM true
     OR second_rate_claim IS DISTINCT FROM true
     OR third_rate_claim IS DISTINCT FROM false
     OR independent_rate_claim IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Shared rate-limit buckets did not enforce per-key limits';
  END IF;
END
$rate_limit$;
RESET ROLE;


-- The owner invariant is enforced by a trigger even for service-role mutations.
DO $owner_guard$
DECLARE
  owner_count integer;
BEGIN
  SELECT count(*) INTO owner_count
  FROM public.team_members
  WHERE team_id = '10000000-0000-0000-0000-000000000001' AND role = 'owner';
  IF owner_count <> 1 THEN
    RAISE EXCEPTION 'Fixture must begin with exactly one owner';
  END IF;
  BEGIN
    DELETE FROM public.team_members
    WHERE team_id = '10000000-0000-0000-0000-000000000001'
      AND user_id = '00000000-0000-0000-0000-000000000001'
      AND role = 'owner';
    RAISE EXCEPTION 'Last owner deletion was not blocked';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'A team must retain at least one owner' THEN
      RAISE;
    END IF;
  END;
END
$owner_guard$;


INSERT INTO public.team_members(team_id,user_id,role)
VALUES ('10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000003','member');

-- Two workspaces have separate chat records. These fixtures are synthetic and
-- exist only inside this rolled-back PostgreSQL integration test.
INSERT INTO public.team_messages(id,team_id,sender_id,body) VALUES
  ('20000000-0000-0000-0000-000000000001',
   '10000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000001','Team One private message'),
  ('20000000-0000-0000-0000-000000000002',
   '10000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-000000000002','Team Two private message');

INSERT INTO public.github_installations(installation_id,team_id,account_login,account_type)
VALUES (9001,'10000000-0000-0000-0000-000000000001','team-one','Organization');
INSERT INTO public.team_repositories(github_repo_id,team_id,installation_id,full_name)
VALUES (8001,'10000000-0000-0000-0000-000000000001',9001,'team-one/service');
INSERT INTO public.workflow_runs(github_run_id,team_id,github_repo_id,workflow_name,run_number,status,conclusion)
VALUES (7001,'10000000-0000-0000-0000-000000000001',8001,'CI',10,'completed','failure');

-- A repository, workflow run or job must not be reassigned by an upsert from
-- another workspace. The application targets the matching composite unique
-- key; the global primary key then rejects a different workspace owner.
INSERT INTO public.github_installations(installation_id,team_id,account_login,account_type)
VALUES (9002,'10000000-0000-0000-0000-000000000002','team-two','Organization');
INSERT INTO public.team_repositories(github_repo_id,team_id,installation_id,full_name)
VALUES (8002,'10000000-0000-0000-0000-000000000002',9002,'team-two/service');
INSERT INTO public.workflow_runs(github_run_id,team_id,github_repo_id,workflow_name,run_number,status,conclusion)
VALUES (7002,'10000000-0000-0000-0000-000000000002',8002,'CI',20,'completed','success');
INSERT INTO public.workflow_jobs(github_job_id,team_id,github_run_id,name,status,conclusion)
VALUES (7101,'10000000-0000-0000-0000-000000000001',7001,'Build','completed','failure');

DO $workspace_upsert_ownership$
BEGIN
  BEGIN
    INSERT INTO public.team_repositories(github_repo_id,team_id,installation_id,full_name)
    VALUES (8001,'10000000-0000-0000-0000-000000000002',9002,'team-two/takeover')
    ON CONFLICT (github_repo_id,team_id)
    DO UPDATE SET full_name = EXCLUDED.full_name;
    RAISE EXCEPTION 'Repository upsert reassigned a repository across workspaces';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.workflow_runs(github_run_id,team_id,github_repo_id,workflow_name,run_number,status,conclusion)
    VALUES (7001,'10000000-0000-0000-0000-000000000002',8002,'Takeover',99,'completed','success')
    ON CONFLICT (github_run_id,team_id)
    DO UPDATE SET workflow_name = EXCLUDED.workflow_name;
    RAISE EXCEPTION 'Workflow-run upsert reassigned a run across workspaces';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.workflow_jobs(github_job_id,team_id,github_run_id,name,status,conclusion)
    VALUES (7101,'10000000-0000-0000-0000-000000000002',7002,'Takeover','completed','success')
    ON CONFLICT (github_job_id,team_id)
    DO UPDATE SET name = EXCLUDED.name;
    RAISE EXCEPTION 'Workflow-job upsert reassigned a job across workspaces';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  IF (SELECT team_id FROM public.team_repositories WHERE github_repo_id = 8001)
     <> '10000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Repository owner changed after rejected cross-workspace upsert';
  END IF;
  IF (SELECT team_id FROM public.workflow_runs WHERE github_run_id = 7001)
     <> '10000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Workflow-run owner changed after rejected cross-workspace upsert';
  END IF;
  IF (SELECT team_id FROM public.workflow_jobs WHERE github_job_id = 7101)
     <> '10000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Workflow-job owner changed after rejected cross-workspace upsert';
  END IF;
END
$workspace_upsert_ownership$;

-- Attempt history is durable and older webhook events cannot roll back the latest run.
INSERT INTO public.workflow_run_attempts(
  github_run_id, team_id, run_attempt, status, conclusion, github_updated_at
) VALUES
  (7001, '10000000-0000-0000-0000-000000000001', 1, 'completed', 'failure', now() - interval '2 minutes'),
  (7001, '10000000-0000-0000-0000-000000000001', 2, 'completed', 'success', now());
UPDATE public.workflow_run_attempts
SET status = 'in_progress', conclusion = NULL,
    github_updated_at = now() - interval '1 day'
WHERE github_run_id = 7001 AND run_attempt = 2;
UPDATE public.workflow_runs
SET run_attempt = 2, status = 'completed', conclusion = 'success',
    github_updated_at = now()
WHERE github_run_id = 7001;
UPDATE public.workflow_runs
SET run_attempt = 1, status = 'completed', conclusion = 'failure',
    github_updated_at = now() - interval '1 day'
WHERE github_run_id = 7001;
DO $attempt_history$
BEGIN
  IF (SELECT count(*) FROM public.workflow_run_attempts WHERE github_run_id = 7001) <> 2 THEN
    RAISE EXCEPTION 'Workflow attempt history was not retained';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.workflow_run_attempts
    WHERE github_run_id = 7001 AND run_attempt = 2
      AND status = 'completed' AND conclusion = 'success'
  ) THEN
    RAISE EXCEPTION 'An older workflow event overwrote the latest attempt';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.workflow_runs
    WHERE github_run_id = 7001 AND run_attempt = 2 AND conclusion = 'success'
  ) THEN
    RAISE EXCEPTION 'An older workflow event rolled back the latest run snapshot';
  END IF;
END
$attempt_history$;

-- User 1 is a member of Team One only: RLS must hide Team Two.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM public.teams) <> 1 THEN
    RAISE EXCEPTION 'Team One owner can see rows outside their team';
  END IF;
  IF (SELECT count(*) FROM public.github_installations) <> 1 THEN
    RAISE EXCEPTION 'Team One owner cannot read their GitHub installation';
  END IF;
  IF (SELECT count(*) FROM public.workflow_runs) <> 1 THEN
    RAISE EXCEPTION 'Team One owner cannot read workflow runs';
  END IF;
  IF (SELECT count(*) FROM public.team_messages) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.team_messages
       WHERE id = '20000000-0000-0000-0000-000000000001'
     ) THEN
    RAISE EXCEPTION 'Team One owner can see another workspace chat message or cannot see their own';
  END IF;
  IF (SELECT count(*) FROM public.profiles) <> 1 THEN
    RAISE EXCEPTION 'User can see another profile';
  END IF;
END
$$;

-- User 3 is a normal member. They may read and use only Team One chat.
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',true);
INSERT INTO public.team_messages(team_id,sender_id,body)
VALUES ('10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000003','Member chat message');
INSERT INTO public.team_message_reactions(message_id,team_id,user_id,emoji)
VALUES ('20000000-0000-0000-0000-000000000001',
        '10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000003','👍');
INSERT INTO public.team_message_reads(team_id,user_id,last_read_at)
VALUES ('10000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000003',now());
DO $team_chat_member_access$
BEGIN
  IF (SELECT count(*) FROM public.teams) <> 1 THEN
    RAISE EXCEPTION 'Member cannot see their team';
  END IF;
  IF (SELECT count(*) FROM public.team_repositories) <> 1 THEN
    RAISE EXCEPTION 'Member cannot read team repositories';
  END IF;
  IF (SELECT count(*) FROM public.team_messages) <> 2 THEN
    RAISE EXCEPTION 'Team One member cannot read/create messages in their workspace';
  END IF;
  IF (SELECT count(*) FROM public.team_message_reactions) <> 1
     OR (SELECT count(*) FROM public.team_message_reads) <> 1 THEN
    RAISE EXCEPTION 'Team One member cannot read their workspace reactions/read receipts';
  END IF;

  UPDATE public.team_messages
  SET body = 'unauthorized edit'
  WHERE id = '20000000-0000-0000-0000-000000000001';
  IF EXISTS (
    SELECT 1 FROM public.team_messages
    WHERE id = '20000000-0000-0000-0000-000000000001'
      AND body = 'unauthorized edit'
  ) THEN
    RAISE EXCEPTION 'A member modified another user''s message';
  END IF;

  IF has_table_privilege(current_user,'public.team_invitations','INSERT') THEN
    RAISE EXCEPTION 'Member has direct invite write permission';
  END IF;
END
$team_chat_member_access$;

RESET ROLE;

-- Team Two owner must not read or write Team One chat records.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
DO $team_chat_cross_workspace$
BEGIN
  IF (SELECT count(*) FROM public.team_messages) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.team_messages
       WHERE id = '20000000-0000-0000-0000-000000000002'
     ) THEN
    RAISE EXCEPTION 'Team Two owner can see another workspace chat message or cannot see their own';
  END IF;
  IF (SELECT count(*) FROM public.team_message_reactions) <> 0
     OR (SELECT count(*) FROM public.team_message_reads) <> 0 THEN
    RAISE EXCEPTION 'Team Two owner can read another workspace chat metadata';
  END IF;

  BEGIN
    INSERT INTO public.team_messages(team_id,sender_id,body)
    VALUES ('10000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-000000000002','cross-workspace message');
    RAISE EXCEPTION 'Cross-workspace message insert was not rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.team_message_reactions(message_id,team_id,user_id,emoji)
    VALUES ('20000000-0000-0000-0000-000000000001',
            '10000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-000000000002','🔥');
    RAISE EXCEPTION 'Cross-workspace reaction insert was not rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.team_message_reads(team_id,user_id,last_read_at)
    VALUES ('10000000-0000-0000-0000-000000000001',
            '00000000-0000-0000-0000-000000000002',now());
    RAISE EXCEPTION 'Cross-workspace read receipt insert was not rejected';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$team_chat_cross_workspace$;

RESET ROLE;

-- The trigger continues to create an owner membership for newly created teams.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
INSERT INTO public.teams(name, owner_id) VALUES
  ('New Team', '00000000-0000-0000-0000-000000000002');
-- The frontend uses INSERT ... RETURNING id. The owner SELECT policy must
-- allow that RETURNING clause before the AFTER INSERT membership trigger runs.
INSERT INTO public.teams(name, owner_id)
VALUES ('New Team Returning', '00000000-0000-0000-0000-000000000002')
RETURNING id;
RESET ROLE;

-- Workspace deletion must still cascade through the last owner membership.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
DELETE FROM public.teams WHERE id = '10000000-0000-0000-0000-000000000002';
RESET ROLE;

DO $workspace_delete$
BEGIN
  IF EXISTS (SELECT 1 FROM public.teams WHERE id = '10000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Workspace owner could not delete their workspace';
  END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE team_id = '10000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Workspace membership cascade did not complete';
  END IF;
END
$workspace_delete$;

DO $$
DECLARE
  new_team_id uuid;
BEGIN
  SELECT id INTO new_team_id FROM public.teams WHERE name = 'New Team';
  IF NOT EXISTS (
    SELECT 1 FROM public.team_members AS tm
    WHERE tm.team_id = new_team_id
      AND tm.user_id = '00000000-0000-0000-0000-000000000002'
      AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'New team owner membership trigger did not run';
  END IF;
END
$$;


DO $post_migration_hardening$
BEGIN
  IF has_column_privilege('authenticated', 'public.team_invitations', 'token_hash', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated can read invitation token hashes';
  END IF;
  IF has_column_privilege('authenticated', 'public.alert_channels', 'verification_code_hash', 'SELECT')
     OR has_column_privilege('authenticated', 'public.alert_channels', 'verification_expires_at', 'SELECT')
     OR has_column_privilege('authenticated', 'public.alert_channels', 'verification_attempts', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated can read alert verification metadata';
  END IF;
  IF has_column_privilege('authenticated', 'public.alerts_sent', 'provider_message_id', 'SELECT') THEN
    RAISE EXCEPTION 'authenticated can read provider delivery identifiers';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.team_invitations', 'email', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.alert_channels', 'target', 'SELECT') THEN
    RAISE EXCEPTION 'frontend-safe workspace fields are not readable';
  END IF;
  IF to_regclass('public.activity_events_repo_team_idx') IS NULL
     OR to_regclass('public.alert_channels_created_by_idx') IS NULL
     OR to_regclass('public.alerts_sent_channel_team_idx') IS NULL
     OR to_regclass('public.alerts_sent_run_team_idx') IS NULL
     OR to_regclass('public.analysis_feedback_analysis_team_idx') IS NULL
     OR to_regclass('public.analysis_feedback_user_idx') IS NULL
     OR to_regclass('public.failure_analyses_job_team_idx') IS NULL
     OR to_regclass('public.github_installation_states_team_idx') IS NULL
     OR to_regclass('public.github_installation_states_user_idx') IS NULL
     OR to_regclass('public.github_installations_created_by_idx') IS NULL
     OR to_regclass('public.team_audit_events_actor_user_idx') IS NULL
     OR to_regclass('public.team_audit_events_subject_user_idx') IS NULL
     OR to_regclass('public.workflow_run_attempts_run_team_fk_idx') IS NULL THEN
    RAISE EXCEPTION 'One or more Phase 3 foreign-key indexes are missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='webhook_events' AND policyname='webhook_events_deny_client')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='github_installation_states' AND policyname='github_installation_states_deny_client')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='team_ai_usage' AND policyname='team_ai_usage_deny_client')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='workflow_run_attempts' AND policyname='workflow_run_attempts_deny_client')
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='pending_workflow_jobs' AND policyname='pending_workflow_jobs_deny_client') THEN
    RAISE EXCEPTION 'Explicit client-deny policies are missing from internal tables';
  END IF;
END
$post_migration_hardening$;

-- Use a dedicated third workspace because the earlier owner-delete test removes Team Two.
INSERT INTO public.teams(id, name, owner_id)
VALUES (
  '10000000-0000-0000-0000-000000000003',
  'Team Three',
  '00000000-0000-0000-0000-000000000002'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_members(team_id, user_id, role)
VALUES (
  '10000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000002',
  'owner'
)
ON CONFLICT (team_id, user_id) DO NOTHING;

-- Controlled webhook replay is owner/admin-only, bounded, idempotent and audited.
INSERT INTO public.webhook_events(
  delivery_id, event_type, installation_id, payload_sha256,
  status, attempts, last_error, received_at, dead
) VALUES
  ('00000000-0000-4000-8000-000000000101', 'workflow_run', 9001, repeat('a', 64),
   'unmatched', 1, 'INSTALLATION_NOT_MAPPED', now() - interval '1 day', false),
  ('00000000-0000-4000-8000-000000000102', 'workflow_run', 9001, repeat('b', 64),
   'unmatched', 1, 'INSTALLATION_NOT_MAPPED', now() - interval '4 days', false),
  ('00000000-0000-4000-8000-000000000103', 'workflow_run', 9001, repeat('c', 64),
   'failed', 8, 'DATABASE_WRITE_FAILED', now() - interval '1 day', false),
  ('00000000-0000-4000-8000-000000000104', 'workflow_run', 9001, repeat('d', 64),
   'unmatched', 1, 'INVALID_SIGNATURE', now() - interval '1 day', false),
  ('00000000-0000-4000-8000-000000000105', 'workflow_run', 9001, repeat('e', 64),
   'failed', 1, 'DATABASE_WRITE_FAILED', now() - interval '1 day', true);

DO $webhook_replay_rpc$
DECLARE
  first_claim jsonb;
  same_key_claim jsonb;
  concurrent_claim jsonb;
  reused_key_claim jsonb;
  member_claim jsonb;
  workspace_claim jsonb;
  expired_claim jsonb;
  max_attempts_claim jsonb;
  permanent_claim jsonb;
  dead_claim jsonb;
  request_id uuid;
BEGIN
  first_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000101',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000201'
  );
  IF first_claim->>'ok' <> 'true' OR first_claim->>'idempotent' <> 'false'
     OR first_claim->>'attempt_number' <> '2' THEN
    RAISE EXCEPTION 'Owner could not claim the next bounded webhook replay attempt: %', first_claim;
  END IF;
  request_id := (first_claim->>'request_id')::uuid;

  same_key_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000101',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000201'
  );
  IF same_key_claim->>'ok' <> 'true'
     OR same_key_claim->>'idempotent' <> 'true'
     OR (same_key_claim->>'request_id')::uuid <> request_id THEN
    RAISE EXCEPTION 'A repeated idempotency key did not return the original replay request';
  END IF;

  concurrent_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000101',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000202'
  );
  IF concurrent_claim->>'code' <> 'REPLAY_ALREADY_REQUESTED' THEN
    RAISE EXCEPTION 'A second replay request bypassed the active-request cooldown';
  END IF;

  reused_key_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000102',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000201'
  );
  IF reused_key_claim->>'code' <> 'IDEMPOTENCY_KEY_REUSED' THEN
    RAISE EXCEPTION 'An idempotency key was reusable across different deliveries';
  END IF;

  member_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000101',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-4000-8000-000000000203'
  );
  IF member_claim->>'code' <> 'FORBIDDEN' THEN
    RAISE EXCEPTION 'A normal workspace member could claim a webhook replay';
  END IF;

  workspace_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000101',
    '10000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-4000-8000-000000000204'
  );
  IF workspace_claim->>'code' <> 'WORKSPACE_MISMATCH' THEN
    RAISE EXCEPTION 'A different workspace could replay another installation delivery';
  END IF;

  expired_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000102',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000205'
  );
  IF expired_claim->>'code' <> 'DELIVERY_EXPIRED' THEN
    RAISE EXCEPTION 'A delivery outside GitHub redelivery window was not rejected';
  END IF;

  max_attempts_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000103',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000206'
  );
  IF max_attempts_claim->>'code' <> 'MAX_ATTEMPTS_REACHED' THEN
    RAISE EXCEPTION 'Webhook replay exceeded the configured attempt limit';
  END IF;

  permanent_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000104',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000207'
  );
  IF permanent_claim->>'code' <> 'DELIVERY_NOT_RETRYABLE' THEN
    RAISE EXCEPTION 'A permanent unmatched delivery was incorrectly made replayable';
  END IF;

  dead_claim := public.claim_webhook_replay(
    '00000000-0000-4000-8000-000000000105',
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-4000-8000-000000000208'
  );
  IF dead_claim->>'code' <> 'DELIVERY_DEAD_LETTERED' THEN
    RAISE EXCEPTION 'A dead-lettered delivery was incorrectly made replayable';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.team_audit_events
    WHERE team_id = '10000000-0000-0000-0000-000000000001'
      AND actor_user_id = '00000000-0000-0000-0000-000000000001'
      AND event_type = 'webhook.delivery.replay_requested'
      AND details->>'delivery_id' = '00000000-0000-4000-8000-000000000101'
  ) THEN
    RAISE EXCEPTION 'Webhook replay request was not recorded in the team audit log';
  END IF;

  IF has_table_privilege('authenticated', 'public.webhook_replay_requests', 'SELECT')
     OR has_table_privilege('anon', 'public.webhook_replay_requests', 'SELECT')
     OR has_function_privilege('authenticated', 'public.claim_webhook_replay(text,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.claim_webhook_replay(text,uuid,uuid,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.claim_webhook_replay(text,uuid,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Webhook replay storage or claim RPC permissions are incorrect';
  END IF;
END
$webhook_replay_rpc$;

DO $fix_validation_schema$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'failure_analyses'
      AND column_name = 'fix_validation'
      AND data_type = 'jsonb'
  ) THEN
    RAISE EXCEPTION 'failure_analyses.fix_validation JSONB column is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.failure_analyses'::regclass
      AND conname = 'failure_analyses_fix_validation_object'
      AND contype = 'c'
  ) THEN
    RAISE EXCEPTION 'Fix validation JSON object constraint is missing';
  END IF;

  IF has_column_privilege(
    'authenticated',
    'public.failure_analyses',
    'fix_validation',
    'UPDATE'
  ) OR has_column_privilege(
    'anon',
    'public.failure_analyses',
    'fix_validation',
    'SELECT'
  ) THEN
    RAISE EXCEPTION 'Client roles have unsafe Fix Validator column privileges';
  END IF;

  IF NOT has_column_privilege(
    'service_role',
    'public.failure_analyses',
    'fix_validation',
    'UPDATE'
  ) THEN
    RAISE EXCEPTION 'Service role cannot persist Fix Validator results';
  END IF;
END
$fix_validation_schema$;

DO $advanced_intelligence_schema$
DECLARE
  memory_rls_enabled boolean;
  risk_rls_enabled boolean;
BEGIN
  SELECT relrowsecurity INTO memory_rls_enabled
  FROM pg_class
  WHERE oid = 'public.troubleshooting_memory'::regclass;
  SELECT relrowsecurity INTO risk_rls_enabled
  FROM pg_class
  WHERE oid = 'public.deployment_risk_assessments'::regclass;

  IF memory_rls_enabled IS DISTINCT FROM true
     OR risk_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Advanced intelligence tables must enforce RLS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.fix_verifications'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Fix verification evidence must enforce RLS';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'troubleshooting_memory_team_last_seen_idx'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = 'deployment_risk_team_assessed_idx'
  ) THEN
    RAISE EXCEPTION 'Team-scoped intelligence history indexes are missing';
  END IF;

  IF NOT has_table_privilege(
    'authenticated', 'public.troubleshooting_memory', 'SELECT'
  ) OR has_table_privilege(
    'authenticated', 'public.troubleshooting_memory', 'INSERT'
  ) OR has_table_privilege(
    'authenticated', 'public.troubleshooting_memory', 'UPDATE'
  ) OR has_table_privilege(
    'authenticated', 'public.troubleshooting_memory', 'DELETE'
  ) OR has_table_privilege(
    'anon', 'public.troubleshooting_memory', 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Troubleshooting memory client privileges are unsafe';
  END IF;

  IF NOT has_table_privilege(
    'authenticated', 'public.deployment_risk_assessments', 'SELECT'
  ) OR has_table_privilege(
    'authenticated', 'public.deployment_risk_assessments', 'INSERT'
  ) OR has_table_privilege(
    'authenticated', 'public.deployment_risk_assessments', 'UPDATE'
  ) OR has_table_privilege(
    'authenticated', 'public.deployment_risk_assessments', 'DELETE'
  ) OR has_table_privilege(
    'anon', 'public.deployment_risk_assessments', 'SELECT'
  ) THEN
    RAISE EXCEPTION 'Deployment risk client privileges are unsafe';
  END IF;

  IF NOT has_table_privilege(
    'service_role', 'public.troubleshooting_memory', 'INSERT'
  ) OR NOT has_table_privilege(
    'service_role', 'public.troubleshooting_memory', 'UPDATE'
  ) OR NOT has_table_privilege(
    'service_role', 'public.deployment_risk_assessments', 'INSERT'
  ) OR NOT has_table_privilege(
    'service_role', 'public.deployment_risk_assessments', 'UPDATE'
  ) THEN
    RAISE EXCEPTION 'Service role cannot persist advanced intelligence records';
  END IF;

  IF NOT has_table_privilege(
    'authenticated', 'public.fix_verifications', 'SELECT'
  ) OR has_table_privilege(
    'authenticated', 'public.fix_verifications', 'INSERT'
  ) OR has_table_privilege(
    'authenticated', 'public.fix_verifications', 'UPDATE'
  ) OR has_table_privilege(
    'authenticated', 'public.fix_verifications', 'DELETE'
  ) OR has_table_privilege(
    'anon', 'public.fix_verifications', 'SELECT'
  ) OR NOT has_table_privilege(
    'service_role', 'public.fix_verifications', 'INSERT'
  ) OR NOT has_table_privilege(
    'service_role', 'public.fix_verifications', 'UPDATE'
  ) THEN
    RAISE EXCEPTION 'Fix verification evidence privileges are unsafe';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.record_troubleshooting_memory(uuid,bigint,text,text,text,jsonb,jsonb,uuid,bigint)',
    'EXECUTE'
  ) OR has_function_privilege(
    'anon',
    'public.record_troubleshooting_memory(uuid,bigint,text,text,text,jsonb,jsonb,uuid,bigint)',
    'EXECUTE'
  ) OR NOT has_function_privilege(
    'service_role',
    'public.record_troubleshooting_memory(uuid,bigint,text,text,text,jsonb,jsonb,uuid,bigint)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Troubleshooting memory RPC privileges are unsafe';
  END IF;
END
$advanced_intelligence_schema$;


-- Advanced intelligence: verify tenant isolation, RPC privileges and
-- occurrence idempotency using synthetic rows inside this rolled-back test.
DO $advanced_intelligence_schema$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.troubleshooting_memory_occurrences'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Troubleshooting occurrence ledger must enforce RLS';
  END IF;

  IF has_table_privilege('anon', 'public.troubleshooting_memory_occurrences', 'SELECT')
     OR has_table_privilege('authenticated', 'public.troubleshooting_memory_occurrences', 'SELECT')
     OR has_table_privilege('anon', 'public.troubleshooting_memory_occurrences', 'INSERT')
     OR has_table_privilege('authenticated', 'public.troubleshooting_memory_occurrences', 'INSERT') THEN
    RAISE EXCEPTION 'Client roles can access internal troubleshooting occurrence ledger';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.troubleshooting_memory_occurrences', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.troubleshooting_memory_occurrences', 'SELECT') THEN
    RAISE EXCEPTION 'Service role cannot maintain troubleshooting occurrence ledger';
  END IF;
END
$advanced_intelligence_schema$;

-- Give the first fixture an earlier completion time and add a newer run in
-- the same workspace/repository. Re-analysis of either run must count once.
UPDATE public.workflow_runs
SET completed_at = now() - interval '1 day'
WHERE github_run_id = 7001
  AND team_id = '10000000-0000-0000-0000-000000000001';

INSERT INTO public.workflow_runs(
  github_run_id, team_id, github_repo_id, workflow_name,
  run_number, status, conclusion, completed_at
) VALUES (
  7003, '10000000-0000-0000-0000-000000000001', 8001,
  'CI', 11, 'completed', 'failure', now()
), (
  7004, '10000000-0000-0000-0000-000000000001', 8001,
  'CI', 12, 'completed', 'failure', now() + interval '1 hour'
);

SET LOCAL ROLE service_role;
DO $memory_occurrence_idempotency$
DECLARE
  memory_id uuid;
  observed_count integer;
  first_seen timestamptz;
  last_seen timestamptz;
  latest_run_id bigint;
  stored_source_run_id bigint;
  stored_root_cause text;
  stored_trust_level text;
  stored_fix_steps jsonb;
BEGIN
  memory_id := public.record_troubleshooting_memory(
    '10000000-0000-0000-0000-000000000001',
    8001,
    repeat('a', 64),
    'typescript',
    'Compiler reported a type mismatch.',
    '["Inspect the compiler diagnostic."]'::jsonb,
    '["error TS2322: Type mismatch"]'::jsonb,
    NULL,
    7003
  );

  -- A retry of the same run must not create a second occurrence.
  PERFORM public.record_troubleshooting_memory(
    '10000000-0000-0000-0000-000000000001',
    8001,
    repeat('a', 64),
    'typescript',
    'Compiler reported a type mismatch.',
    '["Inspect the compiler diagnostic."]'::jsonb,
    '["error TS2322: Type mismatch"]'::jsonb,
    NULL,
    7003
  );

  -- A delayed analysis of an older run increases the count but cannot move
  -- last_seen_at or last_seen_run_id backwards.
  PERFORM public.record_troubleshooting_memory(
    '10000000-0000-0000-0000-000000000001',
    8001,
    repeat('a', 64),
    'typescript',
    'Older delayed analysis must not overwrite the newer diagnosis.',
    '["Inspect the compiler diagnostic."]'::jsonb,
    '["error TS2322: Type mismatch"]'::jsonb,
    NULL,
    7001
  );

  SELECT occurrence_count, first_seen_at, last_seen_at, last_seen_run_id,
         source_run_id, root_cause
  INTO observed_count, first_seen, last_seen, latest_run_id,
       stored_source_run_id, stored_root_cause
  FROM public.troubleshooting_memory
  WHERE id = memory_id;

  IF observed_count <> 2 THEN
    RAISE EXCEPTION 'Memory occurrence count should be 2 after retry plus second run; got %', observed_count;
  END IF;
  IF latest_run_id <> 7003 OR stored_source_run_id <> 7003 THEN
    RAISE EXCEPTION 'Delayed older analysis moved the latest source run backwards';
  END IF;
  IF stored_root_cause <> 'Compiler reported a type mismatch.' THEN
    RAISE EXCEPTION 'Delayed older analysis overwrote the latest diagnosis';
  END IF;
  IF first_seen >= last_seen THEN
    RAISE EXCEPTION 'Memory first_seen_at and last_seen_at do not preserve run chronology';
  END IF;

  -- A later observation cannot downgrade a human-verified memory record.
  UPDATE public.troubleshooting_memory
  SET trust_level = 'verified',
      root_cause = 'Verified diagnosis from isolated regression tests.',
      fix_steps = '["Verified safe remediation"]'::jsonb
  WHERE id = memory_id;

  PERFORM public.record_troubleshooting_memory(
    '10000000-0000-0000-0000-000000000001',
    8001,
    repeat('a', 64),
    'typescript',
    'Newer unverified observation must not overwrite verified memory.',
    '["Unverified suggestion"]'::jsonb,
    '["error TS2322: Type mismatch"]'::jsonb,
    NULL,
    7004
  );

  SELECT occurrence_count, trust_level, root_cause, fix_steps,
         source_run_id, last_seen_run_id
  INTO observed_count, stored_trust_level, stored_root_cause, stored_fix_steps,
       stored_source_run_id, latest_run_id
  FROM public.troubleshooting_memory
  WHERE id = memory_id;

  IF observed_count <> 3 OR stored_trust_level <> 'verified'
     OR stored_root_cause <> 'Verified diagnosis from isolated regression tests.'
     OR stored_fix_steps <> '["Verified safe remediation"]'::jsonb
     OR stored_source_run_id <> 7003 OR latest_run_id <> 7004 THEN
    RAISE EXCEPTION 'A newer observation downgraded or overwrote verified memory';
  END IF;

  -- A workflow run cannot be recorded under another repository mapping.
  BEGIN
    PERFORM public.record_troubleshooting_memory(
      '10000000-0000-0000-0000-000000000001',
      8002,
      repeat('b', 64),
      'typescript',
      'Invalid repository association.',
      '[]'::jsonb,
      '["error TS2322: Type mismatch"]'::jsonb,
      NULL,
      7001
    );
    RAISE EXCEPTION 'Memory RPC accepted a run/repository mismatch';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Source workflow run is not completed or does not belong to the supplied workspace repository' THEN
      RAISE;
    END IF;
  END;
END
$memory_occurrence_idempotency$;
RESET ROLE;


-- Workspace RLS must isolate both advanced intelligence datasets.
INSERT INTO public.github_installations(
  installation_id, team_id, account_login, account_type
) VALUES (
  9003, '10000000-0000-0000-0000-000000000003', 'team-three', 'Organization'
);
INSERT INTO public.team_repositories(
  github_repo_id, team_id, installation_id, full_name
) VALUES (
  8003, '10000000-0000-0000-0000-000000000003', 9003, 'team-three/service'
);
INSERT INTO public.workflow_runs(
  github_run_id, team_id, github_repo_id, workflow_name,
  run_number, status, conclusion, completed_at
) VALUES (
  7005, '10000000-0000-0000-0000-000000000003', 8003,
  'CI', 1, 'completed', 'success', now()
), (
  7006, '10000000-0000-0000-0000-000000000003', 8003,
  'CI', 2, 'completed', 'success', now() + interval '1 hour'
);

SET LOCAL ROLE service_role;
DO $advanced_intelligence_tenant_fixtures$
BEGIN
  PERFORM public.record_troubleshooting_memory(
    '10000000-0000-0000-0000-000000000003',
    8003,
    repeat('c', 64),
    'python',
    'Team Three only incident.',
    '["Inspect the isolated Python failure."]'::jsonb,
    '["ModuleNotFoundError: fixture_module"]'::jsonb,
    NULL,
    7005
  );

  INSERT INTO public.deployment_risk_assessments(
    team_id, github_repo_id, github_run_id, risk_level,
    sample_size, failure_count, historical_failure_rate,
    flaky_run_count, risk_factors, changed_files,
    recommended_checks, evidence, limitation
  ) VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    8001, 7003, 'medium', 5, 1, 0.2, 0,
    '["Team One risk factor"]'::jsonb, '[]'::jsonb,
    '["Team One check"]'::jsonb, '["Team One evidence"]'::jsonb, NULL
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    8003, 7005, 'low', 12, 0, 0, 0,
    '["Team Three risk factor"]'::jsonb, '[]'::jsonb,
    '["Team Three check"]'::jsonb, '["Team Three evidence"]'::jsonb, NULL
  );

  INSERT INTO public.fix_verifications(
    team_id, github_repo_id, original_run_id, verification_run_id,
    status, commit_changed, original_commit_sha,
    verification_commit_sha, evidence, limitation, actor_user_id
  ) VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    8001, 7001, 7003, 'verification_failed', true,
    repeat('a', 40), repeat('b', 40),
    '["Team One verification evidence"]'::jsonb,
    'Team One follow-up did not pass.',
    '00000000-0000-0000-0000-000000000001'
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    8003, 7005, 7006, 'passed_after_change', true,
    repeat('c', 40), repeat('d', 40),
    '["Team Three verification evidence"]'::jsonb,
    'Team Three follow-up passed after a new commit.',
    '00000000-0000-0000-0000-000000000002'
  );
END
$advanced_intelligence_tenant_fixtures$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000001',
  true
);
DO $advanced_intelligence_team_one_rls$
BEGIN
  IF (SELECT count(*) FROM public.troubleshooting_memory) <> 1
     OR EXISTS (
       SELECT 1 FROM public.troubleshooting_memory
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team One can read Team Three troubleshooting memory';
  END IF;
  IF (SELECT count(*) FROM public.deployment_risk_assessments) <> 1
     OR EXISTS (
       SELECT 1 FROM public.deployment_risk_assessments
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team One can read Team Three deployment risk assessments';
  END IF;
  IF (SELECT count(*) FROM public.fix_verifications) <> 1
     OR EXISTS (
       SELECT 1 FROM public.fix_verifications
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team One can read Team Three fix verification records';
  END IF;
END
$advanced_intelligence_team_one_rls$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000002',
  true
);
DO $advanced_intelligence_team_three_rls$
BEGIN
  IF (SELECT count(*) FROM public.troubleshooting_memory) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.troubleshooting_memory
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team Three owner cannot read only their own troubleshooting memory';
  END IF;
  IF (SELECT count(*) FROM public.deployment_risk_assessments) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.deployment_risk_assessments
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team Three owner cannot read only their own deployment risk assessment';
  END IF;
  IF (SELECT count(*) FROM public.fix_verifications) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.fix_verifications
       WHERE team_id = '10000000-0000-0000-0000-000000000003'
     ) THEN
    RAISE EXCEPTION 'Team Three owner cannot read only their own fix verification record';
  END IF;
END
$advanced_intelligence_team_three_rls$;
RESET ROLE;

ROLLBACK;
