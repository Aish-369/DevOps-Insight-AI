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
