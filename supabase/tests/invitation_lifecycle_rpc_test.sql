BEGIN;

DO $rpc_grants$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.create_team_invitation(uuid,text,text,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.accept_team_invitation(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.revoke_team_invitation(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.create_team_invitation_impl(uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.accept_team_invitation_impl(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'private.revoke_team_invitation_impl(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.create_team_invitation(uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.accept_team_invitation(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.revoke_team_invitation(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.create_team_invitation(uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.accept_team_invitation(text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.revoke_team_invitation(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.create_team_invitation_impl(uuid,text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.accept_team_invitation_impl(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.revoke_team_invitation_impl(uuid,uuid)', 'EXECUTE')
     OR (SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.create_team_invitation(uuid,text,text,text)'::regprocedure)
     OR (SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.accept_team_invitation(text)'::regprocedure)
     OR (SELECT NOT prosecdef FROM pg_proc WHERE oid = 'public.revoke_team_invitation(uuid,uuid)'::regprocedure)
     OR (SELECT proowner::regrole::text <> 'postgres' FROM pg_proc WHERE oid = 'public.accept_team_invitation(text)'::regprocedure)
     OR (SELECT NOT (proconfig @> ARRAY['search_path=""']) FROM pg_proc WHERE oid = 'public.accept_team_invitation(text)'::regprocedure)
  THEN
    RAISE EXCEPTION 'Invitation RPC execution grants are not least-privilege';
  END IF;
END
$rpc_grants$;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('30000000-0000-0000-0000-000000000001', 'owner-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000002', 'admin-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000003', 'valid-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000004', 'expired-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000005', 'revoked-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000006', 'accepted-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000007', 'different-account@example.test', now()),
  ('30000000-0000-0000-0000-000000000008', 'unverified-invite-test@example.test', NULL),
  ('30000000-0000-0000-0000-000000000009', 'escalation-invite-test@example.test', now()),
  ('30000000-0000-0000-0000-000000000010', 'rollback-invite-test@example.test', now());

INSERT INTO public.teams (id, name, owner_id) VALUES
  ('31000000-0000-0000-0000-000000000001', 'Invitation lifecycle test', '30000000-0000-0000-0000-000000000001');

INSERT INTO public.team_members (team_id, user_id, role) VALUES
  ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'admin');

INSERT INTO public.team_invitations
  (id, team_id, email, role, invited_by, status, expires_at, token_hash, accepted_at, revoked_at)
VALUES
  ('32000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'valid-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('1',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000001', 'expired-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() - interval '1 minute', repeat('2',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000001', 'revoked-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'revoked', now() + interval '1 day', repeat('3',64), NULL, now()),
  ('32000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'accepted-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'accepted', now() + interval '1 day', repeat('4',64), now(), NULL),
  ('32000000-0000-0000-0000-000000000005', '31000000-0000-0000-0000-000000000001', 'wrong-email@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('5',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000006', '31000000-0000-0000-0000-000000000001', 'unverified-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('6',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000007', '31000000-0000-0000-0000-000000000001', 'escalation-invite-test@example.test', 'admin', '30000000-0000-0000-0000-000000000002', 'pending', now() + interval '1 day', repeat('7',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000008', '31000000-0000-0000-0000-000000000001', 'rollback-invite-test@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('8',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000009', '31000000-0000-0000-0000-000000000001', 'owner-admin-pending@example.test', 'admin', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('9',64), NULL, NULL),
  ('32000000-0000-0000-0000-000000000010', '31000000-0000-0000-0000-000000000001', 'owner-member-pending@example.test', 'member', '30000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('a',64), NULL, NULL);

INSERT INTO public.team_members(team_id, user_id, role)
VALUES ('31000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000006', 'member');


-- Creation derives invited_by from auth.uid() and enforces the live inviter role.
DO $create_authorization$
DECLARE result jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
  result := public.create_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    'new-admin-invite@example.test', 'admin', repeat('9',64)
  );
  IF result->>'ok' <> 'true' THEN RAISE EXCEPTION 'Owner admin invitation failed: %', result; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.team_invitations
    WHERE id = (result->>'invitation_id')::uuid
      AND invited_by = '30000000-0000-0000-0000-000000000001'
      AND role = 'admin'
      AND expires_at BETWEEN now() + interval '6 days 23 hours' AND now() + interval '7 days 1 hour'
  ) THEN RAISE EXCEPTION 'Invitation creator, role or server expiry was not derived correctly'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', true);
  result := public.create_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    'new-member-invite@example.test', 'member', repeat('a',64)
  );
  IF result->>'ok' <> 'true' THEN RAISE EXCEPTION 'Admin member invitation failed: %', result; END IF;
  result := public.create_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    'admin-escalation@example.test', 'admin', repeat('b',64)
  );
  IF result->>'code' <> 'ROLE_ESCALATION_DENIED' THEN RAISE EXCEPTION 'Admin role escalation was not rejected: %', result; END IF;

  PERFORM set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000003', true);
  result := public.create_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    'member-cannot-invite@example.test', 'member', repeat('c',64)
  );
  IF result->>'code' <> 'TEAM_ACCESS_DENIED' THEN RAISE EXCEPTION 'Member invitation creation was not rejected: %', result; END IF;
END
$create_authorization$;

-- Valid acceptance creates exactly one membership and consumes the invitation.
SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000003', true);
DO $valid_accept$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('1',64));
  IF result->>'ok' <> 'true' OR result->>'role' <> 'member' THEN
    RAISE EXCEPTION 'Valid acceptance failed: %', result;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id='31000000-0000-0000-0000-000000000001' AND user_id='30000000-0000-0000-0000-000000000003' AND role='member') THEN
    RAISE EXCEPTION 'Valid acceptance did not create membership';
  END IF;
  result := public.accept_team_invitation(repeat('1',64));
  IF result->>'ok' <> 'true' OR result->>'already_accepted' <> 'true' THEN
    RAISE EXCEPTION 'Repeated acceptance was not idempotent: %', result;
  END IF;
END
$valid_accept$;

-- Expired invitation is transitioned to expired and never creates membership.
SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000004', true);
DO $expired_accept$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('2',64));
  IF result->>'code' <> 'INVITATION_EXPIRED' THEN RAISE EXCEPTION 'Expected expiry rejection: %', result; END IF;
  IF (SELECT status FROM public.team_invitations WHERE id='32000000-0000-0000-0000-000000000002') <> 'expired' THEN RAISE EXCEPTION 'Expired status not persisted'; END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000004') THEN RAISE EXCEPTION 'Expired invitation granted membership'; END IF;
END
$expired_accept$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000005', true);
DO $revoked_accept$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('3',64));
  IF result->>'code' <> 'INVITATION_NOT_PENDING' THEN RAISE EXCEPTION 'Revoked invitation was not rejected: %', result; END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000005') THEN RAISE EXCEPTION 'Revoked invitation granted membership'; END IF;
END
$revoked_accept$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000006', true);
DO $accepted_retry$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('4',64));
  IF result->>'ok' <> 'true' OR result->>'already_accepted' <> 'true' THEN RAISE EXCEPTION 'Accepted retry failed: %', result; END IF;
END
$accepted_retry$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000003', true);
DO $invalid_token$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation('not-a-hash');
  IF result->>'code' <> 'INVALID_TOKEN' THEN RAISE EXCEPTION 'Invalid token was not rejected: %', result; END IF;
END
$invalid_token$;

DO $unknown_token$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('f',64));
  IF result->>'code' <> 'INVITATION_NOT_FOUND' THEN
    RAISE EXCEPTION 'Unknown well-formed token was not rejected: %', result;
  END IF;
