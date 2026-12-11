BEGIN;

CREATE TABLE public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_messages_body_length_check
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000)
);

CREATE INDEX team_messages_team_created_idx
  ON public.team_messages(team_id, created_at, id);

ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.team_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.team_messages TO authenticated;

CREATE POLICY team_messages_select_workspace_member
  ON public.team_messages
  FOR SELECT
  TO authenticated
  USING (private.is_team_member(team_id));

CREATE POLICY team_messages_insert_workspace_member
  ON public.team_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_team_member(team_id)
    AND sender_id = (SELECT auth.uid())
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.team_messages;

COMMIT;
