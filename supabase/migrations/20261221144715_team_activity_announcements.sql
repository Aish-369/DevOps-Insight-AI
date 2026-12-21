BEGIN;

-- Broadcast GitHub collaboration activity to the same private workspace topic
-- used by workflow mission announcements. Only inserted, deduplicated webhook
-- activity rows are announced.
CREATE OR REPLACE FUNCTION private.broadcast_team_activity_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $team_activity$
DECLARE
  v_event_type text;
BEGIN
  v_event_type := CASE NEW.kind
    WHEN 'push' THEN 'member_pushed'
    WHEN 'pr_opened' THEN 'pr_opened'
    WHEN 'pr_merged' THEN 'pr_merged'
    ELSE NULL
  END;

  IF v_event_type IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM realtime.send(
    pg_catalog.jsonb_build_object(
      'event_id', NEW.id::text || ':' || v_event_type,
      'team_id', NEW.team_id,
      'event_type', v_event_type,
      'title', NEW.title,
      'actor_login', NEW.actor_login,
      'url', NEW.url,
      'occurred_at', NEW.occurred_at
    ),
    'team_mission',
    'team-mission-' || NEW.team_id::text,
    true
  );

  RETURN NEW;
END;
$team_activity$;

REVOKE ALL ON FUNCTION private.broadcast_team_activity_event()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS activity_events_team_mission_broadcast ON public.activity_events;
CREATE TRIGGER activity_events_team_mission_broadcast
  AFTER INSERT
  ON public.activity_events
  FOR EACH ROW
  EXECUTE FUNCTION private.broadcast_team_activity_event();

COMMIT;
