BEGIN;

DO $team_chat_security$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'team_messages',
    'team_message_reactions',
    'team_message_reads'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = table_name
        AND c.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on public.%', table_name;
    END IF;

    IF has_table_privilege('anon', 'public.' || table_name, 'SELECT')
       OR has_table_privilege('anon', 'public.' || table_name, 'INSERT')
       OR has_table_privilege('anon', 'public.' || table_name, 'UPDATE')
       OR has_table_privilege('anon', 'public.' || table_name, 'DELETE') THEN
      RAISE EXCEPTION 'anon has unexpected privileges on public.%', table_name;
    END IF;
  END LOOP;

  IF NOT has_table_privilege('authenticated', 'public.team_messages', 'SELECT')
     OR has_table_privilege('authenticated', 'public.team_messages', 'INSERT')
     OR has_table_privilege('authenticated', 'public.team_messages', 'UPDATE')
     OR NOT has_table_privilege('authenticated', 'public.team_messages', 'DELETE')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'team_id', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'sender_id', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'body', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'reply_to_message_id', 'INSERT')
     OR has_column_privilege('authenticated', 'public.team_messages', 'id', 'INSERT')
     OR has_column_privilege('authenticated', 'public.team_messages', 'created_at', 'INSERT')
     OR has_column_privilege('authenticated', 'public.team_messages', 'pinned_at', 'INSERT')
     OR has_column_privilege('authenticated', 'public.team_messages', 'pinned_by', 'INSERT')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'body', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'edited_at', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'deleted_at', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'pinned_at', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.team_messages', 'pinned_by', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.team_messages', 'id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.team_messages', 'team_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.team_messages', 'sender_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.team_messages', 'created_at', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.team_messages', 'reply_to_message_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated Team Chat column grants do not match the least-privilege CRUD contract';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.team_message_reactions', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.team_message_reactions', 'INSERT')
     OR NOT has_table_privilege('authenticated', 'public.team_message_reactions', 'DELETE')
     OR has_table_privilege('authenticated', 'public.team_message_reactions', 'UPDATE') THEN
    RAISE EXCEPTION 'team message reaction grants do not follow the intended read/add/remove contract';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.team_message_reads', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.team_message_reads', 'INSERT')
     OR NOT has_table_privilege('authenticated', 'public.team_message_reads', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.team_message_reads', 'DELETE') THEN
    RAISE EXCEPTION 'team message read-state grants do not follow the intended select/upsert contract';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_messages'
      AND policyname = 'team_messages_select_workspace_member' AND cmd = 'SELECT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_messages'
      AND policyname = 'team_messages_insert_workspace_member' AND cmd = 'INSERT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_messages'
      AND policyname = 'team_messages_update_own' AND cmd = 'UPDATE'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_messages'
      AND policyname = 'team_messages_delete_own' AND cmd = 'DELETE'
  ) THEN
    RAISE EXCEPTION 'team_messages workspace/ownership policies are incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_message_reactions'
      AND policyname = 'team_message_reactions_insert_self' AND cmd = 'INSERT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_message_reactions'
      AND policyname = 'team_message_reactions_delete_self' AND cmd = 'DELETE'
  ) THEN
    RAISE EXCEPTION 'reaction self-service policies are incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_message_reads'
      AND policyname = 'team_message_reads_insert_self' AND cmd = 'INSERT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'team_message_reads'
      AND policyname = 'team_message_reads_update_self' AND cmd = 'UPDATE'
  ) THEN
    RAISE EXCEPTION 'read-state self-service policies are incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'team_messages'
  ) THEN
    RAISE EXCEPTION 'team_messages is not enabled for Supabase Realtime';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_messages'::regclass
      AND conname = 'team_messages_body_length_check'
  ) THEN
    RAISE EXCEPTION 'team message body length constraint is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.team_message_reactions'::regclass
      AND conname = 'team_message_reactions_unique'
  ) THEN
    RAISE EXCEPTION 'duplicate reaction prevention constraint is missing';
  END IF;
END
$team_chat_security$;

ROLLBACK;
