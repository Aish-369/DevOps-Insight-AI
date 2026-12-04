BEGIN;

CREATE TABLE public.incident_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  github_run_id bigint NOT NULL,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_messages_body_length_check
    CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  CONSTRAINT incident_messages_workflow_run_fkey
    FOREIGN KEY (github_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id)
    ON DELETE CASCADE
);

CREATE INDEX incident_messages_team_run_created_idx
  ON public.incident_messages(team_id, github_run_id, created_at, id);

ALTER TABLE public.incident_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.incident_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.incident_messages TO authenticated;

CREATE POLICY incident_messages_select_workspace_member
  ON public.incident_messages
  FOR SELECT
  TO authenticated
  USING (private.is_team_member(team_id));

CREATE POLICY incident_messages_insert_workspace_member
  ON public.incident_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_team_member(team_id)
    AND sender_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.workflow_runs AS run
      WHERE run.team_id = incident_messages.team_id
        AND run.github_run_id = incident_messages.github_run_id
        AND run.status = 'completed'
        AND run.conclusion = 'failure'
    )
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.incident_messages;

COMMIT;
