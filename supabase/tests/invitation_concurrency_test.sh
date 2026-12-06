#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the disposable CI PostgreSQL service}"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('40000000-0000-0000-0000-000000000001', 'race-owner@example.test', now()),
  ('40000000-0000-0000-0000-000000000002', 'race-accept-first@example.test', now()),
  ('40000000-0000-0000-0000-000000000003', 'race-revoke-first@example.test', now()),
  ('40000000-0000-0000-0000-000000000004', 'race-double-accept@example.test', now());
INSERT INTO public.teams (id, name, owner_id)
VALUES ('41000000-0000-0000-0000-000000000001', 'Invitation race test', '40000000-0000-0000-0000-000000000001');
INSERT INTO public.team_invitations
  (id, team_id, email, role, invited_by, status, expires_at, token_hash)
VALUES
  ('42000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', 'race-accept-first@example.test', 'member', '40000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('a',64)),
  ('42000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000001', 'race-revoke-first@example.test', 'member', '40000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('b',64)),
  ('42000000-0000-0000-0000-000000000003', '41000000-0000-0000-0000-000000000001', 'race-double-accept@example.test', 'member', '40000000-0000-0000-0000-000000000001', 'pending', now() + interval '1 day', repeat('c',64));

CREATE FUNCTION public.test_delay_race_membership_insert()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.user_id IN ('40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000004') THEN
    PERFORM pg_catalog.pg_sleep(1.5);
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER test_delay_race_membership_insert
BEFORE INSERT ON public.team_members
FOR EACH ROW EXECUTE FUNCTION public.test_delay_race_membership_insert();

CREATE FUNCTION public.test_delay_race_revocation()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'revoked' AND OLD.status = 'pending'
     AND OLD.id = '42000000-0000-0000-0000-000000000002' THEN
    PERFORM pg_catalog.pg_sleep(1.5);
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER test_delay_race_revocation
BEFORE UPDATE ON public.team_invitations
FOR EACH ROW EXECUTE FUNCTION public.test_delay_race_revocation();
SQL

# Race A: acceptance obtains the invitation row lock first. Revocation must
# wait, then observe accepted status. Membership and accepted state commit once.
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000002',true);
    SELECT public.accept_team_invitation(repeat('a',64));
    COMMIT;"
) >"$RUNNER_TEMP/invite-accept-first.log" 2>&1 &
accept_pid=$!
sleep 0.2
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',true);
    SELECT public.revoke_team_invitation('41000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000001');
    COMMIT;"
) >"$RUNNER_TEMP/invite-revoke-after-accept.log" 2>&1 &
revoke_pid=$!
wait "$accept_pid"
wait "$revoke_pid"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $assert_accept_wins$
BEGIN
  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000001') <> 'accepted'
     OR NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Accept-first race did not end in accepted + membership';
  END IF;
END
$assert_accept_wins$;
SQL

# Race C: two acceptance requests for the same invitation serialize.
# Both callers may receive success, but only one membership row may exist.
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000004',true);
    SELECT public.accept_team_invitation(repeat('c',64));
    COMMIT;"
) >"$RUNNER_TEMP/invite-double-accept-one.log" 2>&1 &
accept_one_pid=$!
sleep 0.2
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000004',true);
    SELECT public.accept_team_invitation(repeat('c',64));
    COMMIT;"
) >"$RUNNER_TEMP/invite-double-accept-two.log" 2>&1 &
accept_two_pid=$!
wait "$accept_one_pid"
wait "$accept_two_pid"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $assert_double_accept$
BEGIN
  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000003') <> 'accepted' THEN
    RAISE EXCEPTION 'Simultaneous accepts did not consume invitation';
  END IF;
  IF (SELECT count(*) FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000004') <> 1 THEN
    RAISE EXCEPTION 'Simultaneous accepts created duplicate membership';
  END IF;
END
$assert_double_accept$;
SQL

# Race B: revocation obtains the invitation row lock first. Acceptance must
# wait, observe revoked status, and never create a membership.
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',true);
    SELECT public.revoke_team_invitation('41000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000002');
    COMMIT;"
) >"$RUNNER_TEMP/invite-revoke-first.log" 2>&1 &
revoke_first_pid=$!
sleep 0.2
(
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000003',true);
    SELECT public.accept_team_invitation(repeat('b',64));
    COMMIT;"
) >"$RUNNER_TEMP/invite-accept-after-revoke.log" 2>&1 &
accept_after_revoke_pid=$!
wait "$revoke_first_pid"
wait "$accept_after_revoke_pid"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $assert_revoke_wins$
BEGIN
  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000002') <> 'revoked' THEN
    RAISE EXCEPTION 'Revoke-first race did not preserve revoked state';
  END IF;
  IF EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000003') THEN
    RAISE EXCEPTION 'CRITICAL: revoked invitation granted membership under concurrency';
  END IF;
END
$assert_revoke_wins$;

DROP TRIGGER test_delay_race_membership_insert ON public.team_members;
DROP TRIGGER test_delay_race_revocation ON public.team_invitations;
DROP FUNCTION public.test_delay_race_membership_insert();
DROP FUNCTION public.test_delay_race_revocation();
SQL

echo "Invitation accept/revoke concurrency invariants passed."
