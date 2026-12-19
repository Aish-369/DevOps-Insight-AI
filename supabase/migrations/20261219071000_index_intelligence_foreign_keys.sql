BEGIN;

-- Cover child-side foreign keys in their declared column order. These indexes
-- keep parent deletes/updates and workspace-scoped lookups from scanning the
-- intelligence tables as their history grows.
CREATE INDEX IF NOT EXISTS deployment_risk_assessments_github_repo_team_idx
  ON public.deployment_risk_assessments (github_repo_id, team_id);
CREATE INDEX IF NOT EXISTS deployment_risk_assessments_github_run_team_idx
  ON public.deployment_risk_assessments (github_run_id, team_id);

CREATE INDEX IF NOT EXISTS fix_verifications_actor_user_id_idx
  ON public.fix_verifications (actor_user_id);
CREATE INDEX IF NOT EXISTS fix_verifications_github_repo_team_idx
  ON public.fix_verifications (github_repo_id, team_id);
CREATE INDEX IF NOT EXISTS fix_verifications_original_run_team_idx
  ON public.fix_verifications (original_run_id, team_id);
CREATE INDEX IF NOT EXISTS fix_verifications_verification_run_team_idx
  ON public.fix_verifications (verification_run_id, team_id);

CREATE INDEX IF NOT EXISTS troubleshooting_memory_occurrences_github_run_team_idx
  ON public.troubleshooting_memory_occurrences (github_run_id, team_id);
CREATE INDEX IF NOT EXISTS troubleshooting_memory_github_repo_team_idx
  ON public.troubleshooting_memory (github_repo_id, team_id);
CREATE INDEX IF NOT EXISTS troubleshooting_memory_last_seen_run_team_idx
  ON public.troubleshooting_memory (last_seen_run_id, team_id);
CREATE INDEX IF NOT EXISTS troubleshooting_memory_source_analysis_team_idx
  ON public.troubleshooting_memory (source_analysis_id, team_id);
CREATE INDEX IF NOT EXISTS troubleshooting_memory_source_run_team_idx
  ON public.troubleshooting_memory (source_run_id, team_id);

COMMIT;
