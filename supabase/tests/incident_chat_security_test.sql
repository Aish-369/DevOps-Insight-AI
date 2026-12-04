BEGIN;

DO $incident_chat_security$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'incident_messages'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on public.incident_messages';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.incident_messages', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.incident_messages', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated users must be able to read and send incident messages';
  END IF;

  IF has_table_privilege('anon', 'public.incident_messages', 'SELECT')
     OR has_table_privilege('anon', 'public.incident_messages', 'INSERT')
     OR has_table_privilege('authenticated', 'public.incident_messages', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.incident_messages', 'DELETE') THEN
    RAISE EXCEPTION 'incident chat grants are broader than read and send';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'incident_messages'
      AND policyname = 'incident_messages_select_workspace_member'
      AND cmd = 'SELECT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'incident_messages'
      AND policyname = 'incident_messages_insert_workspace_member'
      AND cmd = 'INSERT'
  ) THEN
    RAISE EXCEPTION 'workspace-scoped incident message policies are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'incident_messages'
  ) THEN
    RAISE EXCEPTION 'incident_messages is not enabled for Supabase Realtime';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.incident_messages'::regclass
      AND conname = 'incident_messages_workflow_run_fkey'
  ) THEN
    RAISE EXCEPTION 'incident messages are not bound to an existing workspace workflow run';
  END IF;
END
$incident_chat_security$;

ROLLBACK;
