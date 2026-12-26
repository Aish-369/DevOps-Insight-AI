BEGIN;

-- Completed workflow payloads also carry run_started_at. Prioritise the
-- terminal status so an INSERT of an already-completed run is not announced
-- as a new start and silently misses its success/failure announcement.
CREATE OR REPLACE FUNCTION private.broadcast_team_mission_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $team_mission$
DECLARE
  v_event_type text;
  v_occurred_at timestamptz;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'completed' THEN
      v_event_type := CASE
        WHEN NEW.workflow_name ~* 'deploy' AND NEW.conclusion = 'success' THEN 'deployment_succeeded'
        WHEN NEW.workflow_name ~* 'deploy' AND NEW.conclusion IS DISTINCT FROM 'success' THEN 'deployment_failed'
        WHEN NEW.conclusion = 'success' THEN 'workflow_succeeded'
        ELSE 'workflow_failed'
      END;
    ELSIF NEW.status = 'in_progress' OR NEW.run_started_at IS NOT NULL THEN
      v_event_type := CASE
        WHEN NEW.workflow_name ~* 'deploy' THEN 'deployment_started'
        ELSE 'workflow_started'
      END;
    END IF;
  ELSE
    IF NEW.status = 'completed'
       AND (
         OLD.status IS DISTINCT FROM 'completed'
         OR OLD.conclusion IS DISTINCT FROM NEW.conclusion
         OR OLD.run_attempt IS DISTINCT FROM NEW.run_attempt
       ) THEN
      v_event_type := CASE
        WHEN NEW.workflow_name ~* 'deploy' AND NEW.conclusion = 'success' THEN 'deployment_succeeded'
        WHEN NEW.workflow_name ~* 'deploy' AND NEW.conclusion IS DISTINCT FROM 'success' THEN 'deployment_failed'
        WHEN NEW.conclusion = 'success' THEN 'workflow_succeeded'
        ELSE 'workflow_failed'
      END;
    ELSIF NEW.status = 'in_progress'
       AND OLD.status IS DISTINCT FROM 'in_progress' THEN
      v_event_type := CASE
        WHEN NEW.workflow_name ~* 'deploy' THEN 'deployment_started'
        ELSE 'workflow_started'
      END;
    END IF;
  END IF;

  IF v_event_type IS NULL THEN
    RETURN NEW;
  END IF;

  v_occurred_at := coalesce(
    CASE WHEN NEW.status = 'completed' THEN NEW.completed_at END,
    NEW.run_started_at,
    NEW.github_updated_at,
    NEW.created_at,
    pg_catalog.now()
  );

  PERFORM realtime.send(
    pg_catalog.jsonb_build_object(
      'event_id', NEW.github_run_id::text || ':' || NEW.run_attempt::text || ':' || v_event_type,
      'team_id', NEW.team_id,
      'event_type', v_event_type,
      'workflow_name', NEW.workflow_name,
      'run_number', NEW.run_number,
      'run_id', NEW.github_run_id,
      'run_attempt', NEW.run_attempt,
      'branch', NEW.head_branch,
      'url', NEW.html_url,
      'actor_login', NEW.actor_login,
      'occurred_at', v_occurred_at
    ),
    'team_mission',
    'team-mission-' || NEW.team_id::text,
    true
  );

  RETURN NEW;
END;
$team_mission$;

REVOKE ALL ON FUNCTION private.broadcast_team_mission_event()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
