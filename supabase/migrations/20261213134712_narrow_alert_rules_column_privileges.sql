-- Replace broad table-level writes with the exact columns used by the alert settings UI.
-- RLS continues to require private.is_team_admin(team_id) for INSERT and UPDATE.
REVOKE INSERT, UPDATE ON TABLE public.alert_rules FROM authenticated;

GRANT INSERT (team_id, branches, notify_recovered, skip_flaky, daily_ai_cap, updated_at)
  ON TABLE public.alert_rules TO authenticated;
GRANT UPDATE (branches, notify_recovered, skip_flaky, daily_ai_cap, updated_at)
  ON TABLE public.alert_rules TO authenticated;
