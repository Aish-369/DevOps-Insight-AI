BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('31000000-0000-0000-0000-000000000001', 'realtime-one@example.test', '{}'),
  ('31000000-0000-0000-0000-000000000002', 'realtime-two@example.test', '{}'),
  ('31000000-0000-0000-0000-000000000003', 'realtime-outsider@example.test', '{}');

INSERT INTO public.teams (id, name, owner_id) VALUES
  ('32000000-0000-0000-0000-000000000001', 'Realtime Team One', '31000000-0000-0000-0000-000000000001'),
  ('32000000-0000-0000-0000-000000000002', 'Realtime Team Two', '31000000-0000-0000-0000-000000000002');

-- Seed messages as the migration/test owner, then assert each authenticated
-- user can see only the topic(s) for their own workspace.
INSERT INTO realtime.messages (topic, extension, payload) VALUES
  ('team-chat-32000000-0000-0000-0000-000000000001', 'broadcast', '{"event":"seed"}'),
  ('team-chat-32000000-0000-0000-0000-000000000002', 'broadcast', '{"event":"seed"}'),
  ('incident-chat-32000000-0000-0000-0000-000000000001-101', 'broadcast', '{"event":"seed"}'),
  ('incident-chat-32000000-0000-0000-0000-000000000002-202', 'broadcast', '{"event":"seed"}'),
  ('team-chat-32000000-0000-0000-0000-000000000001', 'presence', '{"event":"seed"}');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000001', true);
SELECT set_config('realtime.topic', 'team-chat-32000000-0000-0000-0000-000000000001', true);

DO $team_one_select$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 2 THEN
    RAISE EXCEPTION 'Team One should see only its broadcast and presence messages';
  END IF;
END
$team_one_select$;

-- Team One can publish to its own workspace topic.
INSERT INTO realtime.messages (topic, extension, payload)
VALUES ('team-chat-32000000-0000-0000-0000-000000000001', 'broadcast', '{"event":"allowed"}');

-- The same identity cannot join/read or publish to Team Two's topic.
SELECT set_config('realtime.topic', 'team-chat-32000000-0000-0000-0000-000000000002', true);
DO $team_one_denied$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 0 THEN
    RAISE EXCEPTION 'Team One can read Team Two Realtime messages';
  END IF;
  BEGIN
    INSERT INTO realtime.messages (topic, extension, payload)
    VALUES ('team-chat-32000000-0000-0000-0000-000000000002', 'broadcast', '{"event":"denied"}');
    RAISE EXCEPTION 'Cross-workspace Realtime publish was not denied';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$team_one_denied$;

-- Incident chat topics are also scoped to the same team membership.
SELECT set_config('realtime.topic', 'incident-chat-32000000-0000-0000-0000-000000000001-101', true);
DO $incident_allowed$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 1 THEN
    RAISE EXCEPTION 'Team One cannot read its incident channel';
  END IF;
END
$incident_allowed$;

SELECT set_config('realtime.topic', 'incident-chat-32000000-0000-0000-0000-000000000002-202', true);
DO $incident_denied$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 0 THEN
    RAISE EXCEPTION 'Team One can read Team Two incident channel';
  END IF;
END
$incident_denied$;

-- An authenticated identity without a workspace membership cannot access any
-- channel, even when it knows the exact topic.
SELECT set_config('request.jwt.claim.sub', '31000000-0000-0000-0000-000000000003', true);
SELECT set_config('realtime.topic', 'team-chat-32000000-0000-0000-0000-000000000001', true);
DO $outsider_denied$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 0 THEN
    RAISE EXCEPTION 'Non-member can read workspace Realtime messages';
  END IF;
  BEGIN
    INSERT INTO realtime.messages (topic, extension, payload)
    VALUES ('team-chat-32000000-0000-0000-0000-000000000001', 'broadcast', '{"event":"denied"}');
    RAISE EXCEPTION 'Non-member Realtime publish was not denied';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$outsider_denied$;

