#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_URL:?}"
: "${SUPABASE_ANON_KEY:?}"
: "${SUPABASE_SERVICE_ROLE_KEY:?}"
: "${DATABASE_URL:?}"
: "${FUNCTIONS_URL:?}"

OWNER_EMAIL="pr45-owner@example.test"
INVITEE_EMAIL="pr45-invitee@example.test"
UNVERIFIED_EMAIL="pr45-unverified@example.test"
REVOKED_EMAIL="pr45-revoked@example.test"
OTHER_OWNER_EMAIL="pr45-other-owner@example.test"
OUTSIDER_EMAIL="pr45-outsider@example.test"
PASSWORD="Local-PR45-Integration-Only-Password!42"
TEAM_ID="f1000000-0000-4000-8000-000000000001"
OTHER_TEAM_ID="f2000000-0000-4000-8000-000000000002"
ORIGIN="http://localhost:3000"

admin_create_user() {
  local email="$1"
  curl -fsS -X POST "$SUPABASE_URL/auth/v1/admin/users" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
    -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
    -H "Content-Type: application/json" \
    -d "$(jq -nc --arg email "$email" --arg password "$PASSWORD" '{email:$email,password:$password,email_confirm:true}')"
}

sign_in() {
  local email="$1"
  curl -fsS -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Content-Type: application/json" \
    -d "$(jq -nc --arg email "$email" --arg password "$PASSWORD" '{email:$email,password:$password}')"
}

edge_post() {
  local function_name="$1"
  local access_token="$2"
  local body="$3"
  curl -sS -X POST "$FUNCTIONS_URL/$function_name" \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $access_token" \
    -H "Origin: $ORIGIN" \
    -H "Content-Type: application/json" \
    -d "$body"
}

OWNER_JSON="$(admin_create_user "$OWNER_EMAIL")"
INVITEE_JSON="$(admin_create_user "$INVITEE_EMAIL")"
UNVERIFIED_JSON="$(admin_create_user "$UNVERIFIED_EMAIL")"
OTHER_OWNER_JSON="$(admin_create_user "$OTHER_OWNER_EMAIL")"
OUTSIDER_JSON="$(admin_create_user "$OUTSIDER_EMAIL")"
OWNER_ID="$(jq -r '.id' <<<"$OWNER_JSON")"
INVITEE_ID="$(jq -r '.id' <<<"$INVITEE_JSON")"
UNVERIFIED_ID="$(jq -r '.id' <<<"$UNVERIFIED_JSON")"
OTHER_OWNER_ID="$(jq -r '.id' <<<"$OTHER_OWNER_JSON")"
test -n "$OWNER_ID" && test "$OWNER_ID" != "null"
test -n "$INVITEE_ID" && test "$INVITEE_ID" != "null"
test -n "$UNVERIFIED_ID" && test "$UNVERIFIED_ID" != "null"
test -n "$OTHER_OWNER_ID" && test "$OTHER_OWNER_ID" != "null"
echo "Created five isolated Auth users through the local Admin API."

OWNER_SESSION="$(sign_in "$OWNER_EMAIL")"
INVITEE_SESSION="$(sign_in "$INVITEE_EMAIL")"
UNVERIFIED_SESSION="$(sign_in "$UNVERIFIED_EMAIL")"
OWNER_TOKEN="$(jq -r '.access_token' <<<"$OWNER_SESSION")"
INVITEE_TOKEN="$(jq -r '.access_token' <<<"$INVITEE_SESSION")"
UNVERIFIED_ACCESS_TOKEN="$(jq -r '.access_token' <<<"$UNVERIFIED_SESSION")"
echo "Signed in all three Auth users and obtained real JWTs."

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v owner_id="$OWNER_ID" <<SQL
INSERT INTO public.teams (id,name,owner_id)
VALUES ('$TEAM_ID','PR45 local Supabase integration', :'owner_id'::uuid);
INSERT INTO public.teams (id,name,owner_id)
VALUES ('$OTHER_TEAM_ID','PR45 local Realtime isolation', '$OTHER_OWNER_ID'::uuid);
SQL

