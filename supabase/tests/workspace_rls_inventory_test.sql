BEGIN;

DO $workspace_rls_inventory$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'activity_events',
    'alert_channels',
    'alert_rules',
    'alerts_sent',
    'analysis_feedback',
    'failure_analyses',
    'github_installation_states',
    'github_installations',
    'incident_messages',
    'pending_workflow_jobs',
    'profiles',
    'team_ai_usage',
    'team_audit_events',
    'team_invitations',
    'team_members',
    'team_message_reactions',
    'team_message_reads',
    'team_messages',
    'team_projects',
    'team_repositories',
    'teams',
    'webhook_events',
    'workflow_jobs',
    'workflow_run_attempts',
    'workflow_runs'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=v_table
        AND c.relkind='r' AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on public.%', v_table;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname='public' AND tablename=v_table
    ) THEN
      RAISE EXCEPTION 'No explicit policy/default-deny documentation exists for public.%', v_table;
    END IF;

    IF has_table_privilege('anon', format('public.%I',v_table), 'SELECT')
       OR has_table_privilege('anon', format('public.%I',v_table), 'INSERT')
       OR has_table_privilege('anon', format('public.%I',v_table), 'UPDATE')
       OR has_table_privilege('anon', format('public.%I',v_table), 'DELETE') THEN
      RAISE EXCEPTION 'anon has direct table privileges on public.%', v_table;
    END IF;
  END LOOP;

  IF has_table_privilege('authenticated','public.team_members','INSERT')
     OR has_table_privilege('authenticated','public.team_members','UPDATE')
     OR has_table_privilege('authenticated','public.team_members','DELETE')
     OR has_table_privilege('authenticated','public.team_invitations','SELECT')
     OR has_table_privilege('authenticated','public.team_invitations','INSERT')
     OR has_table_privilege('authenticated','public.team_invitations','UPDATE')
     OR has_table_privilege('authenticated','public.team_invitations','DELETE')
     OR has_table_privilege('authenticated','public.team_audit_events','INSERT')
     OR has_table_privilege('authenticated','public.team_audit_events','UPDATE')
     OR has_table_privilege('authenticated','public.team_audit_events','DELETE') THEN
    RAISE EXCEPTION 'Authenticated direct table grants bypass the invitation/member/audit RPC boundary';
  END IF;

  -- Check explicit ACL entries rather than has_column_privilege(): the latter
  -- also reports privileges inherited from table-level grants and obscures
  -- which column grant caused a least-privilege regression.
  IF has_table_privilege('authenticated','public.alert_rules','INSERT')
     OR has_table_privilege('authenticated','public.alert_rules','UPDATE')
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='team_id'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='branches'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='notify_recovered'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='skip_flaky'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='daily_ai_cap'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='INSERT'
         AND column_name='updated_at'
     )
     OR EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='team_id'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='branches'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='notify_recovered'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='skip_flaky'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='daily_ai_cap'
     )
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.column_privileges
       WHERE table_schema='public' AND table_name='alert_rules'
         AND grantee='authenticated' AND privilege_type='UPDATE'
         AND column_name='updated_at'
     ) THEN
    RAISE EXCEPTION 'alert_rules write grants must remain column-scoped';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'github_installation_states',
    'pending_workflow_jobs',
    'team_ai_usage',
    'webhook_events',
    'workflow_run_attempts'
  ] LOOP
    IF has_table_privilege('authenticated',format('public.%I',v_table),'SELECT')
       OR has_table_privilege('authenticated',format('public.%I',v_table),'INSERT')
       OR has_table_privilege('authenticated',format('public.%I',v_table),'UPDATE')
       OR has_table_privilege('authenticated',format('public.%I',v_table),'DELETE') THEN
      RAISE EXCEPTION 'Internal table public.% is directly accessible to authenticated',v_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='teams'
      AND policyname='teams_select_member_or_owner' AND cmd='SELECT'
      AND qual ILIKE '%owner_id%' AND qual ILIKE '%auth.uid%'
  ) THEN
    RAISE EXCEPTION 'teams_select_member_or_owner policy was removed or weakened';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='incident_messages'
      AND policyname='incident_messages_insert_workspace_member'
      AND with_check ILIKE '%sender_id%' AND with_check ILIKE '%auth.uid%'
      AND with_check ILIKE '%completed%' AND with_check ILIKE '%failure%'
  ) THEN
    RAISE EXCEPTION 'Incident Chat insert is missing sender/run workspace constraints';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='team_messages'
      AND policyname='team_messages_insert_workspace_member'
      AND with_check ILIKE '%sender_id%' AND with_check ILIKE '%auth.uid%'
  ) THEN
    RAISE EXCEPTION 'Team Chat insert is missing authenticated sender check';
  END IF;
END
$workspace_rls_inventory$;

ROLLBACK;
