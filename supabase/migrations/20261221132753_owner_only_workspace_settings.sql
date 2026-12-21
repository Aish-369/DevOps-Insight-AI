BEGIN;

-- Workspace settings are an owner-level control. Admins may manage ordinary
-- members, but must not be able to rename or otherwise update the workspace.
DROP POLICY IF EXISTS teams_update_admin ON public.teams;

CREATE POLICY teams_update_owner
  ON public.teams
  FOR UPDATE
  TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));

COMMIT;
