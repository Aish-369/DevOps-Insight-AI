# PR #45 — Database security remediation and evidence

Review date: 2026-12-06  
Production Supabase project (read-only only): `mtrmvvtobbbjusiteyvp`  
Target PR: #45 — `review/database-hardening-and-index-coverage`

## 1. Scope and safety boundary

All application/database remediation commits described here target the feature branch. The connected Supabase project was queried only with read-only catalog/metadata SELECTs. No production DDL, DML, migration, fixture, Edge Function deployment, webhook replay, secret change or Auth configuration change was performed.

GitHub Actions PostgreSQL 17.11 and the isolated local Supabase stack are the only write/test environments.

### Historical control-plane deviation — already reverted

One GitHub file-creation call omitted its branch argument. GitHub created commit `9186c2094337fc4b580849005aafb3a1edae93ba` on `main`, parent `f0a1d05808448aa115384faf131e8625ef4b6256`, adding only `.github/workflows/supabase-local-stack-security-ci.yml`. This was unintended and violated the branch-only constraint. The workflow file was subsequently removed by the normal revert commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e` on `main`. The path is absent from current `main`; no reset or force-push occurred, and both historical commits remain visible. The net tree change from this incident is reverted. This remains a documented process deviation, not an outstanding cleanup action.

### Current branch divergence

As of 2026-12-06, PR #45 head `4879026c8717586a627089d2bd2d49ed41420d36` is **160 commits ahead and 19 commits behind** current `main`, with merge base `f0a1d05808448aa115384faf131e8625ef4b6256`. The 19 main-side commits include PR #42 callback-resume test coverage and PR #48 GitHub API rate-limit handling. Their net file changes are:

- `frontend/e2e/auth-smoke.spec.ts`
- `frontend/scripts/test-foundation-utils.mjs`
- `supabase/functions/_shared/github.ts`
- `supabase/functions/_shared/http.ts`
- `supabase/functions/tests/github_rate_limit_test.ts`

PR #45 has not been rebased or merged with `main`. These upstream changes must be reviewed and reconciled before any merge decision; do not rewrite the shared branch history.

## 2. Repository and hosted migration history

Repository migration inventory:

- `20261112100118_create_team_workspace_foundation.sql`
- `20261125111227_secure_workspace_data_plane.sql`
- `20261125111400_index_phase3_foreign_keys.sql`
- `20261125111523_restrict_sensitive_workspace_columns.sql`
- `20261125111715_deny_client_access_to_internal_tables.sql`
- `20261125112000_reliable_event_delivery.sql` — intentionally empty placeholder; it records that the canonical SQL is versioned as `20261125134153`
- `20261125134153_reliable_event_delivery.sql`
- `20261125134241_index_workflow_run_attempts_fk.sql`
- `20261204122241_enable_rls_private_api_rate_limits.sql`
- `20261204134008_create_realtime_incident_chat.sql`
- `20261204140926_allow_owner_to_select_new_workspace.sql`
- `20261204153000_create_workspace_team_chat.sql`
- `20261205120000_team_chat_collaboration_features.sql`
- `20261206104149_team_invitation_and_fk_index_hardening.sql`
- `20261206110658_private_rpc_privilege_audit_hardening.sql`
- `20261206113053_team_chat_message_metadata_hardening.sql`
- `20261206113442_private_function_default_privileges.sql`
- `20261206114350_public_function_default_privileges_hardening.sql`

Read-only hosted migration inventory:

- Hosted `20261205090540_create_workspace_team_chat` corresponds by name to repository `20261204153000_create_workspace_team_chat.sql`.
- Hosted `20261205101946_team_chat_collaboration_features` corresponds by name to repository `20261205120000_team_chat_collaboration_features.sql`.
- Hosted history contains canonical `20261125134153_reliable_event_delivery`; it does not contain the repository's intentionally empty `20261125112000` placeholder.
- Hosted history does not contain the five new 2026-12-06 migrations.

The hosted migration API exposes version/name metadata, not the original SQL bodies. Read-only catalog inspection found the expected Team Chat tables, columns, constraints, indexes, policies and Realtime publication objects, but that cannot prove byte-for-byte equivalence with unavailable hosted SQL.

Safe decision: preserve all historical files and hosted history. Do not rename/delete/rewrite historical migrations, fabricate migration-history rows, reset production, or run `supabase db push` against production. The two timestamp mismatches remain a deployment/reconciliation blocker. The empty 20261125112000 placeholder may be recorded as an empty migration if later applied; it must not be mistaken for the canonical 20261125134153 DDL.

## 3. CLI-generated forward migrations

All five timestamped files were created by the pinned Supabase CLI workflow using `supabase migration new`. The timestamp is CLI-generated; SQL content is copied from the reviewed, version-controlled proposal. The CLI was not linked to a hosted project.

| Migration | CLI generation evidence | Content |
|---|---|---|
| `20261206104149_team_invitation_and_fk_index_hardening.sql` | Actions run `47639806423` | Seven FK indexes and invitation/member transactional RPCs |
| `20261206110658_private_rpc_privilege_audit_hardening.sql` | Actions run `47642031819`; the CLI created and committed the file, then that run failed because the CI workflows did not yet expose `workflow_dispatch`; the dispatch triggers were subsequently added and the final CI runs passed | Private RPC privilege boundary, DB rate limiting and atomic audit |
| `20261206113053_team_chat_message_metadata_hardening.sql` | Actions run `47644184362` | Team Chat column grants and metadata validation trigger |
| `20261206113442_private_function_default_privileges.sql` | Actions run `47644526812` | Default-deny function EXECUTE for future postgres functions; revoke private schema USAGE from anon/service_role |
| `20261206114350_public_function_default_privileges_hardening.sql` | Actions run `47645330126` | Revokes default EXECUTE grants to PUBLIC, anon, authenticated and service_role for future postgres-owned functions in public |

Supabase CLI version: **2.122.1**. Setup action pinned to `supabase/setup-cli@689adcfb80d947100a1eab127289b97d1fb07b13`.

The first migration is a one-shot schema migration and must be applied once through migration history. The second and third migrations use replace/revoke/grant/trigger-recreation operations and are re-applied in disposable CI to verify their forward-fix idempotency. The fourth and fifth migrations change default function privileges and schema grants; they are safe to reapply in disposable CI. No migration has been applied to production.

## 4. Invitation, membership and RPC security

### Transaction design

The initial implementation's accept path inserted a membership and separately transitioned the invitation. Revocation could win between those writes. The forward migration now locks the same invitation row in both accept and revoke operations using `SELECT ... FOR UPDATE`.

- **Create:** the database derives inviter identity from `auth.uid()`, locks the inviter membership, checks current owner/admin role, prevents admins from inviting admins, validates email/role/token hash, and creates a pending invitation.
- **Accept:** locks the invitation; validates pending state, expiry, 64-character token hash, Auth email verification, exact email match, workspace association and inviter authority; inserts membership and marks accepted in one transaction.
- **Revoke:** locks the same invitation and rechecks the caller's current owner/admin membership before transitioning pending to revoked.
- **Repeated accept:** idempotent only when the authenticated user already has membership; it never promotes an existing membership.
- **Membership management:** locks actor and target membership rows, checks live RBAC, prevents self-management and owner mutation, and performs the role change/removal in the same transaction.
- A forced membership-insert failure is tested; the invitation transition rolls back with it.

### Private RPC boundary

The first RPC design granted authenticated direct EXECUTE on private implementation functions because SECURITY INVOKER wrappers need those privileges. The follow-up migration uses the least-privilege alternative:

- Public PostgREST wrappers are postgres-owned **SECURITY DEFINER** functions with `search_path = ''`.
- Wrappers are executable by authenticated only; anon, PUBLIC and service_role cannot execute them.
- Private implementation functions and the private rate-limit helper are not executable by anon, authenticated or service_role.
- Authenticated alone retains `USAGE` on `private` because RLS policy helpers such as `private.is_team_member` and `private.is_team_admin` are called from policies. anon and service_role have no private schema USAGE. The public-schema default ACL previously granted service_role EXECUTE on future postgres-owned public functions; the fifth forward migration removes that default, while existing service-only functions keep their explicit grants. The `private` schema is not listed in `supabase/config.toml [api].schemas`.
- Every wrapper delegates to a private implementation that derives the actor from `auth.uid()`; no request JSON identity, role or invitation state is trusted.
- Fixed search paths and explicit schema qualification protect against caller search-path manipulation.

This intentionally chooses SECURITY DEFINER public wrappers rather than SECURITY INVOKER wrappers: keeping wrappers invoker would require granting authenticated direct EXECUTE on the private implementations. The definer boundary is constrained by explicit JWT-derived authorization, fixed search_path, postgres ownership and authenticated-only wrapper grants.

### Rate limits and audit

A direct PostgREST RPC call could previously bypass Edge Function rate limiting and the Edge Function's separate audit write. The follow-up migration adds a database-backed per-user/per-operation rate limit inside every public wrapper and writes audit events in the same transaction as successful create/accept/revoke/member changes. Thus direct RPC calls cannot bypass the database limit or audit trail. Audit details include identifiers and role/action metadata, not raw invitation tokens or token hashes. Edge Functions still retain their outer request limiter.

### Permission matrix in the disposable migration test

| Role | Public user RPC wrappers | Private implementation functions | Private schema USAGE |
|---|---|---|---|
| anon | Denied | Denied | Denied |
| authenticated | Allowed | Denied | Allowed only for RLS helper resolution |
| service_role | Denied | Denied | Denied; its SECURITY DEFINER service-only functions access private tables as postgres |
| postgres/owner | Owner execution | Owner execution | Allowed |

The SQL regression test checks EXECUTE privileges, function ownership, SECURITY DEFINER flags, fixed search_path, private-schema access, global and schema-specific default privileges, actual role impersonation, direct private invocation denial, public wrapper success, anon/service-role denial and a hostile search_path. A separate forward migration revokes default PUBLIC function execution for functions created by postgres and removes private-schema USAGE from anon/service_role; only authenticated retains the narrow schema usage needed by RLS helpers.

## 5. Team Chat message metadata hardening

The RLS review found that authenticated users had table-wide UPDATE/INSERT privileges on `team_messages`. The row policy restricted which messages they could change, but the column grants still allowed a sender to attempt to change workspace/sender identity, creation time, reply target or pin attribution.

The third migration now:
- Restricts INSERT to `team_id, sender_id, body, reply_to_message_id`.
- Restricts UPDATE to `body, edited_at, deleted_at, pinned_at, pinned_by`.
- Makes id, team, sender, created_at and reply target immutable after insert.
- Validates that a reply target belongs to the same team.
- Requires pinned_at and pinned_by to be set/cleared together and pinned_by to equal the authenticated sender.
- Keeps the existing own-message RLS policy and the UI's supported edit, delete, own-message pin/unpin and same-team reply behavior.

Regression tests prove allowed edits/pin/unpin still work, cross-team reply targets fail, pin attribution spoofing fails, immutable column updates are denied, and another sender's message remains inaccessible for update.

## 6. Deterministic concurrency verification

The shell harness no longer uses arbitrary sleeps to establish race ordering. A PostgreSQL coordinator holds a session advisory lock. The first transaction completes its RPC while retaining row locks, then blocks at a transaction advisory barrier. The second transaction is launched, and the test polls `pg_stat_activity`/ `pg_blocking_pids()` until the second backend is observably blocked by the first. Only then does the coordinator release the first transaction. Short sleeps are used only between observations, never as proof of ordering.

Six separately observed lock races are covered:

1. accept + accept;
2. accept obtains lock first, revoke waits;
3. revoke obtains lock first, accept waits;
4. accept locks inviter membership first, owner removal waits;
5. owner removes inviter first, acceptance waits and is rejected;
6. role change obtains membership lock first, concurrent removal waits.

Each race checks final invitation/member rows and relevant audit events. The critical invariant passed: a revoked invitation never creates membership. The lifecycle suite also covers valid, expired, revoked, already-accepted, malformed/unknown token, email mismatch, unverified email, cross-workspace, role escalation, repeated acceptance and membership-insert rollback.

## 7. RLS and grants — read-only production catalog audit

The live catalog contains 25 public application tables. All 25 had RLS enabled and an explicit policy; none had FORCE ROW LEVEL SECURITY. No anon table grants were found. Authenticated has no direct INSERT/UPDATE/DELETE on `team_members`, no direct access to internal webhook/job/rate-limit tables, no direct invitation table mutation/read grant, and no direct audit insert/update/delete. service_role and postgres intentionally bypass RLS and must remain server-side.

| Table | Observed policy boundary |
|---|---|
| `activity_events` | Team member SELECT |
| `alert_channels` | Team admin SELECT/INSERT/UPDATE/DELETE; insert requires own creator and unverified initial state; sensitive verification columns are not client-writable |
| `alert_rules` | Member SELECT; admin INSERT/UPDATE/DELETE |
| `alerts_sent` | Team member SELECT |
| `analysis_feedback` | Member SELECT; own-user INSERT/UPDATE/DELETE; insert must reference analysis in same team |
| `failure_analyses` | Team member SELECT |
| `github_installation_states` | Explicit anon/authenticated deny-all |
| `github_installations` | Team member SELECT |
| `incident_messages` | Member SELECT; INSERT requires sender = auth.uid and completed failed workflow run in same team |
| `pending_workflow_jobs` | Explicit anon/authenticated deny-all |
| `profiles` | Own-profile SELECT/UPDATE |
| `team_ai_usage` | Explicit anon/authenticated deny-all |
| `team_audit_events` | Team admin SELECT; writes through trusted database wrappers |
| `team_invitations` | Team admin SELECT policy; direct authenticated table grants withheld; mutations through RPC |
| `team_members` | Team member SELECT; mutations through RPC |
| `team_message_reactions` | Member SELECT; own-user INSERT referencing same-team message; own-user DELETE |
| `team_message_reads` | Member SELECT; own-user INSERT/UPDATE |
| `team_messages` | Member SELECT; own-sender INSERT/UPDATE/DELETE; new column-level grant/trigger hardening described above |
| `team_projects` | Member SELECT/INSERT as own creator; admin UPDATE/DELETE |
| `team_repositories` | Team member SELECT |
| `teams` | Owner INSERT/DELETE; member SELECT; admin UPDATE; `teams_select_member_or_owner` retained |
| `webhook_events` | Explicit anon/authenticated deny-all |
| `workflow_jobs` | Team member SELECT |
| `workflow_run_attempts` | Explicit anon/authenticated deny-all |
| `workflow_runs` | Team member SELECT |

RLS is enabled but not forced because privileged migration owners and server-side service_role operations intentionally bypass it; user-facing roles are constrained by grants and policies. The disposable SQL suite verifies workspace isolation, role behavior, direct-write denials and owner protections. The hosted project was not used for impersonated writes.

## 8. Seven FK indexes and disposable performance benchmark

The seven reviewed B-tree indexes remain additive. Exact name/table/ordered columns, uniqueness, partial predicates, `indisvalid`, `indisready`, duplicate-equivalent indexes and preservation of existing indexes are checked. The existing incident composite index `(team_id, github_run_id, created_at, id)` and chat primary/unique indexes are preserved.\n\nThe hosted advisor also reports `incident_messages_workflow_run_fkey`, whose declared key order is `(github_run_id, team_id)`. The existing incident index begins `(team_id, github_run_id, created_at, id)`. This is an order mismatch, not missing equality coverage: the exact parent-delete lookup (`WHERE github_run_id = ? AND team_id = ? FOR KEY SHARE`) uses a `Bitmap Index Scan` on `incident_messages_team_run_created_idx` in the disposable benchmark, both before and after the seven additive indexes. See [Database Security CI run 47667411844](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/47667411844). No redundant eighth index is proposed; retain this advisor warning as an order-sensitive false positive for this specific FK.

The benchmark creates synthetic data only in disposable PostgreSQL: 100,000 incident messages, 100,000 team messages, 100,000 reactions, 5,000 read receipts, 50 teams and 100 users. It records `EXPLAIN (ANALYZE, BUFFERS)` before dropping/recreating the seven additive indexes, then records the same plans after indexes are restored. It also compares a 5,000-row message insert batch before/after to expose write overhead. Results are from CI only, not production; the final run's timings and plans are linked in the CI logs.

## 9. Supabase integration

A separate GitHub Actions workflow starts an isolated local Supabase stack using Supabase CLI 2.122.1, resets it from the repository migration history, starts the local Edge Functions runtime, and tests real Auth-issued JWTs through PostgREST and Edge Functions. The integration script exercises create/accept/revoke/manage, verified-email and email-mismatch handling, private-schema denial, public wrapper invocation, anon/service-role denial, CORS preflight and final database/audit state. This is a disposable local Supabase integration test, not a test against the hosted production project.

No external email provider call is present in `create-team-invitation`; it returns an invitation URL to the authorized caller. If the product requirement is automated outbound email, that delivery integration remains a separate outstanding feature.

## 10. Historical and operational blockers

- Exact hosted SQL bodies for the two Team Chat migration version mismatches are unavailable; semantic catalog consistency does not prove exact historical equivalence.
- The accidental main-branch commit `9186c209` described in section 1 must be addressed with explicit authorization before the no-main-change requirement can be considered satisfied.
- A local Supabase stack can validate the Auth/PostgREST/Edge path, but it does not replace a hosted non-production project acceptance test.
- Automated invitation email delivery is not implemented by the current Edge Function.
- No production migration, production workload benchmark, deployment or configuration change has been performed.

PR #45 must remain open, draft and unmerged. Do not deploy these migrations to production until migration-history reconciliation, the main-branch deviation, local Supabase CI, final CI and a separately authorized deployment plan have been reviewed.