RESET ROLE;

-- The hosted Realtime table also grants anon SELECT/INSERT. With no anon
-- policy, RLS must still deny a client that knows the exact workspace topic.
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('realtime.topic', 'team-chat-32000000-0000-0000-0000-000000000001', true);
DO $anon_denied$
BEGIN
  IF (SELECT count(*) FROM realtime.messages) <> 0 THEN
    RAISE EXCEPTION 'Anon role can read private workspace Realtime messages';
  END IF;
  BEGIN
    INSERT INTO realtime.messages (topic, extension, payload)
    VALUES ('team-chat-32000000-0000-0000-0000-000000000001', 'broadcast', '{"event":"denied"}');
    RAISE EXCEPTION 'Anon role can publish to a private workspace Realtime topic';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$anon_denied$;

RESET ROLE;
ROLLBACK;


-- Direct PostgREST writes are rate-limited in the database, not only in Edge Functions.
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
  '60000000-0000-0000-0000-000000000001',
  'chat-rate-limit@example.test',
  '{}'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teams(id, name, owner_id)
VALUES (
  '60000000-0000-0000-0000-000000000002',
  'Chat Rate Limit Test',
  '60000000-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_members(team_id, user_id, role)
VALUES (
  '60000000-0000-0000-0000-000000000002',
  '60000000-0000-0000-0000-000000000001',
  'owner'
)
ON CONFLICT (team_id, user_id) DO NOTHING;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '60000000-0000-0000-0000-000000000001',
  true
);

DO $chat_write_rate_limit_test$
DECLARE
  v_team_id uuid := '60000000-0000-0000-0000-000000000002';
  v_user_id uuid := '60000000-0000-0000-0000-000000000001';
  v_limited boolean := false;
BEGIN
  FOR i IN 1..30 LOOP
    INSERT INTO public.team_messages(team_id, sender_id, body)
    VALUES (v_team_id, v_user_id, 'rate-limit-test-' || i::text);
  END LOOP;

  BEGIN
    INSERT INTO public.team_messages(team_id, sender_id, body)
    VALUES (v_team_id, v_user_id, 'rate-limit-test-over-limit');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'CHAT_RATE_LIMIT_EXCEEDED' THEN
      RAISE;
    END IF;
    v_limited := true;
  END;

  IF NOT v_limited THEN
    RAISE EXCEPTION 'Expected CHAT_RATE_LIMIT_EXCEEDED after 30 writes';
  END IF;
END;
$chat_write_rate_limit_test$;

RESET ROLE;
ROLLBACK;

DO $chat_write_rate_limit_triggers$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(expected.table_name)
  INTO v_missing
  FROM (
    VALUES
      ('team_messages', 'team_messages_write_rate_limit'),
      ('incident_messages', 'incident_messages_write_rate_limit'),
      ('team_message_reactions', 'team_message_reactions_write_rate_limit'),
      ('team_message_reads', 'team_message_reads_write_rate_limit')
  ) AS expected(table_name, trigger_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_trigger AS trigger_row
    WHERE trigger_row.tgrelid = format('public.%I', expected.table_name)::regclass
      AND trigger_row.tgname = expected.trigger_name
      AND NOT trigger_row.tgisinternal
  );

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing chat write rate-limit triggers: %', v_missing;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc AS procedure_row
    WHERE procedure_row.oid = 'private.enforce_chat_write_rate_limit()'::regprocedure
      AND procedure_row.prosecdef
      AND EXISTS (
        SELECT 1
        FROM unnest(procedure_row.proconfig) AS setting(value)
        WHERE split_part(setting.value, '=', 1) = 'search_path'
          AND btrim(split_part(setting.value, '=', 2), '"') = ''
      )
  ) THEN
    RAISE EXCEPTION 'Chat write rate-limit trigger function must be SECURITY DEFINER with an empty search_path';
  END IF;
END;
$chat_write_rate_limit_triggers$;


