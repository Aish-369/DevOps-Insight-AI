-- Owners must be able to read their own newly inserted workspace row.
-- This is required for INSERT ... RETURNING id, which is used by the frontend.
-- Membership is still created by the existing AFTER INSERT trigger.
CREATE POLICY teams_select_owner
ON public.teams
FOR SELECT
TO authenticated
USING (owner_id = (SELECT auth.uid()));