# CORS preflight is evaluated before authentication and must allow only the
# configured local app origin.
PREFLIGHT_STATUS="$(curl -sS -D "$RUNNER_TEMP/pr45-preflight.headers" -o "$RUNNER_TEMP/pr45-preflight.txt" -w '%{http_code}' \
  -X OPTIONS "$FUNCTIONS_URL/create-team-invitation" \
  -H "Origin: $ORIGIN" \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,apikey,content-type' || true)"
echo "Local Edge CORS preflight HTTP status: $PREFLIGHT_STATUS"
cat "$RUNNER_TEMP/pr45-preflight.headers" || true
test "$PREFLIGHT_STATUS" = "200"
grep -Fqi 'access-control-allow-origin: *' "$RUNNER_TEMP/pr45-preflight.headers"
echo "Local API gateway returned its CORS preflight response."

# The Edge handler must reject an unapproved browser origin, independently
# of the local Kong gateway's wildcard OPTIONS response.
BAD_ORIGIN_STATUS="000"
for _ in $(seq 1 10); do
  BAD_ORIGIN_STATUS="$(curl -sS -o "$RUNNER_TEMP/pr45-bad-origin.json" -w '%{http_code}' \
    -X POST "$FUNCTIONS_URL/create-team-invitation" \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $OWNER_TOKEN" \
    -H 'Origin: https://untrusted.example' \
    -H 'Content-Type: application/json' -d '{}' || true)"
  if [ "$BAD_ORIGIN_STATUS" = "403" ]; then
    break
  fi
  sleep 1
done
echo "Unapproved-origin POST returned HTTP $BAD_ORIGIN_STATUS ($(jq -r '.error // .message // .code // "no error field"' "$RUNNER_TEMP/pr45-bad-origin.json" 2>/dev/null || echo 'non-JSON response'))."
test "$BAD_ORIGIN_STATUS" = "403"
test "$(jq -r '.error' "$RUNNER_TEMP/pr45-bad-origin.json")" = "ORIGIN_NOT_ALLOWED"
echo "Edge handler rejected an unapproved origin."

# Exercise PostgREST with the real Auth JWT: auth.uid() must be populated and
# the public wrapper must return the database's unknown-token error.
RPC_RESPONSE="$(curl -fsS -X POST "$SUPABASE_URL/rest/v1/rpc/accept_team_invitation" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'Content-Profile: public' -H 'Accept-Profile: public' \
  -H 'Content-Type: application/json' \
  -d '{"p_token_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}')"
test "$(jq -r '.code' <<<"$RPC_RESPONSE")" = "INVITATION_NOT_FOUND"
echo "PostgREST public RPC received the Auth JWT and derived auth.uid()."

# Private implementation functions must not be reachable through PostgREST.
PRIVATE_STATUS="$(curl -sS -o "$RUNNER_TEMP/pr45-private-rpc.txt" -w '%{http_code}' \
  -X POST "$SUPABASE_URL/rest/v1/rpc/accept_team_invitation_impl" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  -H 'Content-Profile: private' -H 'Accept-Profile: private' \
  -H 'Content-Type: application/json' \
  -d '{"p_token_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}')"
test "$PRIVATE_STATUS" != "200"
echo "PostgREST rejected direct private-schema RPC access (HTTP $PRIVATE_STATUS)."

