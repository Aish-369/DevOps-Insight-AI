BEGIN;

CREATE TABLE public.fix_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  github_repo_id bigint NOT NULL,
  original_run_id bigint NOT NULL,
  verification_run_id bigint NOT NULL,
  status text NOT NULL CHECK (
    status IN (
      'passed_after_change',
      'recovered_without_change',
      'verification_failed',
      'insufficient_data'
    )
  ),
  commit_changed boolean,
  original_commit_sha text,
  verification_commit_sha text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence) = 'array'),
  limitation text NOT NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, original_run_id, verification_run_id),
  FOREIGN KEY (github_repo_id, team_id)
    REFERENCES public.team_repositories(github_repo_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (original_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (verification_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE,
  CHECK (original_run_id <> verification_run_id)
);

CREATE INDEX fix_verifications_team_original_checked_idx
  ON public.fix_verifications(team_id, original_run_id, checked_at DESC);
CREATE INDEX fix_verifications_team_repo_checked_idx
  ON public.fix_verifications(team_id, github_repo_id, checked_at DESC);

ALTER TABLE public.fix_verifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY fix_verifications_select_member
  ON public.fix_verifications
  FOR SELECT TO authenticated
  USING (private.is_team_member(team_id));

REVOKE ALL PRIVILEGES ON public.fix_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fix_verifications TO authenticated;
GRANT ALL PRIVILEGES ON public.fix_verifications TO service_role;

COMMIT;
