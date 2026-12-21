DO $alert_cron_security$
DECLARE
  job_count integer;
  function_is_security_definer boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'Alert cron extensions are unavailable in this PostgreSQL test image; Supabase Local Stack validates the hosted extension path.';
    RETURN;
  END IF;

  SELECT count(*)
    INTO job_count
    FROM cron.job
   WHERE jobname = 'devops-insight-alert-dispatch'
     AND schedule = '30 seconds'
     AND command = 'SELECT private.dispatch_alerts_from_cron();';

  IF job_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one 30-second alert dispatcher cron job; found %.', job_count;
  END IF;

  SELECT prosecdef
    INTO function_is_security_definer
    FROM pg_proc
   WHERE oid = 'private.dispatch_alerts_from_cron()'::regprocedure;

  IF function_is_security_definer IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Alert cron entry point must execute as a restricted SECURITY DEFINER function.';
  END IF;

  IF has_function_privilege('anon', 'private.dispatch_alerts_from_cron()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.dispatch_alerts_from_cron()', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.dispatch_alerts_from_cron()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Client and service roles must not execute the private cron entry point.';
  END IF;
END;
$alert_cron_security$;
