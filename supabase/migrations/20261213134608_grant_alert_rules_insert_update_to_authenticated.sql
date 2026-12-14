-- Allow authenticated clients to attempt alert-rule writes.
-- Row-level security remains the authorization boundary:
-- INSERT and UPDATE policies require private.is_team_admin(team_id).
GRANT INSERT, UPDATE ON TABLE public.alert_rules TO authenticated;
