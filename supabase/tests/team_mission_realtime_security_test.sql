DO $$
DECLARE
  v_policy_count integer;
  v_is_security_definer boolean;
  v_search_path text;
  v_activity_security_definer boolean;
  v_activity_search_path text;
  v_mission_function_definition text;
  v_completed_branch_position integer;
  v_started_branch_position integer;
BEGIN
  IF to_regprocedure('private.broadcast_team_mission_event()') IS NULL THEN
    RAISE EXCEPTION 'Team mission broadcast trigger function is missing';
  END IF;

  SELECT pg_get_functiondef('private.broadcast_team_mission_event()'::regprocedure)
  INTO v_mission_function_definition;
  v_completed_branch_position := strpos(
    v_mission_function_definition,
    'IF NEW.status = ''completed'' THEN'
  );
  v_started_branch_position := strpos(
    v_mission_function_definition,
    'ELSIF NEW.status = ''in_progress'' OR NEW.run_started_at IS NOT NULL THEN'
  );
  IF v_completed_branch_position = 0
     OR v_started_branch_position = 0
     OR v_completed_branch_position >= v_started_branch_position THEN
    RAISE EXCEPTION 'Completed workflow INSERTs must be classified before run_started_at can produce a start announcement';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.workflow_runs'::regclass
      AND tgname = 'workflow_runs_team_mission_broadcast'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Workflow run mission broadcast trigger is missing';
  END IF;

  IF to_regprocedure('private.broadcast_team_activity_event()') IS NULL THEN
    RAISE EXCEPTION 'Team activity broadcast trigger function is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgrelid = 'public.activity_events'::regclass
      AND tgname = 'activity_events_team_mission_broadcast'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'GitHub activity mission broadcast trigger is missing';
  END IF;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname = 'realtime'
    AND tablename = 'messages'
    AND policyname = 'team_mission_realtime_select_members'
    AND cmd = 'SELECT'
    AND roles @> ARRAY['authenticated']::name[];

  IF v_policy_count <> 1 THEN
    RAISE EXCEPTION 'Workspace member-only mission channel policy is missing';
  END IF;

  SELECT p.prosecdef, p.proconfig[1]
  INTO v_is_security_definer, v_search_path
  FROM pg_proc p
  WHERE p.oid = 'private.broadcast_team_mission_event()'::regprocedure;

  IF v_is_security_definer IS DISTINCT FROM true
     OR v_search_path IS DISTINCT FROM 'search_path=""' THEN
    RAISE EXCEPTION 'Mission trigger must be SECURITY DEFINER with an empty search_path';
  END IF;

  IF has_function_privilege('authenticated', 'private.broadcast_team_mission_event()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.broadcast_team_mission_event()', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.broadcast_team_mission_event()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Mission trigger function must not be directly executable by API roles';
  END IF;

  SELECT p.prosecdef, p.proconfig[1]
  INTO v_activity_security_definer, v_activity_search_path
  FROM pg_proc p
  WHERE p.oid = 'private.broadcast_team_activity_event()'::regprocedure;

  IF v_activity_security_definer IS DISTINCT FROM true
     OR v_activity_search_path IS DISTINCT FROM 'search_path=""' THEN
    RAISE EXCEPTION 'Activity trigger must be SECURITY DEFINER with an empty search_path';
  END IF;

  IF has_function_privilege('authenticated', 'private.broadcast_team_activity_event()', 'EXECUTE')
     OR has_function_privilege('anon', 'private.broadcast_team_activity_event()', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.broadcast_team_activity_event()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Activity trigger function must not be directly executable by API roles';
  END IF;
END;
$$;
