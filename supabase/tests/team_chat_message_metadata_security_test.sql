BEGIN;

INSERT INTO auth.users (id,email,email_confirmed_at) VALUES
  ('71000000-0000-0000-0000-000000000001','chat-owner-one@example.test',now()),
  ('71000000-0000-0000-0000-000000000002','chat-owner-two@example.test',now());
INSERT INTO public.teams(id,name,owner_id) VALUES
  ('72000000-0000-0000-0000-000000000001','Chat metadata team one','71000000-0000-0000-0000-000000000001'),
  ('72000000-0000-0000-0000-000000000002','Chat metadata team two','71000000-0000-0000-0000-000000000002');
INSERT INTO public.team_members(team_id,user_id,role)
VALUES ('72000000-0000-0000-0000-000000000002','71000000-0000-0000-0000-000000000001','member');

INSERT INTO public.team_messages(id,team_id,sender_id,body)
VALUES
  ('73000000-0000-0000-0000-000000000001','72000000-0000-0000-0000-000000000002','71000000-0000-0000-0000-000000000002','Parent in team two'),
  ('73000000-0000-0000-0000-000000000002','72000000-0000-0000-0000-000000000001','71000000-0000-0000-0000-000000000001','Parent in team one');

DO $column_grants$
BEGIN
  IF has_column_privilege('authenticated','public.team_messages','team_id','UPDATE')
     OR has_column_privilege('authenticated','public.team_messages','sender_id','UPDATE')
     OR has_column_privilege('authenticated','public.team_messages','created_at','UPDATE')
     OR has_column_privilege('authenticated','public.team_messages','reply_to_message_id','UPDATE')
     OR has_column_privilege('authenticated','public.team_messages','id','UPDATE') THEN
    RAISE EXCEPTION 'Authenticated users can mutate immutable Team Chat message identity fields';
  END IF;

  IF NOT has_column_privilege('authenticated','public.team_messages','body','UPDATE')
     OR NOT has_column_privilege('authenticated','public.team_messages','edited_at','UPDATE')
     OR NOT has_column_privilege('authenticated','public.team_messages','deleted_at','UPDATE')
     OR NOT has_column_privilege('authenticated','public.team_messages','pinned_at','UPDATE')
     OR NOT has_column_privilege('authenticated','public.team_messages','pinned_by','UPDATE') THEN
    RAISE EXCEPTION 'The supported Team Chat edit/delete/pin fields lost their update grants';
  END IF;

  IF has_column_privilege('authenticated','public.team_messages','created_at','INSERT')
     OR has_column_privilege('authenticated','public.team_messages','pinned_at','INSERT')
     OR has_column_privilege('authenticated','public.team_messages','pinned_by','INSERT') THEN
    RAISE EXCEPTION 'Authenticated users can forge server-managed Team Chat insert metadata';
  END IF;

  IF has_function_privilege('authenticated','private.validate_team_message_metadata()','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated can directly invoke the private metadata trigger function';
  END IF;
END
$column_grants$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','71000000-0000-0000-0000-000000000001',true);

DO $chat_metadata$
DECLARE
  v_message_id uuid;
  v_rejected boolean;
BEGIN
  -- A member of both teams cannot create a reply edge into the other team.
  v_rejected := false;
  BEGIN
    INSERT INTO public.team_messages(team_id,sender_id,body,reply_to_message_id)
    VALUES (
      '72000000-0000-0000-0000-000000000001',
      '71000000-0000-0000-0000-000000000001',
      'Cross-team reply attempt',
      '73000000-0000-0000-0000-000000000001'
    );
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Reply target must belong to the same team' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Cross-team reply target was accepted';
  END IF;

  INSERT INTO public.team_messages(team_id,sender_id,body,reply_to_message_id)
  VALUES (
    '72000000-0000-0000-0000-000000000001',
    '71000000-0000-0000-0000-000000000001',
    'Valid same-team reply',
    '73000000-0000-0000-0000-000000000002'
  )
  RETURNING id INTO v_message_id;

  -- The supported client edit remains available.
  UPDATE public.team_messages
  SET body='Edited message', edited_at=now()
  WHERE id=v_message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own-message edit was unexpectedly denied'; END IF;

  -- The UI pins only the authenticated sender's own message. Spoofing another
  -- actor must fail even though pinned_at/pinned_by are editable columns.
  v_rejected := false;
  BEGIN
    UPDATE public.team_messages
    SET pinned_at=now(), pinned_by='71000000-0000-0000-0000-000000000002'
    WHERE id=v_message_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Pinned actor must be the authenticated sender' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Pinned actor spoofing was accepted'; END IF;

  UPDATE public.team_messages
  SET pinned_at=now(), pinned_by='71000000-0000-0000-0000-000000000001'
  WHERE id=v_message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own-message pin was unexpectedly denied'; END IF;

  UPDATE public.team_messages
  SET pinned_at=NULL, pinned_by=NULL
  WHERE id=v_message_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Own-message unpin was unexpectedly denied'; END IF;

  -- RLS still prevents a member from editing another sender's message.
  UPDATE public.team_messages SET body='unauthorized edit'
  WHERE id='73000000-0000-0000-0000-000000000001';
  IF FOUND THEN RAISE EXCEPTION 'Cross-sender message edit bypassed RLS'; END IF;

  -- Column-level grants prevent changing team, sender, timestamp or reply edge.
  v_rejected := false;
  BEGIN
    UPDATE public.team_messages SET team_id='72000000-0000-0000-0000-000000000002'
    WHERE id=v_message_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Message workspace reassignment was accepted'; END IF;
END
$chat_metadata$;

RESET ROLE;

DO $chat_final_state$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.team_messages
    WHERE team_id='72000000-0000-0000-0000-000000000001'
      AND sender_id='71000000-0000-0000-0000-000000000001'
      AND body='Edited message'
      AND reply_to_message_id='73000000-0000-0000-0000-000000000002'
      AND pinned_at IS NULL AND pinned_by IS NULL
  ) THEN
    RAISE EXCEPTION 'Valid Team Chat edit/reply/pin/unpin final state is incorrect';
  END IF;
  IF (SELECT count(*) FROM public.team_messages WHERE body='Cross-team reply attempt') <> 0 THEN
    RAISE EXCEPTION 'Cross-team reply row survived';
  END IF;
END
$chat_final_state$;

ROLLBACK;
