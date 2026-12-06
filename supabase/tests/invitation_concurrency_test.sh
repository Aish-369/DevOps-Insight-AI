#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the disposable CI PostgreSQL service}"
WORK_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
mkdir -p "$WORK_DIR"
COORDINATOR_PID=""
COORDINATOR_KEY=""
COORDINATOR_LOG=""

cleanup() {
  if [[ -n "${COORDINATOR_PID:-}" ]]; then
    printf 'SELECT pg_advisory_unlock(%s);\n' "$COORDINATOR_KEY" >&9 2>/dev/null || true
    exec 9>&- 2>/dev/null || true
    kill "$COORDINATOR_PID" 2>/dev/null || true
    wait "$COORDINATOR_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

wait_for_sql_true() {
  local query="$1"
  local description="$2"
  local value
  for _ in $(seq 1 200); do
    value="$(psql -X "$DATABASE_URL" -Atq -v ON_ERROR_STOP=1 -c "$query")"
    if [[ "$value" == "t" || "$value" == "1" ]]; then
      return 0
    fi
    # Poll for an observable lock state; this is not used to establish ordering.
    sleep 0.05
  done
  echo "Timed out waiting for deterministic synchronization: $description" >&2
  psql -X "$DATABASE_URL" -c "SELECT pid,application_name,state,wait_event_type,wait_event,pg_blocking_pids(pid) FROM pg_stat_activity WHERE application_name LIKE 'pr45-%';" >&2
  return 1
}

wait_for_marker() {
  local log_file="$1"
  local marker="$2"
  for _ in $(seq 1 200); do
    if grep -q "$marker" "$log_file"; then return 0; fi
    sleep 0.05
  done
  cat "$log_file" >&2 || true
  echo "Timed out waiting for coordinator marker: $marker" >&2
  return 1
}

start_barrier() {
  local key="$1"
  local fifo="$WORK_DIR/pr45-barrier-$key.fifo"
  local log_file="$WORK_DIR/pr45-barrier-$key.log"
  rm -f "$fifo" "$log_file"
  mkfifo "$fifo"
  psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 <"$fifo" >"$log_file" 2>&1 &
  COORDINATOR_PID=$!
  exec 9>"$fifo"
  printf 'SELECT pg_advisory_lock(%s);\n\\echo BARRIER_HELD\n' "$key" >&9
  wait_for_marker "$log_file" "BARRIER_HELD"
  COORDINATOR_LOG="$log_file"
  COORDINATOR_KEY="$key"
}

release_barrier() {
  printf 'SELECT pg_advisory_unlock(%s);\n\\echo BARRIER_RELEASED\n' "$COORDINATOR_KEY" >&9
  wait_for_marker "$COORDINATOR_LOG" "BARRIER_RELEASED"
  exec 9>&-
  wait "$COORDINATOR_PID"
  COORDINATOR_PID=""
}

run_serialized_race() {
  local name="$1"
  local key="$2"
  local holder_user="$3"
  local holder_sql="$4"
  local waiter_user="$5"
  local waiter_sql="$6"
  local holder_app="pr45-${name}-holder"
  local waiter_app="pr45-${name}-waiter"
  local holder_log="$WORK_DIR/${name}-holder.log"
  local waiter_log="$WORK_DIR/${name}-waiter.log"

  start_barrier "$key"

  PGAPPNAME="$holder_app" psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 >"$holder_log" 2>&1 <<SQL &
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '$holder_user', true);
$holder_sql
-- The coordinator owns this advisory lock. Reaching this statement proves
-- the RPC returned while its row locks remain held by the open transaction.
SELECT pg_advisory_xact_lock($key);
COMMIT;
SQL
  local holder_pid=$!

  wait_for_sql_true "SELECT EXISTS (
    SELECT 1 FROM pg_stat_activity
    WHERE application_name='$holder_app'
      AND wait_event_type='Lock' AND wait_event='advisory'
  )" "$name holder acquired RPC locks and reached the transaction barrier"

  PGAPPNAME="$waiter_app" psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 >"$waiter_log" 2>&1 <<SQL &
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '$waiter_user', true);
$waiter_sql
COMMIT;
SQL
  local waiter_pid=$!

  wait_for_sql_true "SELECT EXISTS (
    SELECT 1 FROM pg_stat_activity a
    WHERE a.application_name='$waiter_app'
      AND a.wait_event_type='Lock'
      AND cardinality(pg_blocking_pids(a.pid)) > 0
  )" "$name second transaction is observably blocked by the first"

  release_barrier
  wait "$holder_pid"
  wait "$waiter_pid"
  echo "Observed and released lock wait: $name"
}

psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('40000000-0000-0000-0000-000000000001', 'race-owner@example.test', now()),
  ('40000000-0000-0000-0000-000000000002', 'race-accept-first@example.test', now()),
  ('40000000-0000-0000-0000-000000000003', 'race-revoke-first@example.test', now()),
  ('40000000-0000-0000-0000-000000000004', 'race-double-accept@example.test', now()),
  ('40000000-0000-0000-0000-000000000005', 'race-inviter-one@example.test', now()),
  ('40000000-0000-0000-0000-000000000006', 'race-invitee-one@example.test', now()),
  ('40000000-0000-0000-0000-000000000007', 'race-inviter-two@example.test', now()),
  ('40000000-0000-0000-0000-000000000008', 'race-invitee-two@example.test', now()),
  ('40000000-0000-0000-0000-000000000009', 'race-role-target@example.test', now());
