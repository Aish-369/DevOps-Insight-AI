BEGIN;

-- Supabase Cron invokes the existing authenticated dispatcher. The scheduler
-- secret is read from Vault at runtime and is never committed to the repo.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION private.dispatch_alerts_from_cron()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  scheduler_secret text;
  request_id bigint;
BEGIN
  SELECT decrypted_secret
    INTO scheduler_secret
    FROM vault.decrypted_secrets
   WHERE name = 'alert_scheduler_secret';

  -- Safe bootstrap: the job remains dormant until the owner adds the matching
  -- ALERT_SCHEDULER_SECRET to Vault. Never call the public endpoint unauthenticated.
  IF length(btrim(coalesce(scheduler_secret, ''))) < 32 THEN
    RAISE LOG 'DevOps Insight alert cron is waiting for Vault secret alert_scheduler_secret.';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := 'https://mtrmvvtobbbjusiteyvp.supabase.co/functions/v1/dispatch-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-scheduler-secret', scheduler_secret
    ),
    body := jsonb_build_object('mode', 'all'),
    timeout_milliseconds := 10000
  )
  INTO request_id;

  RETURN request_id;
END;
$function$;

-- The function is only a cron entry point. It is not an application RPC.
REVOKE ALL ON FUNCTION private.dispatch_alerts_from_cron()
  FROM PUBLIC, anon, authenticated, service_role;

DO $schedule$
DECLARE
  existing_job_id bigint;
BEGIN
  SELECT jobid
    INTO existing_job_id
    FROM cron.job
   WHERE jobname = 'devops-insight-alert-dispatch';

  IF existing_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job_id);
  END IF;

  PERFORM cron.schedule(
    'devops-insight-alert-dispatch',
    '30 seconds',
    'SELECT private.dispatch_alerts_from_cron();'
  );
END;
$schedule$;

COMMIT;
