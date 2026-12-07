# Live Production Readiness Audit — 2026-12-07

Repository: [Aish-369/DevOps-Insight-AI](https://github.com/Aish-369/DevOps-Insight-AI)  
Audited main commit: `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Vercel project: `dev-ops-insight-ai`

## Scope and safety

This is a read-only evidence snapshot. GitHub repository metadata and PR diffs, GitHub Actions runs, Vercel deployment metadata/build events, Supabase project inventory, migration history, Edge Function inventory, SQL catalog metadata, RLS policies, and aggregate row counts were inspected. No production SQL writes, migrations, secrets, provider settings, GitHub App settings, deployments, merges, or replays were performed.

## Executive decision

**NOT PRODUCTION READY.** The current main commit passes its three GitHub Actions suites and has a READY Vercel production deployment. The hosted Supabase project is healthy and all 11 repository Edge Functions are ACTIVE. However, the core GitHub integration is not connected to a workspace, webhook ingestion has a large failed/unmatched backlog, and private Realtime authorization has not been deployed or verified.

## Verified current state

### GitHub main and CI

- Main HEAD: `463124029da8a3edc6f2100a2d8d4d9a6ab776f6` — merge commit for PR #41.
- Main push event: Frontend CI, Edge Functions CI, and Database Security CI all completed successfully.
- PR #41 (Team Chat bounded history/typing) is merged.
- PRs #44, #45, #46, #47, #49, and #50 remain open; none was merged by this audit.
- The pending branches have diverged from current main:
  - #44 and #45: 26 commits behind main.
  - #46, #47, and #49: 24 commits behind main.
  - #50: 7 commits behind main.
- Their respective Frontend, Edge Functions, and Database Security CI runs report success. Their Vercel status checks report a provider build-rate-limit failure. CI success does not remove the need to rebase/reconcile and rerun tests against current main.
- PR #39 and #43 contain work also described as consolidated into #44; do not merge these branches independently without a fresh diff review.

### Vercel

- Production deployment ID: `dpl_ABs9W4f9h1uq8HPTeu23rgkFge4c`.
- State: **READY**, target: **production**.
- Deployed source: main commit `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`.
- Production alias: https://dev-ops-insight-ai.vercel.app
- The deployment build log reports one low-severity npm audit finding. Identify the affected dependency before asserting a zero-vulnerability result.
- Vercel project build entrypoint is repository root (`.`). The root package scripts forward build/dev/typecheck/test commands into `frontend`. Root `src/` and `frontend/src/` are distinct source trees; root `src/` has not been deleted because cleanup must follow a complete reference/build audit.

### Supabase hosted project

- Project status: **ACTIVE_HEALTHY**; PostgreSQL 17.11; region `ap-northeast-1`.
- Hosted migration history contains **12** versions:
  - `20261112100118_create_team_workspace_foundation`
  - `20261125111227_secure_workspace_data_plane`
  - `20261125111400_index_phase3_foreign_keys`
  - `20261125111523_restrict_sensitive_workspace_columns`
  - `20261125111715_deny_client_access_to_internal_tables`
  - `20261125134153_reliable_event_delivery`
  - `20261125134241_index_workflow_run_attempts_fk`
  - `20261204122241_enable_rls_private_api_rate_limits`
  - `20261204134008_create_realtime_incident_chat`
  - `20261204140926_allow_owner_to_select_new_workspace`
  - `20261205090540_create_workspace_team_chat`
  - `20261205101946_team_chat_collaboration_features`
- **11/11** deployed Edge Functions report ACTIVE.
- No pending PR migration from #44, #45, or #47 is recorded in hosted migration history. Do not apply these migrations until they are reconciled against current main, tested, and explicitly approved.

### Hosted data and webhook backlog

Read-only aggregate counts:

| Table | Rows |
|---|---:|
| `github_installations` | 0 |
| `team_repositories` | 0 |
| `workflow_runs` | 0 |
| `webhook_events` | 11,448 |
| `teams` | 1 |
| `team_members` | 1 |
| `team_invitations` | 1 |
| `team_messages` | 1 |
| `incident_messages` | 0 |

Webhook state:

| Status | Rows | Oldest received (UTC) | Newest received (UTC) |
|---|---:|---|---|
| failed | 10,849 | 2026-12-05 16:33:19 | 2026-12-07 11:59:37 |
| unmatched | 598 | 2026-12-04 16:10:50 | 2026-12-05 15:02:16 |
| processed | 1 | 2026-12-04 16:09:52 | 2026-12-04 16:09:52 |

The failed/unmatched records inspected are classified with `INSTALLATION_NOT_MAPPED`. The installation mapping table is empty, so no repository/workflow synchronization can currently be attributed to a workspace. The installation callback state table has 0 active unconsumed states and 10 expired states.

The oldest unmatched delivery is approaching the three-day replay age limit used by the proposed controlled replay flow: 2026-12-07 16:10:50 UTC. This is a cutoff calculation, not evidence that replay is currently available. The replay function and migration from PR #44 are not deployed. Do not replay or mark events processed until a valid installation is mapped, the replay implementation is approved/deployed, ownership is verified, and idempotency/attempt/age limits are enforced.

### Database security and Realtime

- All inspected tables in the exposed `public` schema have RLS enabled.
- No inspected public table was found with RLS disabled.
- The existing private `api_rate_limits` table has RLS enabled and no policies; verify its client grants remain revoked as part of the final privilege audit.
- Supabase Advisor currently reports:
  - Leaked-password protection disabled (Free-plan limitation; unresolved).
  - Multiple permissive SELECT policies on `public.teams`.
  - Eight unindexed foreign-key findings affecting incident/chat tables.
  - Unused-index findings are informational; do not drop indexes without workload evidence.
- `realtime.messages` parent has RLS enabled but currently has **zero policies**. Read-only grants inspection found SELECT/INSERT/UPDATE privileges for `anon` and `authenticated`.
- Main frontend currently opens Team Chat and Incident Chat channels without `config.private: true`.
- PR #47 proposes private channels and workspace-scoped Realtime policies, but its migration is not deployed. The hosted Realtime “Allow public access” setting is not exposed by the available read-only inspection and remains **NOT VERIFIED**. This is a release-blocking security acceptance item; do not assume SQL fixture tests prove the live WebSocket handshake.

## Prioritized remaining work

### P0 — must complete before production use

1. Reconcile PR #44/#45/#46/#47/#49/#50 onto current main in a controlled order; resolve duplicate migrations and overlapping shared-file edits. Do not merge stale branches blindly.
2. Complete a real GitHub App installation on an authorized test workspace and verify the installation callback persists exactly one correct workspace mapping.
3. Validate webhook signature rejection, valid delivery ingestion, duplicate handling, repository synchronization, workflow/job ingestion, and cross-workspace ownership denial.
4. Recover the webhook backlog only after the installation mapping and controlled replay code are safely deployed and verified. Preserve delivery IDs, age limits, bounded attempts, idempotency, and audit trail.
5. Deploy and verify private Team/Incident Realtime authorization only after the private-channel migration and client configuration are reconciled. Verify the hosted public-access setting and run a real authenticated WebSocket join/subscribe denial test for non-members and anon clients.
6. Perform live Owner/Admin/Member and two-workspace isolation acceptance.

### P1 — required before a reliable release

1. Validate invitation creation, email matching, one-time acceptance, revocation, and owner/admin boundaries against live accounts.
2. Trigger a controlled failed GitHub Actions workflow and verify evidence-backed diagnosis, unknown-error fallback, and safe remediation output.
3. Verify scheduler configuration and a manual workflow dispatch; verify alert delivery only for providers intentionally configured.
4. Refresh production readiness documentation to reflect the 12 hosted migrations and current live counts.
5. Review the one low-severity npm audit finding from the latest production build.

### P2 — cleanup and operational quality

1. Confirm root `src/` is unused by every build/test/deployment path before removing the duplicate tree.
2. Review multiple permissive `teams` SELECT policies and the eight unindexed FK findings; apply only tested, forward-only changes.
3. Reassess unused indexes only after meaningful production workload exists.

## Acceptance evidence still missing

- No live GitHub App installation-to-workspace acceptance.
- No successful webhook-to-workflow-run ingestion.
- No controlled webhook backlog replay.
- No live private Realtime WebSocket authorization test.
- No live two-workspace RBAC/isolation acceptance.
- No controlled production failure diagnosis acceptance.
- No verified alert scheduler/provider delivery acceptance.

## Final verdict

**NOT PRODUCTION READY.** Code and CI are materially advanced, and the current main frontend deployment is READY. The hosted backend is healthy with all 11 Edge Functions active. The product's core promise—connect a GitHub installation to a workspace and reliably ingest workflow failures—remains unverified and is contradicted by the current zero installation/repository/workflow counts and the 11,447 failed/unmatched webhook records. Production approval must wait for the P0 acceptance items above.

## Audit limitations

This audit used read-only repository, CI, Vercel, Supabase inventory, catalog, policy, and aggregate SQL access. It did not inspect secret values, change provider settings, perform a live GitHub installation, replay webhook deliveries, modify database objects, deploy Edge Functions, or perform browser-authenticated production tests.


## Superseding live snapshot — 2026-12-07 14:22 UTC

This section supersedes earlier webhook counts and adds checks performed after the initial audit.

### GitHub integration — current blocker

A fresh read-only SQL snapshot reports:

| Status | Rows | Error |
|---|---:|---|
| failed | 10,960 | `INSTALLATION_NOT_MAPPED` |
| unmatched | 598 | `INSTALLATION_NOT_MAPPED` |
| processed | 1 | — |
| processing | 0 | — |
| **Total** | **11,559** | |

- All 11,559 records reference one installation ID: `189071137`.
- `github_installations`: 0; `team_repositories`: 0; `workflow_runs`: 0.
- `github_installation_states`: 0 active/unconsumed, 10 expired/unconsumed, 0 consumed.
- Oldest unmatched delivery: **2026-12-04 16:10:50 UTC**. Its three-day age cutoff is **2026-12-07 16:10:50 UTC**. At this snapshot, approximately 1 hour 48 minutes remained. The 598 unmatched records are not replayable until a correct installation-to-workspace mapping exists and the controlled replay code is deployed.
- No event was replayed, edited, or marked processed.

### New current-main remediation PRs

Three new draft PRs were created from the exact current main SHA `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`:

- [PR #52 — private workspace Realtime channels](https://github.com/Aish-369/DevOps-Insight-AI/pull/52): Team Chat and Incident Chat channels set private, workspace authorization policies, chat write-rate-limit migration and disposable PostgreSQL regression tests.
- [PR #53 — request correlation and safe Edge Function errors](https://github.com/Aish-369/DevOps-Insight-AI/pull/53): server-generated request IDs, safe 5xx messages/logging, Retry-After header coverage.
- [PR #54 — AI log prompt isolation and remediation validation](https://github.com/Aish-369/DevOps-Insight-AI/pull/54): untrusted log delimiters, unsafe-remediation rejection, confidence cap and expanded credential redaction.

At the time of this snapshot, all three PRs report **3/3 GitHub CI workflows passing** (Frontend, Edge Functions, Database Security) and a successful Vercel check. They are still open/draft and none is merged or deployed to production. PR #52's disposable SQL tests do not replace live Realtime WebSocket acceptance.

### Latest Supabase advisor findings

- Security: leaked-password protection remains disabled (Free-plan limitation). The informational RLS-without-policy finding on `private.api_rate_limits` has no `anon` or `authenticated` table grants; inspected grants are limited to `postgres` and `service_role`.
- Performance: 8 unindexed-FK notices, 27 unused-index notices, and 1 multiple-permissive-policy notice on `public.teams` SELECT.
- Health: no lints reported.
- The multiple-permissive SELECT policies are `teams_select_member` and `teams_select_owner`. No production policy was changed.

### Vercel public-access gate

- Production deployment remains **READY** for main SHA `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`.
- Vercel project SSO protection is enabled with `deploymentType=all_except_custom_domains`.
- The project has only its `.vercel.app` production domain configured; no custom domain is attached. Public anonymous access to the production alias is therefore **NOT VERIFIED and likely protected by Vercel Authentication**.
- No Vercel protection setting was changed. Making the production site public requires explicit approval of that production setting change.

### Updated decision

**NOT PRODUCTION READY.** The current-main code PRs have passing CI, but the live GitHub installation mapping remains absent, 11,559 webhook records are failed/unmatched/processed, private Realtime has not been deployed or WebSocket-tested, and public production access is not established.


## Remediation update — 2026-12-07 14:29 UTC

A fourth current-main draft PR is now available:

- [PR #55 — installation ownership and controlled webhook recovery](https://github.com/Aish-369/DevOps-Insight-AI/pull/55). Reconciles the reviewed PR #44 work onto current main, adds a controlled replay migration and endpoint, workspace ownership checks, bounded attempts/age/idempotency, audit logging, and regression tests.

Current-main remediation PRs #52, #53, #54, and #55 each report **Frontend CI PASS, Edge Functions CI PASS, Database Security CI PASS, and Vercel preview check PASS**. All remain open/draft and none has been merged or deployed to production. PR #55's migration and SQL authorization tests ran only against disposable PostgreSQL in CI.

This does not change the executive decision: **NOT PRODUCTION READY**. The live installation mapping remains empty, production webhook records remain failed/unmatched, live Realtime WebSocket acceptance is missing, and the Vercel production alias remains behind project SSO protection.


## Live backlog refresh — 2026-12-07 14:29:35 UTC

A further read-only query shows webhook ingestion is still accumulating failures:

- Total webhook events: **11,625**
- Failed: **11,026**
- Unmatched: **598**
- Processed: **1**
- Processing: **0**
- GitHub installation mappings / repositories / workflow runs: **0 / 0 / 0**
- All records still reference installation ID `189071137`.
- The oldest unmatched event reaches its three-day age cutoff at **2026-12-07 16:10:50 UTC**, approximately **1 hour 41 minutes** after this snapshot. No unmatched records were yet older than the three-day limit at the time of this query.

This confirms the failed-delivery stream is still growing while the installation is unmapped. The recovery endpoint in PR #55 is not deployed; do not attempt replay until the correct installation mapping is established and the controlled replay code is approved and deployed.
