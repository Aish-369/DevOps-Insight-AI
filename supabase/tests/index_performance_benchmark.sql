\timing on

-- Disposable PostgreSQL only. Build enough rows for selective FK lookups and
-- compare plans before and after the seven additive indexes.
DROP INDEX IF EXISTS public.incident_messages_sender_id_idx;
DROP INDEX IF EXISTS public.team_message_reactions_team_id_idx;
DROP INDEX IF EXISTS public.team_message_reactions_user_id_idx;
DROP INDEX IF EXISTS public.team_message_reads_user_id_idx;
DROP INDEX IF EXISTS public.team_messages_pinned_by_idx;
DROP INDEX IF EXISTS public.team_messages_reply_to_message_id_idx;
DROP INDEX IF EXISTS public.team_messages_sender_id_idx;

INSERT INTO auth.users (id, email, email_confirmed_at)
SELECT
  ('70000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
  'pr45-perf-' || g || '@example.test',
  now()
FROM generate_series(1, 100) AS g;

SELECT set_config('request.jwt.claim.sub', '70000000-0000-0000-0000-000000000050', false);

INSERT INTO public.teams (id, name, owner_id)
SELECT
  md5('pr45-performance-team-' || g)::uuid,
  'PR45 performance team ' || g,
  '70000000-0000-0000-0000-000000000001'::uuid
FROM generate_series(1, 50) AS g;

INSERT INTO public.github_installations
  (installation_id, team_id, account_login, account_type, created_by)
SELECT
  8100000000000 + g,
  md5('pr45-performance-team-' || g)::uuid,
  'pr45-perf-org-' || g,
  'Organization',
  '70000000-0000-0000-0000-000000000001'::uuid
FROM generate_series(1, 50) AS g;

INSERT INTO public.team_repositories
  (github_repo_id, team_id, installation_id, full_name)
SELECT
  8200000000000 + g,
  md5('pr45-performance-team-' || g)::uuid,
  8100000000000 + g,
  'pr45-perf-org-' || g || '/repo'
FROM generate_series(1, 50) AS g;

INSERT INTO public.workflow_runs
  (github_run_id, team_id, github_repo_id, workflow_name, run_number, status, conclusion)
SELECT
  8300000000000 + g,
  md5('pr45-performance-team-' || g)::uuid,
  8200000000000 + g,
  'CI',
  g,
  'completed',
  'failure'
FROM generate_series(1, 50) AS g;

INSERT INTO public.incident_messages
  (team_id, github_run_id, sender_id, body, created_at)
SELECT
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  8300000000000 + (((g - 1) % 50) + 1),
  ('70000000-0000-0000-0000-' || lpad((((g - 1) % 100) + 1)::text, 12, '0'))::uuid,
  'Synthetic incident message ' || g,
  now() - (g % 100000) * interval '1 second'
FROM generate_series(1, 100000) AS g;

-- The metadata trigger requires the pin actor to equal auth.uid(). Use a
-- deterministic authenticated test actor and pin only rows authored by it.
SELECT set_config(
  'request.jwt.claim.sub',
  '70000000-0000-0000-0000-000000000050',
  false
);

-- Insert non-reply parent rows first so reply targets exist before the
-- immutable-metadata trigger and self-referencing FK validate each child row.
INSERT INTO public.team_messages
  (id, team_id, sender_id, body, reply_to_message_id, pinned_at, pinned_by, created_at)
SELECT
  md5('pr45-performance-message-' || g)::uuid,
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  ('70000000-0000-0000-0000-' || lpad((((g - 1) % 100) + 1)::text, 12, '0'))::uuid,
  'Synthetic team message ' || g,
  NULL,
  CASE WHEN g % 100 = 50 THEN now() ELSE NULL END,
  CASE WHEN g % 100 = 50
    THEN '70000000-0000-0000-0000-000000000050'::uuid
    ELSE NULL END,
  now() - (g % 100000) * interval '1 second'
FROM generate_series(1, 100000) AS g
WHERE g % 3 <> 0 OR g < 51;

INSERT INTO public.team_messages
  (id, team_id, sender_id, body, reply_to_message_id, pinned_at, pinned_by, created_at)
SELECT
  md5('pr45-performance-message-' || g)::uuid,
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  ('70000000-0000-0000-0000-' || lpad((((g - 1) % 100) + 1)::text, 12, '0'))::uuid,
  'Synthetic team message ' || g,
  md5('pr45-performance-message-' || (g - 50))::uuid,
  CASE WHEN g % 100 = 50 THEN now() ELSE NULL END,
  CASE WHEN g % 100 = 50
    THEN '70000000-0000-0000-0000-000000000050'::uuid
    ELSE NULL END,
  now() - (g % 100000) * interval '1 second'
FROM generate_series(1, 100000) AS g
WHERE g % 3 = 0 AND g >= 51;

INSERT INTO public.team_message_reactions
  (message_id, team_id, user_id, emoji)
SELECT
  md5('pr45-performance-message-' || g)::uuid,
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  ('70000000-0000-0000-0000-' || lpad((((g - 1) % 100) + 1)::text, 12, '0'))::uuid,
  '👍'
FROM generate_series(1, 100000) AS g;

INSERT INTO public.team_message_reads (team_id, user_id, last_read_at)
SELECT
  md5('pr45-performance-team-' || (((g - 1) / 100) + 1))::uuid,
  ('70000000-0000-0000-0000-' || lpad((((g - 1) % 100) + 1)::text, 12, '0'))::uuid,
  now() - (g % 10000) * interval '1 second'
FROM generate_series(1, 5000) AS g;

ANALYZE public.incident_messages;
ANALYZE public.team_messages;
ANALYZE public.team_message_reactions;
ANALYZE public.team_message_reads;

\echo '========== BEFORE ADDITIVE FK INDEXES =========='
\echo 'Incident sender lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, body
FROM public.incident_messages
WHERE sender_id = '70000000-0000-0000-0000-000000000050';

\echo 'Existing workflow-run lookup (preserve composite index)'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, body
FROM public.incident_messages
WHERE team_id = md5('pr45-performance-team-17')::uuid
  AND github_run_id = 8300000000017
ORDER BY created_at, id
LIMIT 100;

\\echo 'Exact composite foreign-key probe (parent DELETE key-share lookup)'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY)
SELECT 1
FROM ONLY public.incident_messages
WHERE github_run_id = 8300000000017
  AND team_id = md5('pr45-performance-team-17')::uuid