END
$unknown_token$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000007', true);
DO $email_mismatch$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('5',64));
  IF result->>'code' <> 'INVITATION_EMAIL_MISMATCH' THEN RAISE EXCEPTION 'Email mismatch was not rejected: %', result; END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000007') THEN RAISE EXCEPTION 'Email mismatch granted membership'; END IF;
END
$email_mismatch$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000008', true);
DO $unverified_email$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('6',64));
  IF result->>'code' <> 'VERIFIED_EMAIL_REQUIRED' THEN RAISE EXCEPTION 'Unverified email was not rejected: %', result; END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000008') THEN RAISE EXCEPTION 'Unverified email granted membership'; END IF;
END
$unverified_email$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', true);
DO $cross_workspace_revoke$
DECLARE result jsonb;
BEGIN
  result := public.revoke_team_invitation('31000000-0000-0000-0000-000000000099', '32000000-0000-0000-0000-000000000008');
  IF result->>'code' <> 'INVITATION_NOT_FOUND' THEN RAISE EXCEPTION 'Cross-workspace revoke was not rejected: %', result; END IF;
END
$cross_workspace_revoke$;

-- Admins may revoke member invitations but cannot manage owner-created admin invitations.
SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000002', true);
DO $admin_invitation_revoke$
DECLARE result jsonb;
BEGIN
  result := public.revoke_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    '32000000-0000-0000-0000-000000000009'
  );
  IF result->>'code' <> 'ROLE_ESCALATION_DENIED' THEN
    RAISE EXCEPTION 'Admin revoked an administrator invitation: %', result;
  END IF;
  IF (SELECT status FROM public.team_invitations WHERE id='32000000-0000-0000-0000-000000000009') <> 'pending' THEN
    RAISE EXCEPTION 'Denied admin revocation changed invitation state';
  END IF;

  result := public.revoke_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    '32000000-0000-0000-0000-000000000010'
  );
  IF result->>'ok' <> 'true' THEN
    RAISE EXCEPTION 'Admin could not revoke a member invitation: %', result;
  END IF;