INSERT INTO public.teams (id, name, owner_id)
VALUES ('41000000-0000-0000-0000-000000000001', 'Invitation race test', '40000000-0000-0000-0000-000000000001');
INSERT INTO public.team_members(team_id,user_id,role) VALUES
  ('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000005','admin'),
  ('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000007','admin'),
  ('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000009','member');
INSERT INTO public.team_invitations
  (id,team_id,email,role,invited_by,status,expires_at,token_hash)
VALUES
  ('42000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001','race-accept-first@example.test','member','40000000-0000-0000-0000-000000000001','pending',now()+interval '1 day',repeat('a',64)),
  ('42000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000001','race-revoke-first@example.test','member','40000000-0000-0000-0000-000000000001','pending',now()+interval '1 day',repeat('b',64)),
  ('42000000-0000-0000-0000-000000000003','41000000-0000-0000-0000-000000000001','race-double-accept@example.test','member','40000000-0000-0000-0000-000000000001','pending',now()+interval '1 day',repeat('c',64)),
  ('42000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000001','race-invitee-one@example.test','member','40000000-0000-0000-0000-000000000005','pending',now()+interval '1 day',repeat('d',64)),
  ('42000000-0000-0000-0000-000000000005','41000000-0000-0000-0000-000000000001','race-invitee-two@example.test','member','40000000-0000-0000-0000-000000000007','pending',now()+interval '1 day',repeat('e',64));
SQL

# Simultaneous accept + accept. The waiter is proven blocked on the invitation
# row; after the first commits it observes already_accepted and cannot duplicate.
run_serialized_race "double-accept" 981001 \
  "40000000-0000-0000-0000-000000000004" \
  "SELECT public.accept_team_invitation(repeat('c',64));" \
  "40000000-0000-0000-0000-000000000004" \
  "SELECT public.accept_team_invitation(repeat('c',64));"

# Acceptance wins the invitation lock; revocation waits and observes accepted.
run_serialized_race "accept-first" 981002 \
  "40000000-0000-0000-0000-000000000002" \
  "SELECT public.accept_team_invitation(repeat('a',64));" \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.revoke_team_invitation('41000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000001');"

# Revocation wins the invitation lock; acceptance waits and must not add member.
run_serialized_race "revoke-first" 981003 \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.revoke_team_invitation('41000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000002');" \
  "40000000-0000-0000-0000-000000000003" \
  "SELECT public.accept_team_invitation(repeat('b',64));"

# Acceptance locks the inviter's membership before owner removal. Removal waits,
# then commits after the acceptance. Acceptance is valid at its lock point.
run_serialized_race "accept-before-inviter-removal" 981004 \
  "40000000-0000-0000-0000-000000000006" \
  "SELECT public.accept_team_invitation(repeat('d',64));" \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.manage_team_member('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000005','remove',NULL);"

# Owner removal locks and deletes inviter first. Acceptance waits on that row,
# then rechecks current inviter membership and is rejected.
run_serialized_race "inviter-removal-before-accept" 981005 \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.manage_team_member('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000007','remove',NULL);" \
  "40000000-0000-0000-0000-000000000008" \
  "SELECT public.accept_team_invitation(repeat('e',64));"

# A role change and a removal against the same target serialize on the locked
# membership rows. Promotion commits first; the following removal observes the
# new role and removes the target. No stale-role authorization is used.
run_serialized_race "role-change-before-removal" 981006 \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.manage_team_member('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000009','set_role','admin');" \
  "40000000-0000-0000-0000-000000000001" \
  "SELECT public.manage_team_member('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000009','remove',NULL);"

psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $assert_races$
BEGIN
  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000001') <> 'accepted'
     OR NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Accept-first race did not end in accepted + membership';
  END IF;

  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000002') <> 'revoked'
     OR EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000003') THEN
    RAISE EXCEPTION 'CRITICAL: revoked invitation granted membership';
  END IF;

  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000003') <> 'accepted'
     OR (SELECT count(*) FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000004') <> 1 THEN
    RAISE EXCEPTION 'Simultaneous accepts created an invalid final state';
  END IF;

  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000004') <> 'accepted'
     OR NOT EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000006')
     OR EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000005') THEN
    RAISE EXCEPTION 'Acceptance-before-inviter-removal did not serialize correctly';
  END IF;

  IF (SELECT status FROM public.team_invitations WHERE id='42000000-0000-0000-0000-000000000005') <> 'pending'
     OR EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000008')
     OR EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000007') THEN
    RAISE EXCEPTION 'Inviter-removal-before-accept did not reject acceptance';
  END IF;

  IF EXISTS (SELECT 1 FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id='40000000-0000-0000-0000-000000000009') THEN
    RAISE EXCEPTION 'Role-change/removal race left the removed target in the team';
  END IF;

  IF (SELECT count(*) FROM public.team_audit_events
      WHERE team_id='41000000-0000-0000-0000-000000000001'
        AND event_type IN ('team.invitation.accepted','team.invitation.revoked','team.member.removed','team.member.role_changed')) < 7 THEN
    RAISE EXCEPTION 'Serialized state transitions are missing audit events';
  END IF;
END
$assert_races$;

DELETE FROM public.team_invitations WHERE team_id='41000000-0000-0000-0000-000000000001';
DELETE FROM public.team_members WHERE team_id='41000000-0000-0000-0000-000000000001' AND user_id <> '40000000-0000-0000-0000-000000000001';
DELETE FROM public.teams WHERE id='41000000-0000-0000-0000-000000000001';
DELETE FROM auth.users WHERE id::text LIKE '40000000-0000-0000-0000-00000000000%';
SQL

echo "Deterministic invitation and membership concurrency invariants passed."
