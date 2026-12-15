BEGIN;

-- Persist the deterministic Fix Validator result so it survives page refreshes.
-- Existing analyses remain valid with NULL until they are re-analyzed.
ALTER TABLE public.failure_analyses
  ADD COLUMN fix_validation jsonb;

ALTER TABLE public.failure_analyses
  ADD CONSTRAINT failure_analyses_fix_validation_object
  CHECK (
    fix_validation IS NULL OR jsonb_typeof(fix_validation) = 'object'
  );

COMMIT;
