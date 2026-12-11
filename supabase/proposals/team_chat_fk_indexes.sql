-- CI-only proposal. This file is NOT a Supabase migration.
-- It is applied only by database-security-ci.yml to an ephemeral PostgreSQL
-- service so index definitions can be validated before a CLI-generated
-- supabase/migrations/<timestamp>_...sql file is created.
--
-- Seven indexes are created. The incident_messages composite FK is deliberately
-- not duplicated: the existing (team_id, github_run_id, created_at, id)
-- btree index supports the application's equality predicates on team_id and
-- github_run_id and was confirmed by EXPLAIN to be selected by PostgreSQL.

CREATE INDEX incident_messages_sender_id_idx
  ON public.incident_messages USING btree (sender_id);

CREATE INDEX team_message_reactions_team_id_idx
  ON public.team_message_reactions USING btree (team_id);

-- Dedicated leading-column index for FK cleanup and user-centric lookups.
-- The existing unique index starts with message_id and is not a substitute
-- for an efficient user_id-leading index at scale.
CREATE INDEX team_message_reactions_user_id_idx
  ON public.team_message_reactions USING btree (user_id);

-- The existing primary key starts with team_id; retain a user_id-leading
-- index for user deletion and user-centric lookups across workspaces.
CREATE INDEX team_message_reads_user_id_idx
  ON public.team_message_reads USING btree (user_id);

-- Nullable FK: NULL entries cannot match an auth.users row during FK checks.
CREATE INDEX team_messages_pinned_by_idx
  ON public.team_messages USING btree (pinned_by)
  WHERE pinned_by IS NOT NULL;

-- Nullable self-FK: partial index avoids storing rows without a reply target.
CREATE INDEX team_messages_reply_to_message_id_idx
  ON public.team_messages USING btree (reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;

CREATE INDEX team_messages_sender_id_idx
  ON public.team_messages USING btree (sender_id);
