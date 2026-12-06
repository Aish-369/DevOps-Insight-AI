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

-- Apply database-side throttles to direct PostgREST chat writes as well as Edge Function calls.
-- The existing private.api_rate_limits table and public.consume_api_rate_limit function are reused.
CREATE OR REPLACE FUNCTION private.enforce_chat_write_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $chat_write_rate_limit$
DECLARE
  v_user_id uuid := auth.uid();
  v_limit integer;
  v_key_hash text;
  v_allowed boolean;
BEGIN
  -- Service-role and trusted database maintenance writes are not end-user traffic.
  -- Anonymous clients remain blocked by the table grants and RLS policies.
  IF v_user_id IS NULL THEN
    IF current_setting('request.jwt.claim.role', true) = 'service_role'
       OR session_user IN ('postgres', 'supabase_admin') THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'CHAT_AUTH_REQUIRED';
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'team_messages' THEN v_limit := 30;
    WHEN 'incident_messages' THEN v_limit := 30;
    WHEN 'team_message_reactions' THEN v_limit := 60;
    WHEN 'team_message_reads' THEN v_limit := 120;
    ELSE RETURN NEW;
  END CASE;

  v_key_hash := pg_catalog.encode(
    extensions.digest(
      pg_catalog.convert_to(
        v_user_id::text || E'\n' || TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );

  v_allowed := public.consume_api_rate_limit(v_key_hash, v_limit, 60);
  IF NOT v_allowed THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'CHAT_RATE_LIMIT_EXCEEDED',
      DETAIL = 'Too many chat writes. Wait briefly before trying again.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$chat_write_rate_limit$;

REVOKE ALL ON FUNCTION private.enforce_chat_write_rate_limit()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS team_messages_write_rate_limit ON public.team_messages;
CREATE TRIGGER team_messages_write_rate_limit
  BEFORE INSERT OR UPDATE OR DELETE ON public.team_messages
  FOR EACH ROW EXECUTE FUNCTION private.enforce_chat_write_rate_limit();

DROP TRIGGER IF EXISTS incident_messages_write_rate_limit ON public.incident_messages;
CREATE TRIGGER incident_messages_write_rate_limit
  BEFORE INSERT ON public.incident_messages
  FOR EACH ROW EXECUTE FUNCTION private.enforce_chat_write_rate_limit();

DROP TRIGGER IF EXISTS team_message_reactions_write_rate_limit ON public.team_message_reactions;
CREATE TRIGGER team_message_reactions_write_rate_limit
  BEFORE INSERT OR DELETE ON public.team_message_reactions
  FOR EACH ROW EXECUTE FUNCTION private.enforce_chat_write_rate_limit();

DROP TRIGGER IF EXISTS team_message_reads_write_rate_limit ON public.team_message_reads;
CREATE TRIGGER team_message_reads_write_rate_limit
  BEFORE INSERT OR UPDATE ON public.team_message_reads
  FOR EACH ROW EXECUTE FUNCTION private.enforce_chat_write_rate_limit();

COMMIT;
