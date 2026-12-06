BEGIN;

-- Supabase Realtime uses these policies to authorize private channel joins,
-- Broadcast sends and Presence updates. The topic formats match the client:
--   team-chat-<team UUID>
--   incident-chat-<team UUID>-<workflow run ID>
-- Membership is checked on every authorization decision; channel names are
-- not treated as secrets and do not grant access by themselves.
CREATE POLICY team_chat_realtime_select_members
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    topic = realtime.topic()
    AND extension IN ('broadcast', 'presence')
    AND EXISTS (
      SELECT 1
      FROM public.team_members AS membership
      WHERE membership.user_id = (SELECT auth.uid())
        AND (
          realtime.topic() = 'team-chat-' || membership.team_id::text
          OR realtime.topic() LIKE 'incident-chat-' || membership.team_id::text || '-%'
        )
    )
  );

CREATE POLICY team_chat_realtime_insert_members
  ON realtime.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    topic = realtime.topic()
    AND extension IN ('broadcast', 'presence')
    AND EXISTS (
      SELECT 1
      FROM public.team_members AS membership
      WHERE membership.user_id = (SELECT auth.uid())
        AND (
          realtime.topic() = 'team-chat-' || membership.team_id::text
          OR realtime.topic() LIKE 'incident-chat-' || membership.team_id::text || '-%'
        )
    )
  );

COMMIT;