-- Deleting messages is a write and must use the same bounded per-user budget.
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
  '61000000-0000-0000-0000-000000000001',
  'chat-delete-rate-limit@example.test',
  '{}'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teams(id, name, owner_id)
VALUES (
  '61000000-0000-0000-0000-000000000002',
  'Chat Delete Rate Limit Test',
  '61000000-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_members(team_id, user_id, role)
VALUES (
  '61000000-0000-0000-0000-000000000002',
  '61000000-0000-0000-0000-000000000001',
  'owner'
)
ON CONFLICT (team_id, user_id) DO NOTHING;

INSERT INTO public.team_messages(team_id, sender_id, body)
SELECT
  '61000000-0000-0000-0000-000000000002',
  '61000000-0000-0000-0000-000000000001',
  'delete-rate-limit-' || item::text
FROM generate_series(1, 31) AS item;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '61000000-0000-0000-0000-000000000001',
  true
);

DO $chat_delete_rate_limit_test$
DECLARE
  v_message record;
  v_remaining uuid;
  v_deleted integer := 0;
  v_limited boolean := false;
BEGIN
  FOR v_message IN
    SELECT id
    FROM public.team_messages
    WHERE team_id = '61000000-0000-0000-0000-000000000002'
    ORDER BY id
    LIMIT 30
  LOOP
    DELETE FROM public.team_messages WHERE id = v_message.id;
    v_deleted := v_deleted + 1;
  END LOOP;

  SELECT id
  INTO v_remaining
  FROM public.team_messages
  WHERE team_id = '61000000-0000-0000-0000-000000000002'
  LIMIT 1;

  BEGIN
    DELETE FROM public.team_messages WHERE id = v_remaining;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'CHAT_RATE_LIMIT_EXCEEDED' THEN
      RAISE;
    END IF;
    v_limited := true;
  END;

  IF v_deleted <> 30 OR NOT v_limited THEN
    RAISE EXCEPTION 'Expected message deletes to be rate-limited after 30 writes';
  END IF;
END;
$chat_delete_rate_limit_test$;

RESET ROLE;
ROLLBACK;


-- The UI upserts read receipts; the UPDATE path must be rate-limited as well.
BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (
  '62000000-0000-0000-0000-000000000001',
  'chat-read-update-rate-limit@example.test',
  '{}'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teams(id, name, owner_id)
VALUES (
  '62000000-0000-0000-0000-000000000002',
  'Chat Read Update Rate Limit Test',
  '62000000-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.team_members(team_id, user_id, role)
VALUES (
  '62000000-0000-0000-0000-000000000002',
  '62000000-0000-0000-0000-000000000001',
  'owner'
)
ON CONFLICT (team_id, user_id) DO NOTHING;

INSERT INTO public.team_message_reads(team_id, user_id, last_read_at)
VALUES (
  '62000000-0000-0000-0000-000000000002',
  '62000000-0000-0000-0000-000000000001',
  now()
);

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '62000000-0000-0000-0000-000000000001',
  true
);

DO $chat_read_update_rate_limit_test$
DECLARE
  item integer;
  v_limited boolean := false;
BEGIN
  FOR item IN 1..120 LOOP
    UPDATE public.team_message_reads
    SET last_read_at = now() + make_interval(secs => item)
    WHERE team_id = '62000000-0000-0000-0000-000000000002'
      AND user_id = '62000000-0000-0000-0000-000000000001';
  END LOOP;

  BEGIN
    UPDATE public.team_message_reads
    SET last_read_at = now() + interval '121 seconds'
    WHERE team_id = '62000000-0000-0000-0000-000000000002'
      AND user_id = '62000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'CHAT_RATE_LIMIT_EXCEEDED' THEN
      RAISE;
    END IF;
    v_limited := true;
  END;

  IF NOT v_limited THEN
    RAISE EXCEPTION 'Expected read-receipt updates to be rate-limited after 120 writes';
  END IF;
END;
$chat_read_update_rate_limit_test$;

RESET ROLE;
ROLLBACK;