BEGIN;

ALTER TABLE public.team_messages
  ADD COLUMN reply_to_message_id uuid REFERENCES public.team_messages(id) ON DELETE SET NULL,
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN pinned_at timestamptz,
  ADD COLUMN pinned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE public.team_message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.team_messages(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_message_reactions_unique UNIQUE (message_id, user_id, emoji)
);
CREATE INDEX team_message_reactions_message_idx ON public.team_message_reactions(message_id);

CREATE TABLE public.team_message_reads (
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);

GRANT UPDATE, DELETE ON TABLE public.team_messages TO authenticated;

ALTER TABLE public.team_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_message_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.team_message_reactions, public.team_message_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.team_message_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.team_message_reads TO authenticated;

CREATE POLICY team_message_reactions_select_member ON public.team_message_reactions
  FOR SELECT TO authenticated USING (private.is_team_member(team_id));
CREATE POLICY team_message_reactions_insert_self ON public.team_message_reactions
  FOR INSERT TO authenticated WITH CHECK (
    private.is_team_member(team_id)
    AND user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.team_messages m WHERE m.id = message_id AND m.team_id = team_message_reactions.team_id)
  );
CREATE POLICY team_message_reactions_delete_self ON public.team_message_reactions
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()) AND private.is_team_member(team_id));

CREATE POLICY team_message_reads_select_member ON public.team_message_reads
  FOR SELECT TO authenticated USING (private.is_team_member(team_id));
CREATE POLICY team_message_reads_insert_self ON public.team_message_reads
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_team_member(team_id));
CREATE POLICY team_message_reads_update_self ON public.team_message_reads
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()) AND private.is_team_member(team_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_team_member(team_id));

CREATE POLICY team_messages_update_own ON public.team_messages
  FOR UPDATE TO authenticated USING (sender_id = (SELECT auth.uid()) AND private.is_team_member(team_id))
  WITH CHECK (sender_id = (SELECT auth.uid()) AND private.is_team_member(team_id));
CREATE POLICY team_messages_delete_own ON public.team_messages
  FOR DELETE TO authenticated USING (sender_id = (SELECT auth.uid()) AND private.is_team_member(team_id));

COMMIT;
