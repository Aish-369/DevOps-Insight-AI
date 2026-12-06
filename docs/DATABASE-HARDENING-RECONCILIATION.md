# Database migration reconciliation and hardening review

Review date: 2026-12-06  
Production project: `mtrmvvtobbbjusiteyvp`  
Base branch reviewed: `main` at `f0a1d05808448aa115384faf131e8625ef4b6256`

## Change boundary

This PR is a review/test proposal only. It does not apply SQL to production, change hosted migration history, or deploy anything. The SQL under `supabase/proposals/` is applied only by the isolated PostgreSQL CI service. It is not a Supabase migration and must not be run against production.

## 1. Migration reconciliation

Checked-in source files:

- `20261204153000_create_workspace_team_chat.sql`
- `20261205120000_team_chat_collaboration_features.sql`

Hosted migration history:

- `20261205090540_create_workspace_team_chat`
- `20261205101946_team_chat_collaboration_features`

The hosted migration inventory exposes version/name metadata, not the original SQL bodies. The repository does not contain files at the two hosted version filenames. Therefore the original hosted SQL cannot be recovered from the available evidence, and byte-for-byte equality cannot be established.

The complete checked-in SQL bodies were compared against the live PostgreSQL catalog:

- `team_messages`: id, team_id, sender_id, body, created_at and the 4,000-character body check.
- Collaboration columns: reply_to_message_id, edited_at, deleted_at, pinned_at, pinned_by.
- `team_message_reactions`: expected columns, message/user/team FKs, emoji length check, and unique (message_id, user_id, emoji).
- `team_message_reads`: expected columns and primary key (team_id, user_id).
- Indexes: team_messages(team_id, created_at, id), reactions(message_id), reaction unique index, reads primary key.
- RLS policies: workspace-member message read/insert; own-message update/delete; reaction member-read/self-insert/self-delete; read-receipt member-read/self-insert/self-update.
- Grants: anon has no table privileges; authenticated has message CRUD, reaction SELECT/INSERT/DELETE, and read-state SELECT/INSERT/UPDATE.
- Realtime: only public.team_messages is in supabase_realtime.
- No Team Chat-specific triggers or functions are created by these two SQL files; live chat catalog shows none.

Result: the checked-in SQL is semantically consistent with the inspected live schema objects. This is not proof that the exact historical hosted SQL text was identical. The current filenames still differ from the hosted migration versions, so a local migration inventory may interpret the checked-in files as pending. Do not run `supabase db push`.

Safe reconciliation decision:

1. Preserve both checked-in source files and the hosted migration history.
2. Do not reset, repair, reapply, or rename the historical migrations based only on the current schema.
3. Keep the mismatch documented until a clean isolated migration test and provenance review can establish a canonical source.
4. If original hosted SQL remains unavailable, retain this limitation in the migration register and use an explicitly reviewed forward-only migration for new schema changes. Do not claim historical byte equivalence.

## 2. Foreign-key index review

The live catalog contains the following relevant indexes:

- `incident_messages_team_run_created_idx (team_id, github_run_id, created_at, id)`
- `team_message_reactions_unique (message_id, user_id, emoji)`
- `team_message_reads_pkey (team_id, user_id)`

The incident-message application query filters by both team_id and github_run_id. A read-only EXPLAIN selected the existing composite index with both equality conditions. Adding another index on (github_run_id, team_id) would duplicate the same lookup coverage and increase write/storage overhead, so it is intentionally not proposed.

Seven indexes are proposed in `supabase/proposals/team_chat_fk_indexes.sql`:

1. incident_messages(sender_id)
2. team_message_reactions(team_id)
3. team_message_reactions(user_id)
4. team_message_reads(user_id)
5. team_messages(pinned_by) WHERE pinned_by IS NOT NULL
6. team_messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL
7. team_messages(sender_id)

The user_id columns in existing composite indexes are not leading columns. Although current EXPLAIN output can use those indexes on this small dataset, dedicated user_id-leading indexes are proposed for efficient FK cleanup and user-centric lookups as data grows. Nullable FK columns use partial indexes to avoid indexing NULL rows. No indexes are dropped.

Expected benefit: reduce child-table scans during referenced-user deletion, workspace-scoped reaction queries, message sender lookups, pin cleanup and reply-reference cleanup. Actual latency gains must be measured after representative data volume exists; current tables are small and plan costs are not a production benchmark.

## 3. RLS and workspace permission model

Live policies and code were inspected.

- Owner: workspace row access; owner membership is created by the AFTER INSERT trigger `private.add_team_owner_membership`.
- Admin: `private.is_team_admin` allows workspace metadata updates and invitation reads for the member's own workspace.
- Member: workspace/member reads; no workspace metadata update, direct membership mutation, or invitation visibility.
- Outsider: no workspace visibility through membership policies.
- Membership writes: authenticated has no direct INSERT/UPDATE/DELETE on team_members; server-side service-role flows perform invite acceptance.
- Invitation creation: `create-team-invitation` verifies role, blocks admin-to-admin invitation escalation, and uses the service-role client.
- Invitation acceptance: `accept-team-invitation` checks a hashed single-use token, verified email, matching invited email, expiry/revocation/status, then idempotently creates membership and marks the invitation accepted.
- Team creation: `teams_insert_owner` requires owner_id = auth.uid(); an AFTER INSERT trigger creates owner membership.

### Do not remove teams_select_owner

The policy is not redundant. The frontend uses INSERT ... RETURNING id when creating a workspace. Owner membership is created by an AFTER INSERT trigger, so membership-only SELECT is not a safe replacement for the owner_id predicate during the insert-returning contract. Existing security tests explicitly cover this behavior. This PR adds a separate regression test; the policy is retained.

Admin and member permissions are not broadened. No SECURITY DEFINER function or grant is added.

## 4. Isolated CI validation

The database-security workflow uses a disposable PostgreSQL 17.11 service with a minimal Supabase Auth bootstrap. This PR adds:

- index proposal application in the disposable service;
- index-definition/partial-predicate assertions;
- owner/admin/member/outsider and cross-workspace RLS regression checks;
- team creation + owner-membership trigger + INSERT RETURNING regression check.

The SQL proposal is not a migration. A CLI-generated migration file remains blocked because the Supabase CLI is not installed in the current authoring environment; no timestamp is fabricated. Before this proposal can be considered a completed migration, create the migration with `supabase migration new <descriptive_name>`, copy the reviewed SQL into that generated file, update CI to apply that migration, and rerun all checks.

## 5. Production safety and rollback

- No production DDL or DML executed.
- No hosted migration history modified.
- No production migration applied.
- No branch reset, production deploy, merge, or webhook replay.
- The proposed indexes are additive and can be dropped individually in a reviewed rollback migration if ever deployed; rollback must not be performed by deleting historical migration files.
- The owner SELECT policy must remain unless a separately designed transactional team-creation flow and replacement regression tests prove otherwise.

## 6. Remaining limitations

- Original hosted SQL text is unavailable; exact historical equivalence is unprovable.
- The proposal has not yet been applied to a Supabase development branch. The GitHub Actions PostgreSQL service is the intended isolated test environment.
- Edge Function invitation acceptance is source-reviewed but not exercised end-to-end against Auth/Edge Runtime in this database-only CI job.
- No representative production workload exists for latency benchmarking.
