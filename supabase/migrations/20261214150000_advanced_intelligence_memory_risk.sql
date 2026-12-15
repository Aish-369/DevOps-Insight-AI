BEGIN;

CREATE TABLE public.troubleshooting_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  github_repo_id bigint NOT NULL,
  error_fingerprint text NOT NULL
    CHECK (error_fingerprint ~ '^[0-9a-f]{64}$'),
  category text NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 80),
  root_cause text NOT NULL CHECK (length(trim(root_cause)) BETWEEN 1 AND 2000),
  fix_steps jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(fix_steps) = 'array'),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence) = 'array'),
  trust_level text NOT NULL DEFAULT 'observed'
    CHECK (trust_level IN ('observed', 'verified', 'rejected')),
  occurrence_count integer NOT NULL DEFAULT 0 CHECK (occurrence_count >= 0),
  source_analysis_id uuid,
  source_run_id bigint NOT NULL,
  last_seen_run_id bigint NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, github_repo_id, error_fingerprint),
  UNIQUE (id, team_id),
  FOREIGN KEY (github_repo_id, team_id)
    REFERENCES public.team_repositories(github_repo_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (source_analysis_id, team_id)
    REFERENCES public.failure_analyses(id, team_id)
    ON DELETE SET NULL (source_analysis_id),
  FOREIGN KEY (source_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (last_seen_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE
);

-- Keep one durable record per workflow run so retries and out-of-order
-- re-analysis cannot inflate an incident's occurrence count.
CREATE TABLE public.troubleshooting_memory_occurrences (
  memory_id uuid NOT NULL,
  team_id uuid NOT NULL,
  github_run_id bigint NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, team_id, github_run_id),
  FOREIGN KEY (memory_id, team_id)
    REFERENCES public.troubleshooting_memory(id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (github_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE
);

CREATE INDEX troubleshooting_memory_team_repo_category_seen_idx
  ON public.troubleshooting_memory(team_id, github_repo_id, category, last_seen_at DESC);
CREATE INDEX troubleshooting_memory_team_trust_seen_idx
  ON public.troubleshooting_memory(team_id, trust_level, last_seen_at DESC);
CREATE INDEX troubleshooting_memory_team_last_seen_idx
  ON public.troubleshooting_memory(team_id, last_seen_at DESC);
CREATE INDEX troubleshooting_memory_occurrences_team_run_idx
  ON public.troubleshooting_memory_occurrences(team_id, github_run_id);

ALTER TABLE public.troubleshooting_memory ENABLE ROW LEVEL SECURITY;
CREATE POLICY troubleshooting_memory_select_member
  ON public.troubleshooting_memory
  FOR SELECT TO authenticated
  USING (private.is_team_member(team_id));

ALTER TABLE public.troubleshooting_memory_occurrences ENABLE ROW LEVEL SECURITY;
-- Occurrence rows are internal bookkeeping; no client-facing policy is granted.
REVOKE ALL PRIVILEGES ON public.troubleshooting_memory FROM anon, authenticated;
GRANT SELECT ON public.troubleshooting_memory TO authenticated;
GRANT ALL PRIVILEGES ON public.troubleshooting_memory TO service_role;
REVOKE ALL PRIVILEGES ON public.troubleshooting_memory_occurrences FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON public.troubleshooting_memory_occurrences TO service_role;

CREATE TABLE public.deployment_risk_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL,
  github_repo_id bigint NOT NULL,
  github_run_id bigint NOT NULL,
  risk_level text NOT NULL
    CHECK (risk_level IN ('low', 'medium', 'high', 'insufficient_data')),
  sample_size integer NOT NULL DEFAULT 0 CHECK (sample_size >= 0),
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  historical_failure_rate numeric(6,5)
    CHECK (
      historical_failure_rate IS NULL OR
      historical_failure_rate BETWEEN 0 AND 1
    ),
  flaky_run_count integer NOT NULL DEFAULT 0 CHECK (flaky_run_count >= 0),
  risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(risk_factors) = 'array'),
  changed_files jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(changed_files) = 'array'),
  recommended_checks jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(recommended_checks) = 'array'),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence) = 'array'),
  limitation text,
  assessed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, github_run_id),
  FOREIGN KEY (github_repo_id, team_id)
    REFERENCES public.team_repositories(github_repo_id, team_id) ON DELETE CASCADE,
  FOREIGN KEY (github_run_id, team_id)
    REFERENCES public.workflow_runs(github_run_id, team_id) ON DELETE CASCADE
);

CREATE INDEX deployment_risk_team_repo_assessed_idx
  ON public.deployment_risk_assessments(team_id, github_repo_id, assessed_at DESC);
CREATE INDEX deployment_risk_team_assessed_idx
  ON public.deployment_risk_assessments(team_id, assessed_at DESC);

