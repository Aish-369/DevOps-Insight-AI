# Database migration reconciliation and security hardening

Review date: 2026-12-06  
Production project (read-only inspection only): `mtrmvvtobbbjusiteyvp`  
Target PR: #45 — `review/database-hardening-and-index-coverage`

## Change boundary

All implementation commits target this feature branch. The connected production Supabase project was used only for read-only catalog inspection. No production DDL, DML, migration, Edge Function deployment, or data fixture operation was performed. GitHub Actions PostgreSQL 17.11 is the disposable write/test environment.

## 1. Historical migration reconciliation

Checked-in historical source files:

- `20261204153000_create_workspace_team_chat.sql`
- `20261205120000_team_chat_collaboration_features.sql`

Hosted migration history:

- `20261205090540_create_workspace_team_chat`
- `20261205101946_team_chat_collaboration_features`

The hosted migration inventory exposes version/name metadata, not original SQL bodies. The repository does not contain files at the two hosted version filenames. Therefore original hosted SQL cannot be recovered from available evidence and byte-for-byte equality cannot be established.

Read-only comparison of the checked-in SQL against the live catalog found semantic consistency for Team Chat tables, collaboration columns, foreign keys, checks, indexes, RLS policies, grants and Realtime publication membership. This is not proof that the exact historical hosted SQL text was identical.

Safe decision:

1. Preserve checked-in source and hosted migration history.
2. Do not reset, repair, reapply, rename or delete historical migrations based only on the current schema.
3. Do not run `supabase db push` against the production project.
4. Keep the version mismatch documented until original source/provenance can be reconciled.

## 2. Forward-only CLI-generated migration

The new migration is:

`supabase/migrations/20261206104149_team_invitation_and_fk_index_hardening.sql`

The timestamped file was created on the feature branch by the pinned Supabase CLI action using `supabase migration new team_invitation_and_fk_index_hardening`. GitHub Actions run: `47639806423`. The action is pinned to `supabase/setup-cli` commit `689adcfb80d947100a1eab127289b97d1fb07b13` and resolved the v2 stable CLI to version `2.122.1`. The CLI was not linked to any hosted Supabase project.

The migration combines the seven reviewed indexes with the invitation/member lifecycle RPCs. Its CI application is limited to the disposable PostgreSQL service.

### Seven additive indexes

1. `incident_messages(sender_id)`
2. `team_message_reactions(team_id)`
3. `team_message_reactions(user_id)`
4. `team_message_reads(user_id)`
5. `team_messages(pinned_by) WHERE pinned_by IS NOT NULL`
6. `team_messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL`
7. `team_messages(sender_id)`

The existing incident-message composite index `(team_id, github_run_id, created_at, id)` is retained; a duplicate reversed composite index is not added. Existing unique and primary-key indexes are preserved. The strengthened test checks index names, tables, ordered columns, B-tree method, uniqueness, validity/readiness, predicates, duplicate equivalents and preservation of existing indexes.

## 3. Invitation lifecycle transaction design

The migration creates private SECURITY DEFINER implementations with an empty search path and public SECURITY INVOKER RPC wrappers. Private implementations derive identity from `auth.uid()`; client JSON cannot supply the actor, inviter, status, accepted timestamp or revocation state. Public wrappers and private implementations have explicit authenticated-only execution grants; anon and PUBLIC execution are revoked.

- `create_team_invitation`: locks the inviter's current membership row; derives `invited_by` from `auth.uid()`; verifies owner/admin permission; prevents admins from inviting another admin; normalizes and validates email; generates the expiry in the database; inserts the pending invitation atomically.
- `accept_team_invitation`: locks the invitation row with `FOR UPDATE`; checks pending state, expiry, token hash, verified Auth email and exact invited-email match; verifies inviter authority and stored role; inserts membership and marks accepted in one transaction. A membership insert failure rolls back the invitation transition. Repeated acceptance is idempotent only when the authenticated user already has membership, and it never promotes an existing role.
- `revoke_team_invitation`: locks the same invitation row and rechecks the actor's current owner/admin membership before changing pending to revoked. Acceptance and revocation therefore serialize on one row: if revoke commits first, acceptance sees revoked and cannot create membership; if acceptance commits first, revocation sees accepted and cannot revoke it.
- `manage_team_member`: locks actor and target membership rows, validates live RBAC, protects owner memberships and prevents self-management, then performs role change/removal in the same transaction. This closes the previous gap where an Edge Function checked an admin role and later performed a separate service-role mutation.