FOR KEY SHARE;

\echo 'Reaction team lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT message_id, user_id, emoji
FROM public.team_message_reactions
WHERE team_id = md5('pr45-performance-team-17')::uuid;

\echo 'Reaction user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT message_id, team_id, emoji
FROM public.team_message_reactions
WHERE user_id = '70000000-0000-0000-0000-000000000050';

\echo 'Read receipt user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT team_id, last_read_at
FROM public.team_message_reads
WHERE user_id = '70000000-0000-0000-0000-000000000050';

\echo 'Pinned-message user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id
FROM public.team_messages
WHERE pinned_by = '70000000-0000-0000-0000-000000000050';

\echo 'Reply target lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id
FROM public.team_messages
WHERE reply_to_message_id = md5('pr45-performance-message-50002')::uuid;

\echo 'Team-message sender lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id, created_at
FROM public.team_messages
WHERE sender_id = '70000000-0000-0000-0000-000000000050';

\echo 'Write overhead before indexes'
BEGIN;
EXPLAIN (ANALYZE, BUFFERS, SUMMARY)
INSERT INTO public.team_messages (id, team_id, sender_id, body)
SELECT
  md5('pr45-performance-write-' || g)::uuid,
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  '70000000-0000-0000-0000-000000000050'::uuid,
  'Synthetic write overhead row ' || g
FROM generate_series(1, 5000) AS g;
ROLLBACK;

CREATE INDEX incident_messages_sender_id_idx
  ON public.incident_messages USING btree (sender_id);
CREATE INDEX team_message_reactions_team_id_idx
  ON public.team_message_reactions USING btree (team_id);
CREATE INDEX team_message_reactions_user_id_idx
  ON public.team_message_reactions USING btree (user_id);
CREATE INDEX team_message_reads_user_id_idx
  ON public.team_message_reads USING btree (user_id);
CREATE INDEX team_messages_pinned_by_idx
  ON public.team_messages USING btree (pinned_by)
  WHERE pinned_by IS NOT NULL;
CREATE INDEX team_messages_reply_to_message_id_idx
  ON public.team_messages USING btree (reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;
CREATE INDEX team_messages_sender_id_idx
  ON public.team_messages USING btree (sender_id);

ANALYZE public.incident_messages;
ANALYZE public.team_messages;
ANALYZE public.team_message_reactions;
ANALYZE public.team_message_reads;

\echo '========== AFTER ADDITIVE FK INDEXES =========='
\echo 'Incident sender lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, body
FROM public.incident_messages
WHERE sender_id = '70000000-0000-0000-0000-000000000050';

\echo 'Existing workflow-run lookup (preserve composite index)'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, body
FROM public.incident_messages
WHERE team_id = md5('pr45-performance-team-17')::uuid
  AND github_run_id = 8300000000017
ORDER BY created_at, id
LIMIT 100;

\\echo 'Exact composite foreign-key probe (parent DELETE key-share lookup)'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY)
SELECT 1
FROM ONLY public.incident_messages
WHERE github_run_id = 8300000000017
  AND team_id = md5('pr45-performance-team-17')::uuid
FOR KEY SHARE;

\echo 'Reaction team lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT message_id, user_id, emoji
FROM public.team_message_reactions
WHERE team_id = md5('pr45-performance-team-17')::uuid;

\echo 'Reaction user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT message_id, team_id, emoji
FROM public.team_message_reactions
WHERE user_id = '70000000-0000-0000-0000-000000000050';

\echo 'Read receipt user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT team_id, last_read_at
FROM public.team_message_reads
WHERE user_id = '70000000-0000-0000-0000-000000000050';

\echo 'Pinned-message user lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id
FROM public.team_messages
WHERE pinned_by = '70000000-0000-0000-0000-000000000050';

\echo 'Reply target lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id
FROM public.team_messages
WHERE reply_to_message_id = md5('pr45-performance-message-49999')::uuid;

\echo 'Team-message sender lookup'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY) SELECT id, team_id, created_at
FROM public.team_messages
WHERE sender_id = '70000000-0000-0000-0000-000000000050';

\echo 'Write overhead after indexes'
BEGIN;
EXPLAIN (ANALYZE, BUFFERS, SUMMARY)
INSERT INTO public.team_messages (id, team_id, sender_id, body)
SELECT
  md5('pr45-performance-write-' || g)::uuid,
  md5('pr45-performance-team-' || (((g - 1) % 50) + 1))::uuid,
  '70000000-0000-0000-0000-000000000050'::uuid,
  'Synthetic write overhead row ' || g
FROM generate_series(1, 5000) AS g;
ROLLBACK;

\echo 'Benchmark complete. Seven additive indexes have been restored and ANALYZE has run.'
