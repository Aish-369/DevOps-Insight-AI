BEGIN;

-- GitHub's workflow-run object reliably exposes updated_at for completed
-- runs, while completed_at is absent from the webhook/API representation.
-- The ingestion handler now normalizes that timestamp for new deliveries.
-- Backfill historical rows so risk, root-cause and fix-verification queries
-- can use the same completion-time column without guessing at runtime.
UPDATE public.workflow_runs
SET completed_at = github_updated_at
WHERE status = 'completed'
  AND completed_at IS NULL
  AND github_updated_at IS NOT NULL;

UPDATE public.workflow_run_attempts
SET completed_at = github_updated_at
WHERE status = 'completed'
  AND completed_at IS NULL
  AND github_updated_at IS NOT NULL;

COMMIT;