END
$admin_invitation_revoke$;

-- The owner retains authority to revoke an administrator invitation.
SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000001', true);
DO $owner_admin_invitation_revoke$
DECLARE result jsonb;
BEGIN
  result := public.revoke_team_invitation(
    '31000000-0000-0000-0000-000000000001',
    '32000000-0000-0000-0000-000000000009'
  );
  IF result->>'ok' <> 'true' THEN
    RAISE EXCEPTION 'Owner could not revoke an administrator invitation: %', result;
  END IF;
END
$owner_admin_invitation_revoke$;

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000009', true);
DO $role_escalation$
DECLARE result jsonb;
BEGIN
  result := public.accept_team_invitation(repeat('7',64));
  IF result->>'code' <> 'INVITATION_ROLE_INVALID' THEN RAISE EXCEPTION 'Admin-created admin invitation was not rejected: %', result; END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000009') THEN RAISE EXCEPTION 'Escalation invitation granted membership'; END IF;
END
$role_escalation$;

-- Force membership insertion failure and prove the invitation remains pending.
CREATE OR REPLACE FUNCTION public.test_reject_invitation_member_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.user_id = '30000000-0000-0000-0000-000000000010' THEN
    RAISE EXCEPTION 'injected membership insert failure';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER test_reject_invitation_member_insert
BEFORE INSERT ON public.team_members
FOR EACH ROW EXECUTE FUNCTION public.test_reject_invitation_member_insert();

SELECT set_config('request.jwt.claim.sub', '30000000-0000-0000-0000-000000000010', true);
DO $membership_rollback$
DECLARE result jsonb;
BEGIN
  BEGIN
    result := public.accept_team_invitation(repeat('8',64));
    RAISE EXCEPTION 'Injected membership failure did not occur';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'Injected membership failure did not occur' THEN RAISE; END IF;
  END;
  IF (SELECT status FROM public.team_invitations WHERE id='32000000-0000-0000-0000-000000000008') <> 'pending' THEN
    RAISE EXCEPTION 'Invitation state was not rolled back after membership insert failure';
  END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE user_id='30000000-0000-0000-0000-000000000010') THEN
    RAISE EXCEPTION 'Membership survived failed acceptance';
  END IF;
END
$membership_rollback$;

ROLLBACK;