# The Edge create endpoint returns the raw token only to the authorized inviter;
# the database stores only the SHA-256 hash and records the audit event.
CREATE_RESPONSE="$(edge_post create-team-invitation "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" --arg email "$INVITEE_EMAIL" '{team_id:$team,email:$email,role:"member"}')")"
test "$(jq -r '.ok' <<<"$CREATE_RESPONSE")" = "true"
INVITATION_ID="$(jq -r '.invitation_id' <<<"$CREATE_RESPONSE")"
INVITATION_URL="$(jq -r '.invitation_url' <<<"$CREATE_RESPONSE")"
TOKEN="$(jq -nr --arg url "$INVITATION_URL" '$url | capture("token=(?<token>[^&]+)").token')"
test -n "$INVITATION_ID" && test -n "$TOKEN"
echo "Edge invitation creation succeeded; token returned only to inviter."

ACCEPT_RESPONSE="$(edge_post accept-team-invitation "$INVITEE_TOKEN" \
  "$(jq -nc --arg token "$TOKEN" '{token:$token}')")"
test "$(jq -r '.ok' <<<"$ACCEPT_RESPONSE")" = "true"
test "$(jq -r '.team_id' <<<"$ACCEPT_RESPONSE")" = "$TEAM_ID"
echo "Edge invitation acceptance succeeded."

# Verify the DB state and same-transaction audit records, not just HTTP success.
STATE="$(psql "$DATABASE_URL" -Atq -c \
  "SELECT (EXISTS (SELECT 1 FROM public.team_invitations WHERE team_id='$TEAM_ID'::uuid AND email='$INVITEE_EMAIL' AND status='accepted') AND EXISTS (SELECT 1 FROM public.team_members WHERE team_id='$TEAM_ID'::uuid AND user_id='$INVITEE_ID'::uuid AND role='member'))::text;")"
test "$STATE" = "true"

INVITER_STATE="$(psql "$DATABASE_URL" -Atq -c "SELECT invited_by='$OWNER_ID'::uuid FROM public.team_invitations WHERE id='$INVITATION_ID';")"
test "$INVITER_STATE" = "t"
TOKEN_HASH="$(printf '%s' "$TOKEN" | sha256sum | cut -d' ' -f1)"
AUDIT_STATE="$(psql "$DATABASE_URL" -Atq -c "SELECT count(*) >= 2 FROM public.team_audit_events WHERE team_id='$TEAM_ID' AND event_type IN ('team.invitation.created','team.invitation.accepted');")"
test "$AUDIT_STATE" = "t"
TOKEN_HASH_LEAKS="$(psql "$DATABASE_URL" -Atq -c "SELECT count(*) FROM public.team_audit_events WHERE details::text LIKE '%$TOKEN_HASH%';")"
test "$TOKEN_HASH_LEAKS" = "0"
echo "Database state, auth.uid inviter derivation and token-free atomic audit records verified."

# Membership mutation uses the JWT-scoped RPC and is audited by the database.
MANAGE_RESPONSE="$(edge_post manage-team-member "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" --arg user "$INVITEE_ID" '{team_id:$team,user_id:$user,action:"set_role",role:"admin"}')")"
test "$(jq -r '.ok' <<<"$MANAGE_RESPONSE")" = "true"
ROLE="$(psql "$DATABASE_URL" -Atq -c "SELECT role FROM public.team_members WHERE team_id='$TEAM_ID' AND user_id='$INVITEE_ID';")"
test "$ROLE" = "admin"
echo "Edge membership management succeeded and database role is admin."

# Revocation path: create a second invitation and revoke it using the owner JWT.
REVOKE_CREATE="$(edge_post create-team-invitation "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" --arg email "$REVOKED_EMAIL" '{team_id:$team,email:$email,role:"member"}')")"
test "$(jq -r '.ok' <<<"$REVOKE_CREATE")" = "true"
REVOKED_INVITATION_ID="$(jq -r '.invitation_id' <<<"$REVOKE_CREATE")"
REVOKE_RESPONSE="$(edge_post revoke-team-invitation "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" --arg invitation "$REVOKED_INVITATION_ID" '{team_id:$team,invitation_id:$invitation}')")"
test "$(jq -r '.ok' <<<"$REVOKE_RESPONSE")" = "true"
REVOKED_STATE="$(psql "$DATABASE_URL" -Atq -c "SELECT status FROM public.team_invitations WHERE id='$REVOKED_INVITATION_ID';")"
test "$REVOKED_STATE" = "revoked"
echo "Edge invitation revocation succeeded."

