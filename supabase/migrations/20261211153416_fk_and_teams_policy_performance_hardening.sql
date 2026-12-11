BEGIN;

-- Cover the exact child-side FK order used by PostgreSQL's parent-row checks.
-- The existing team-first index is retained for application queries.
CREATE INDEX incident_messages_workflow_run_team_idx
  ON public.incident_messages (github_run_id, team_id);

-- Support FK cleanup and user-centric history queries for replay requests.
CREATE INDEX webhook_replay_requests_requested_by_idx
  ON public.webhook_replay_requests (requested_by);

-- Preserve both original SELECT paths while avoiding duplicate permissive
-- policies for the same role/action. Owners can still read a newly inserted
-- workspace before the owner-membership trigger completes.
DROP POLICY IF EXISTS teams_select_member ON public.teams;
DROP POLICY IF EXISTS teams_select_owner ON public.teams;

CREATE POLICY teams_select_member_or_owner
  ON public.teams
  FOR SELECT
  TO authenticated
  USING (
    private.is_team_member(id)
    OR owner_id = (SELECT auth.uid())
  );

COMMIT;