ALTER TABLE public.deployment_risk_assessments ENABLE ROW LEVEL SECURITY;
CREATE POLICY deployment_risk_select_member
  ON public.deployment_risk_assessments
  FOR SELECT TO authenticated
  USING (private.is_team_member(team_id));

REVOKE ALL PRIVILEGES ON public.deployment_risk_assessments FROM anon, authenticated;
GRANT SELECT ON public.deployment_risk_assessments TO authenticated;
GRANT ALL PRIVILEGES ON public.deployment_risk_assessments TO service_role;

CREATE OR REPLACE FUNCTION public.record_troubleshooting_memory(
  p_team_id uuid,
  p_github_repo_id bigint,
  p_error_fingerprint text,
  p_category text,
  p_root_cause text,
  p_fix_steps jsonb,
  p_evidence jsonb,
  p_source_analysis_id uuid,
  p_source_run_id bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  saved_id uuid;
  inserted_occurrence_count integer;
  run_observed_at timestamptz;
BEGIN
  IF p_error_fingerprint IS NULL
     OR p_error_fingerprint !~ '^[0-9a-f]{64}$'
     OR p_fix_steps IS NULL
     OR jsonb_typeof(p_fix_steps) <> 'array'
     OR p_evidence IS NULL
     OR jsonb_typeof(p_evidence) <> 'array'
     OR p_category IS NULL
     OR length(trim(p_category)) NOT BETWEEN 1 AND 80
     OR p_root_cause IS NULL
     OR length(trim(p_root_cause)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid troubleshooting memory input';
  END IF;

  -- Bind the run to the exact workspace/repository pair before persisting.
  SELECT COALESCE(wr.completed_at, now())
  INTO run_observed_at
  FROM public.workflow_runs AS wr
  JOIN public.team_repositories AS tr
    ON tr.github_repo_id = wr.github_repo_id
   AND tr.team_id = wr.team_id
  WHERE wr.github_run_id = p_source_run_id
    AND wr.team_id = p_team_id
    AND wr.github_repo_id = p_github_repo_id
    AND wr.status = 'completed';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source workflow run is not completed or does not belong to the supplied workspace repository';
  END IF;

  IF p_source_analysis_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.failure_analyses AS fa
    WHERE fa.id = p_source_analysis_id
      AND fa.team_id = p_team_id
      AND fa.github_run_id = p_source_run_id
  ) THEN
    RAISE EXCEPTION 'Source analysis does not belong to the supplied workflow run';
  END IF;

  INSERT INTO public.troubleshooting_memory AS current_memory (
    team_id,
    github_repo_id,
    error_fingerprint,
    category,
    root_cause,
    fix_steps,
    evidence,
    source_analysis_id,
    source_run_id,
    last_seen_run_id,
    first_seen_at,
    last_seen_at
  )
  VALUES (
    p_team_id,
    p_github_repo_id,
    p_error_fingerprint,
    trim(p_category),
    trim(p_root_cause),
    p_fix_steps,
    p_evidence,
    p_source_analysis_id,
    p_source_run_id,
    p_source_run_id,
    run_observed_at,
    run_observed_at
  )
  ON CONFLICT (team_id, github_repo_id, error_fingerprint)
  DO UPDATE SET
    category = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.category ELSE current_memory.category END,
    root_cause = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.root_cause ELSE current_memory.root_cause END,
    fix_steps = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.fix_steps ELSE current_memory.fix_steps END,
    evidence = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.evidence ELSE current_memory.evidence END,
    source_analysis_id = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.source_analysis_id ELSE current_memory.source_analysis_id END,
    source_run_id = CASE WHEN current_memory.trust_level = 'observed'
        AND EXCLUDED.last_seen_at >= current_memory.last_seen_at
      THEN EXCLUDED.source_run_id ELSE current_memory.source_run_id END
  RETURNING id INTO saved_id;

  INSERT INTO public.troubleshooting_memory_occurrences (
    memory_id,
    team_id,
    github_run_id,
    observed_at
  )
  VALUES (saved_id, p_team_id, p_source_run_id, run_observed_at)
  ON CONFLICT (memory_id, team_id, github_run_id) DO NOTHING;

  GET DIAGNOSTICS inserted_occurrence_count = ROW_COUNT;

  IF inserted_occurrence_count > 0 THEN
    UPDATE public.troubleshooting_memory
    SET occurrence_count = occurrence_count + 1,
        first_seen_at = LEAST(first_seen_at, run_observed_at),
        last_seen_run_id = CASE
          WHEN run_observed_at >= last_seen_at THEN p_source_run_id
          ELSE last_seen_run_id
        END,
        last_seen_at = GREATEST(last_seen_at, run_observed_at)
    WHERE id = saved_id
      AND team_id = p_team_id;
  END IF;

  RETURN saved_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_troubleshooting_memory(
  uuid, bigint, text, text, text, jsonb, jsonb, uuid, bigint
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_troubleshooting_memory(
  uuid, bigint, text, text, text, jsonb, jsonb, uuid, bigint
) TO service_role;

COMMIT;
