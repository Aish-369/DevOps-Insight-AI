BEGIN;

DO $$
DECLARE
  v_rls_enabled boolean;
  v_anon_policy_count integer;
  v_authenticated_policy_count integer;
BEGIN
  SELECT c.relrowsecurity INTO v_rls_enabled
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'web_push_subscriptions';
  IF v_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Web Push subscription storage must have RLS enabled';
  END IF;
  IF has_table_privilege('anon', 'public.web_push_subscriptions', 'SELECT')
     OR has_table_privilege('anon', 'public.web_push_subscriptions', 'INSERT')
     OR has_table_privilege('anon', 'public.web_push_subscriptions', 'UPDATE')
     OR has_table_privilege('anon', 'public.web_push_subscriptions', 'DELETE') THEN
    RAISE EXCEPTION 'Anonymous role must not access Web Push subscriptions';
  END IF;
  IF has_table_privilege('authenticated', 'public.web_push_subscriptions', 'SELECT')
     OR has_table_privilege('authenticated', 'public.web_push_subscriptions', 'INSERT')
     OR has_table_privilege('authenticated', 'public.web_push_subscriptions', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.web_push_subscriptions', 'DELETE') THEN
    RAISE EXCEPTION 'Authenticated clients must not access Web Push subscriptions directly';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.web_push_subscriptions', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.web_push_subscriptions', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.web_push_subscriptions', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'public.web_push_subscriptions', 'DELETE') THEN
    RAISE EXCEPTION 'Service role must have the required server-side subscription privileges';
  END IF;
  SELECT count(*) INTO v_anon_policy_count FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'web_push_subscriptions'
    AND roles @> ARRAY['anon']::name[]
    AND (qual IS DISTINCT FROM 'false' AND qual IS DISTINCT FROM '(false)'
      OR with_check IS DISTINCT FROM 'false' AND with_check IS DISTINCT FROM '(false)');
  SELECT count(*) INTO v_authenticated_policy_count FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'web_push_subscriptions'
    AND roles @> ARRAY['authenticated']::name[]
    AND (qual IS DISTINCT FROM 'false' AND qual IS DISTINCT FROM '(false)'
      OR with_check IS DISTINCT FROM 'false' AND with_check IS DISTINCT FROM '(false)');
  IF v_anon_policy_count <> 0 OR v_authenticated_policy_count <> 0 THEN
    RAISE EXCEPTION 'Web Push subscription policies must deny all direct client access';
  END IF;
END;
$$;

ROLLBACK;
