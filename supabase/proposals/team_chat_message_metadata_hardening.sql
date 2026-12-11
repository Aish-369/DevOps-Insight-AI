-- Restrict direct Team Chat message writes to the fields the client actually
-- edits. Identity/workspace/reply relationships are immutable after insert.
-- Pin attribution must match the authenticated sender, and reply targets must
-- belong to the same workspace.
BEGIN;

REVOKE INSERT, UPDATE ON TABLE public.team_messages
  FROM PUBLIC, anon, authenticated;
REVOKE INSERT (
  id, team_id, sender_id, body, created_at, reply_to_message_id,
  edited_at, deleted_at, pinned_at, pinned_by
) ON TABLE public.team_messages FROM authenticated;
REVOKE UPDATE (
  id, team_id, sender_id, body, created_at, reply_to_message_id,
  edited_at, deleted_at, pinned_at, pinned_by
) ON TABLE public.team_messages FROM authenticated;

GRANT INSERT (team_id, sender_id, body, reply_to_message_id)
  ON TABLE public.team_messages TO authenticated;
GRANT UPDATE (body, edited_at, deleted_at, pinned_at, pinned_by)
  ON TABLE public.team_messages TO authenticated;

CREATE OR REPLACE FUNCTION private.validate_team_message_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_parent_team_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id
    OR NEW.team_id IS DISTINCT FROM OLD.team_id
    OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.reply_to_message_id IS DISTINCT FROM OLD.reply_to_message_id
  ) THEN
    RAISE EXCEPTION 'Message identity and reply target are immutable';
  END IF;

  IF NEW.reply_to_message_id IS NOT NULL THEN
    SELECT parent.team_id
    INTO v_parent_team_id
    FROM public.team_messages AS parent
    WHERE parent.id = NEW.reply_to_message_id;

    IF NOT FOUND OR v_parent_team_id IS DISTINCT FROM NEW.team_id THEN
      RAISE EXCEPTION 'Reply target must belong to the same team';
    END IF;
  END IF;

  IF (NEW.pinned_at IS NULL) <> (NEW.pinned_by IS NULL) THEN
    RAISE EXCEPTION 'Pinned timestamp and actor must be set or cleared together';
  END IF;

  IF NEW.pinned_by IS NOT NULL
     AND (auth.uid() IS NULL OR NEW.pinned_by IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Pinned actor must be the authenticated sender';
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION private.validate_team_message_metadata() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.validate_team_message_metadata()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS team_messages_validate_metadata ON public.team_messages;
CREATE TRIGGER team_messages_validate_metadata
BEFORE INSERT OR UPDATE ON public.team_messages
FOR EACH ROW EXECUTE FUNCTION private.validate_team_message_metadata();

COMMIT;