Edge Functions now use the caller's JWT-scoped Supabase client for these RPCs. The service-role client remains for rate limiting and audit writes only.

## 4. RLS, Team Chat and Incident Chat review

- Authenticated clients have no direct INSERT/UPDATE/DELETE grants on `team_members` and no direct invitation INSERT grant.
- Team Chat tables retain RLS and workspace-membership policies. Message edits/deletes and reaction/read-receipt writes remain scoped to the authenticated user and team membership.
- Incident Chat keeps workspace-member SELECT and INSERT policies; INSERT requires `sender_id = auth.uid()` and a completed failed workflow run belonging to the same team.
- Incident Chat grants remain SELECT/INSERT only for authenticated users; anon has no table access and authenticated users have no UPDATE/DELETE grant.
- The owner-creation trigger and last-owner protection trigger are retained.
- `teams_select_owner` remains necessary for the frontend's `INSERT ... RETURNING id` team-creation flow; membership-only SELECT is not substituted.
- Membership and invitation changes are server-side RPC operations with live role checks.

## 5. Disposable CI coverage

Database Security CI applies the timestamped migration when present, otherwise it uses the proposal fallback during the first generation run. The disposable test suite includes:

- FK index definition and preservation assertions.
- Workspace isolation and least-privilege/RLS regression tests.
- Invitation creation authorization, email verification/mismatch, expiry, revoked/accepted state, invalid token, role escalation, cross-workspace denial, repeated acceptance and rollback after forced membership-insert failure.
- Separate PostgreSQL sessions for simultaneous accept/accept, accept/revoke with acceptance first, and revoke/accept with revocation first; each test checks final invitation and membership state.
- Membership-management owner/admin/member RBAC, self-management, owner protection, invalid role/action, cross-workspace denial and RPC grant checks.

Final validation at tested code commit `59dc09798c5dfae9783b034b18dadefb892920b5` passed: Database Security CI run `47640464130` (workflow #415), Edge Functions CI run `47640466239` (workflow #407), and Frontend CI run `47640468265` (workflow #473). The database run applied the CLI-generated migration and passed invitation lifecycle (including malformed and unknown token hashes), membership-management, three concurrency races, FK index, workspace isolation, Phase 3, Incident Chat and Team Chat checks. Edge CI passed typecheck, lint, formatting and unit tests. Frontend CI passed dependency audit, typecheck, build and browser regression tests. The CLI migration was generated by Supabase CLI `2.122.1` in GitHub Actions run `47639806423`. An earlier invitation test attempt exposed a fixture whose account email accidentally matched the invite; the fixture was corrected and the final database run passed.

## 6. Production safety and remaining limitations

- No production DDL/DML, migration, Edge Function deployment or data fixture was executed.
- PR #45 remains open, draft and unmerged; `main` is unchanged.
- Original hosted historical SQL bodies remain unavailable; exact byte-for-byte migration equivalence is unprovable.
- GitHub Actions tests use disposable PostgreSQL, not a full hosted Supabase Auth/PostgREST/Edge Runtime end-to-end environment. The Edge Functions CI provides compile/lint validation, not a live user-session acceptance test.
- No representative production workload or before/after latency benchmark was run. Production EXPLAIN ANALYZE was not performed.
- Do not apply this migration to production until the final CI suite is green, migration history reconciliation is approved, and a separately authorized deployment plan exists.