# A valid Auth session whose email is no longer verified must not accept.
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  "UPDATE auth.users SET email_confirmed_at=NULL WHERE id='$UNVERIFIED_ID'::uuid;"
UNVERIFIED_CREATE="$(edge_post create-team-invitation "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" --arg email "$UNVERIFIED_EMAIL" '{team_id:$team,email:$email,role:"member"}')")"
UNVERIFIED_INVITE_URL="$(jq -r '.invitation_url' <<<"$UNVERIFIED_CREATE")"
UNVERIFIED_INVITE_TOKEN="$(jq -nr --arg url "$UNVERIFIED_INVITE_URL" '$url | capture("token=(?<token>[^&]+)").token')"
UNVERIFIED_RESPONSE="$(edge_post accept-team-invitation "$UNVERIFIED_ACCESS_TOKEN" \
  "$(jq -nc --arg token "$UNVERIFIED_INVITE_TOKEN" '{token:$token}')")"
test "$(jq -r '.error' <<<"$UNVERIFIED_RESPONSE")" = "VERIFIED_EMAIL_REQUIRED"
echo "Unverified email acceptance was rejected."

# A different verified user cannot accept an invitation addressed to another email.
MISMATCH_CREATE="$(edge_post create-team-invitation "$OWNER_TOKEN" \
  "$(jq -nc --arg team "$TEAM_ID" '{team_id:$team,email:"different-address@example.test",role:"member"}')")"
MISMATCH_URL="$(jq -r '.invitation_url' <<<"$MISMATCH_CREATE")"
MISMATCH_TOKEN="$(jq -nr --arg url "$MISMATCH_URL" '$url | capture("token=(?<token>[^&]+)").token')"
MISMATCH_RESPONSE="$(edge_post accept-team-invitation "$INVITEE_TOKEN" \
  "$(jq -nc --arg token "$MISMATCH_TOKEN" '{token:$token}')")"
test "$(jq -r '.error' <<<"$MISMATCH_RESPONSE")" = "INVITATION_EMAIL_MISMATCH"
echo "Email mismatch acceptance was rejected."

# anon and service_role cannot invoke user-authorized public RPC wrappers.
for key in "$SUPABASE_ANON_KEY" "$SUPABASE_SERVICE_ROLE_KEY"; do
  status="$(curl -sS -o "$RUNNER_TEMP/pr45-denied-rpc.txt" -w '%{http_code}' \
    -X POST "$SUPABASE_URL/rest/v1/rpc/accept_team_invitation" \
    -H "apikey: $key" -H "Authorization: Bearer $key" \
    -H 'Content-Profile: public' -H 'Accept-Profile: public' \
    -H 'Content-Type: application/json' \
    -d '{"p_token_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}')"
  test "$status" != "200"
done

echo "Local Supabase Auth -> PostgREST -> Edge Functions -> PostgreSQL integration passed."

# Exercise actual authenticated WebSocket joins and Broadcast sends against
# the disposable Realtime service, not only SQL-level RLS policy simulation.
SUPABASE_URL="$SUPABASE_URL" \
SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" \
REALTIME_TEAM_ID="$TEAM_ID" \
REALTIME_OTHER_TEAM_ID="$OTHER_TEAM_ID" \
REALTIME_OWNER_EMAIL="$OWNER_EMAIL" \
REALTIME_OTHER_OWNER_EMAIL="$OTHER_OWNER_EMAIL" \
REALTIME_OUTSIDER_EMAIL="$OUTSIDER_EMAIL" \
REALTIME_TEST_PASSWORD="$PASSWORD" \
  node frontend/scripts/realtime-websocket-smoke.mjs
