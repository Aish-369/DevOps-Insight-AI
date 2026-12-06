# Production Readiness Register

Last reviewed: 2026-12-06  
Repository: `Aish-369/DevOps-Insight-AI`  
Audited integrated branch: `main`  
Audited main commit: `59cd017e81887bfef2aa022f0b1d11a02a07e75e`  
Supabase project: `mtrmvvtobbbjusiteyvp`

This register separates source-code/CI verification, hosted deployment, and real provider acceptance. A green build or ACTIVE Edge Function does not prove that GitHub ingestion, failure analysis, invitations, alerts, or cross-workspace isolation works end to end.

## Current verified baseline

### Repository and deployment

- The default branch is `main`; the audited head is `59cd017e81887bfef2aa022f0b1d11a02a07e75e`.
- Commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e` is a normal revert of the accidental workflow-only commit `9186c2094337fc4b580849005aafb3a1edae93ba`. The revert removes `.github/workflows/supabase-local-stack-security-ci.yml` from main without rewriting history.
- Current main GitHub Actions checks passed: Frontend quality gates, Deno Edge Function checks, and PostgreSQL RLS/privilege integration tests (3/3).
- Vercel Hobby production deployment for the exact main commit above is `READY`; production alias: https://dev-ops-insight-ai.vercel.app. Deployment record: https://vercel.com/aishwarya-pawar-s-projects/dev-ops-insight-ai/Bau6hsKHA6W8GyBAH8F8D2aMjyXm.
- PR #45 remains open, draft, and unmerged. Its six workflow files passed on head `e63c60fe0af39398bb0f670097a22f1e98e8b2d7`; its Vercel preview check failed with a provider build-rate-limit/upgrade message. GitHub compare reports 155 commits ahead and 2 behind current main; the two commits behind are a normal workflow add/revert pair and comparison from the old base to current main shows zero changed files. The long commit history still needs review; do not rewrite or rebase blindly. No paid upgrade was made.
- Open work relevant to production readiness: PRs #39 through #48. None is treated as merged merely because its checks passed.

### Hosted Supabase inventory — read-only

- Project status: `ACTIVE_HEALTHY`; PostgreSQL 17.11; region `ap-northeast-1`.
- Hosted migration history contains 12 records:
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
- **Migration history alignment is BLOCKED:** the two hosted Team Chat versions above do not match the checked-in filenames `20261204153000_create_workspace_team_chat.sql` and `20261205120000_team_chat_collaboration_features.sql`. The hosted SQL bodies were not available for byte-for-byte comparison. Do not run `supabase db push`, reset production, edit applied migrations, or fabricate migration-history rows.
- All 26 application tables (25 in `public`, one in `private`) have RLS enabled. No `anon` table grants were found on those application tables. Authenticated grants exist only on selected tables/operations; `service_role` has server-side access.
- `private.api_rate_limits` has RLS enabled and no policies; read-only grants inspection found no `anon` or `authenticated` table grants. This is currently deny-by-default, not evidence of client exposure.
- Nine inspected application `SECURITY DEFINER` functions have an empty `search_path`. Private membership predicates are executable by authenticated users; internal helpers are not directly executable by client roles; the AI quota and API rate-limit RPCs are restricted to `service_role`.
- No application views were found in `public` or `private`.
- The Auth `on_auth_user_created` trigger exists. The read-only inventory returned four Auth users and four profile rows.
- Hosted application row counts: one team, one team member, one invitation, zero GitHub installation mappings (one distinct installation ID in webhook events; ten callback states expired and unconsumed), zero synced repositories, and zero workflow runs.
- Storage has zero buckets and zero objects. Storage system tables have RLS enabled; no application Storage policies were found. The application currently has no configured Storage workflow.
- All 11 repository Edge Functions are present in the hosted project and report `ACTIVE`. Their gateway `verify_jwt` setting is false; user-facing handlers must therefore retain their own bearer-token validation and role checks, while webhook and scheduler endpoints must retain their separate signature/secret validation.

### GitHub integration and webhook state

The live webhook table contained 9,250 records at 2026-12-06 15:02 UTC:

| Status | Last error | Records |
|---|---|---:|
| failed | `INSTALLATION_NOT_MAPPED` | 8,650 |
| unmatched | `INSTALLATION_NOT_MAPPED` | 598 |
| processed | none | 1 |

There are zero hosted GitHub installation mappings, zero repositories, and zero workflow runs. Webhook rows contain one distinct installation ID. The installation-state table has 10 rows: 10 expired, zero consumed and zero active unconsumed. At the snapshot, all 8,650 failed and 598 unmatched rows had `INSTALLATION_NOT_MAPPED`; all 9,250 rows had one attempt and none were dead-lettered. GitHub does not automatically retry failed webhook deliveries. PR #44 now integrates PR #39's explicit owner/admin-only single-delivery replay API with idempotency, audit logging, a three-day window, an eight-attempt cap and a two-minute cooldown, but it is unmerged/undeployed and cannot run until installation ownership exists. Do not replay or delete the production backlog without separate approval.

### Deployed Edge Function source parity

- 10 of 11 deployed entrypoint files match current main byte-for-byte.
- The deployed `github-webhook` handler differs only by six relative import paths due to packaging; its shared webhook/auth/http/rate-limit files match main.
- Deployed `complete-github-installation` v5, `sync-github-installation` v4 and `github-webhook` v5 match main, confirming the ownership risks are present in hosted code.
- Deployed `analyze-failed-run` v6 (updated 2026-12-04) uses `ci-rules-v2` and omits the optional provider, while main uses `ci-rules-v3` and includes it. The production analyzer is stale.
- No Git commit SHA is included in Supabase function metadata; source-file comparison was used.

### Realtime authorization

- `realtime.messages` is RLS-enabled but has no policies.
- `TeamChatPage.tsx` joins a public channel and uses Broadcast typing and Presence. `IncidentChatPage.tsx` uses a public channel for Postgres Changes only.
- Supabase documents that when "Allow public access" is enabled (the default), public channels skip RLS authorization. The current project-level setting is not exposed and remains NOT VERIFIED.
- Table-level Postgres Changes still use the RLS policies on `team_messages` and `incident_messages`; the finding is limited to presence/typing metadata and spoofing, not confirmed message-body exposure.
- Before production: add membership-scoped policies to `realtime.messages`, set the client channels private, and disable "Allow public access". This project setting requires separate approval. Do not ALTER `realtime.messages`; RLS is already enabled and Supabase has locked the Realtime schema.

### Supabase Advisor findings

- Security WARN: leaked-password protection is disabled. The current Supabase Free plan limitation is documented; do not upgrade or enable paid billing to clear this warning.
- Security INFO: `private.api_rate_limits` has RLS enabled without policies. No client table grants were found, so this is deny-by-default.
- Performance INFO: eight foreign-key relationships are reported without covering indexes. PR #45 proposes seven indexes and documents why the composite `incident_messages` FK should be covered by an existing index; verify that exact claim in disposable PostgreSQL before treating all eight warnings as resolved.
- Performance INFO: 27 indexes are reported unused. Do not drop them without representative production query traffic.
- Performance WARN: `teams` has two permissive authenticated SELECT policies (`teams_select_member`, `teams_select_owner`). The owner policy supports reading the row returned by workspace creation; any consolidation must preserve that behavior and pass regression tests.

## Verified findings and severity

| ID | Severity | Finding | Current disposition |
|---|---|---|---|
| AUD-01 | HIGH | Installation, repository, workflow-run and workflow-job ownership updates use check-then-upsert/global-ID conflict patterns. These patterns were confirmed in deployed Edge Function source. | PR #44 consolidates PR #43 ownership-safe installation handling with webhook/repository/run/job fixes and PR #39/42/48 work. Its integrated Frontend, Deno Edge Function and PostgreSQL security CI passed 3/3 (124 Deno tests, 12 Playwright tests). Original PRs #39, #42, #43 and #48 remain open and unmerged; do not merge them independently. PR #44's earlier Deno formatting-only failure was corrected; Vercel preview is blocked by provider build-rate limit. |
| AUD-02 | HIGH | GitHub ingestion is not operationally accepted: 9,248 deliveries are failed/unmatched due to missing installation mapping; no installation, repository, or workflow run exists. | Requires a controlled GitHub App installation and live acceptance. PR #44 integrates PR #39's explicit replay controls but cannot create the missing installation mapping; the endpoint is not deployed. |
| AUD-03 | HIGH | Hosted migration versions and checked-in Team Chat migration filenames differ. | BLOCKED pending safe reconciliation. Never blindly push or rewrite history. |
| AUD-04 | MEDIUM | Eight unindexed-FK advisor findings, 27 unused-index notices, and one multiple-permissive-policy warning remain. | PR #45 proposes additive indexes. No production migration or index deletion has occurred. |
| AUD-05 | MEDIUM | All Edge Functions disable gateway JWT verification. | This is intentional only because handlers perform their own authentication. Per-function negative tests and live acceptance remain incomplete. |
| AUD-06 | MEDIUM | Root `src/` duplicates `frontend/src/`; 17 of 30 paired source files differ. | Root package scripts and CI build `frontend/`; Vercel's configured root directory was not exposed by the read-only deployment metadata. Do not delete the duplicate until project root configuration is confirmed. |
| AUD-07 | MEDIUM | Optional Cloudflare Workers AI provider can be invoked when all three server-side provider settings exist. | Secret values were not read. Confirm the provider remains unconfigured unless its usage is explicitly accepted within the zero-cost policy. Default diagnostics are deterministic rules, not an LLM. |
| AUD-08 | MEDIUM | Deployed `analyze-failed-run` v6 is behind main: ruleset v2 vs v3 and optional provider code absent. | Deploy only after review and separate explicit approval. |
| AUD-09 | LOW | Readiness docs contained stale migration and webhook counts. | Updated on the documentation branch. |
| AUD-10 | LOW / ACCEPTED | Supabase leaked-password protection is disabled on the Free plan. | Documented plan limitation; no paid upgrade authorized. |
| AUD-11 | MEDIUM | Team Chat uses a public Realtime channel for presence/typing; `realtime.messages` has no policies and project-level public access setting is unverified. | PR #47 integrates PR #41 bounded history with membership-scoped policies and private channels; latest CI passed 3/3 (89 Deno tests, 11 Playwright tests and disposable PostgreSQL policy tests). No Realtime WebSocket acceptance or production setting change has occurred. |
| AUD-12 | HIGH | Invitation acceptance and revocation are separate non-transactional operations; a concurrent revoke can race with membership insertion. | PR #45 adds row-locked transactional RPCs and concurrency tests; not deployed. |
| AUD-13 | MEDIUM | GitHub installation callback consumes one-time state before mapping persistence; a database failure can make the callback non-retryable. | PR #44 integrates PR #43's state-claim release, ownership-safe insertion and audit-write checks; integrated CI passed 3/3, not deployed. |
| AUD-14 | MEDIUM | Webhook status-update PostgREST errors are ignored in main; a handler can acknowledge HTTP 200 without persisting processed state. | PR #44 adds checked status transitions, ownership-safe reconciliation and fail-closed pagination; its previous Deno run failed formatting checks in two touched files; formatting was corrected and latest Frontend, Deno and PostgreSQL security CI passed 3/3. Not deployed. |
| AUD-15 | MEDIUM | Team Chat message updates do not make workspace/reply/pin metadata immutable; direct PostgREST updates can move own messages across workspaces or spoof pin attribution. | PR #45 adds a metadata-guard trigger and stricter grants; not deployed. |
| AUD-16 | MEDIUM | Team Chat loads the oldest 100 messages and merges realtime messages without a bounded history window; reaction/read receipt fetches are unbounded. | PR #47 integrates PR #41's latest-100 bounded history, realtime merge cap, scoped extras and typing debounce with private channels; CI passed 3/3 (89 Deno tests, 11 Playwright tests). PR #41 remains open and unmerged. |
| AUD-17 | LOW | GitHub App Connect/Sync controls are visible to members although backend requires owner/admin. | PR #46 adds role-aware controls, a workspace-scoped Dashboard/Pipelines/Repositories source of truth, bounded pagination, a separate public GitHub Explorer and stale-data clearing on workspace switches. Both lockfiles use patched `minimatch@11.0.10`; frontend CI enforces low-severity audit findings and reports zero vulnerabilities. Latest Frontend, Deno and PostgreSQL security CI passed 3/3. Vercel preview rate-limited, not merged. |
| AUD-18 | LOW | Team Chat presence keys and typing sender IDs are client-supplied; a workspace member can spoof another member's online/typing indicator. | Limited to presence/typing metadata within the same workspace; no message-body or cross-workspace exposure established. Treat as untrusted UI metadata or redesign with server-verifiable sender identity. |
| AUD-19 | LOW / PARTIALLY VERIFIED | Vercel SSO protection is enabled with `all_except_custom_domains`; the verified `dev-ops-insight-ai.vercel.app` domain is assigned to Production. Vercel documents that Standard Protection leaves production domains public while protecting previews/generated deployment URLs. | Metadata indicates the production alias should be public. A clean unauthenticated browser check remains outstanding. No protection setting change is indicated or made. |
| AUD-20 | MEDIUM | GitHub primary API rate-limit reset header is ignored; requests can exhaust short retries and return a generic 502 instead of an actionable retry window. | PR #44 integrates PR #48's `X-RateLimit-Reset` handling, `503 GITHUB_RATE_LIMITED` and `Retry-After`; integrated CI passed 3/3, not merged. |
| AUD-22 | MEDIUM | Direct PostgREST writes for Team Chat/Incident Chat bypass Edge Function rate limiting on main. | FIXED IN UNMERGED PR #47: database-side per-user triggers limit messages (30/minute), reactions (60/minute) and read receipts (120/minute); empty search_path, fail-closed auth and disposable PostgreSQL 30/31 regression passed. Not deployed. |

No CRITICAL vulnerability was confirmed in this baseline review. This is not a statement that the application is production safe; HIGH multi-tenant, invitation-race and operational blockers plus MEDIUM callback, webhook-persistence, Team Chat metadata and Realtime gaps remain.

## Test and deployment evidence

### Main commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e`

- [Frontend CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/47648827495): passed. Workflow includes npm audit, Vite security floor, unit scripts, ESLint, TypeScript, production build and Playwright browser regression.
- [Edge Functions CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/47648827410): passed. Workflow includes frozen Deno dependencies, type checks, lint, format and unit tests.
- [Database Security CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/47648827433): passed. Workflow applies the checked-in migration set to disposable PostgreSQL and runs SQL security tests. This is not a production migration or hosted acceptance test.
- [Vercel production deployment](https://vercel.com/aishwarya-pawar-s-projects/dev-ops-insight-ai/Bau6hsKHA6W8GyBAH8F8D2aMjyXm): READY for the exact main commit.

- [PR #44 consolidated GitHub integration CI](https://github.com/Aish-369/DevOps-Insight-AI/pull/44): integrated head passed Frontend, Edge Functions and Database Security 3/3; 124 Deno tests, PostgreSQL replay security assertions and 12 Playwright tests. Vercel preview remains rate-limited. Open/unmerged.
- [PR #47 consolidated Team Chat CI](https://github.com/Aish-369/DevOps-Insight-AI/pull/47): integrated head passed Frontend, Edge Functions and Database Security 3/3; 89 Deno tests, 11 Playwright tests, message-window/foundation assertions and PostgreSQL Realtime policy tests. Vercel preview remains rate-limited. Draft/open/unmerged.
- [PR #45](https://github.com/Aish-369/DevOps-Insight-AI/pull/45): six workflow files passed on head `e63c60fe0af39398bb0f670097a22f1e98e8b2d7`; Vercel preview remains blocked by a provider build-rate-limit failure. The branch is 155 commits ahead and 2 behind main; the two commits behind are a normal workflow add/revert pair and comparing the old base with current main shows zero changed files. The commit history still needs review; do not rewrite or rebase blindly.

## Explicitly not verified

- Live signup/email verification/password reset/session expiry/logout against production.
- Owner/admin/member API authorization and cross-workspace denial with separate live accounts.
- GitHub App callback/installation on a controlled test repository.
- Invalid webhook signature rejection and valid signed event persistence/deduplication in the hosted project.
- Recovery of the 9,248 failed/unmatched deliveries.
- End-to-end failure-log retrieval, secret redaction, deterministic diagnosis, unknown-case handling, and any optional AI provider configuration.
- Alert scheduler secrets/configuration, actual dispatch, email/Telegram verification and provider delivery.
- Browser-level Team Chat multi-user behavior and private Realtime authorization against production; PR #47's SQL fixture is not a full Realtime WebSocket test.
- Representative production performance/load tests, retention policy and backup-restore drill.
- Vercel project's configured root directory and environment-variable inventory. Secret values must not be read or copied into source.

## Safety boundary

This baseline used GitHub read APIs, Vercel deployment metadata, Supabase project/migration/function inventories, advisor results, and read-only SQL SELECT queries. No production DDL/DML, migration, Auth setting, secret, Edge deployment, webhook replay, alert dispatch, resource deletion, merge, or production deployment was performed.

## Release decision

**NOT PRODUCTION READY.** Main builds and deploys, but multi-workspace ownership fixes are unmerged, GitHub ingestion is not accepted, migration history is not reconciled, and live auth/RBAC/provider acceptance is incomplete. Keep PR #45 open and unmerged.


### Updated operational snapshot — 2026-12-06 15:02 UTC

- `webhook_events`: 8,650 failed + 598 unmatched + 1 processed + 1 processing = 9,250 total. All 9,248 failed/unmatched events have one attempt, `dead=false`, and one distinct installation ID.
- Event breakdown: workflow_run 3,919 failed/253 unmatched/1 processing; workflow_job 3,734/252; push 491/54; pull_request 506/37; installation_repositories 0/2; installation 1 processed.
- Hosted installation mappings, repositories and workflow runs remain 0; callback states remain 10 expired and 0 active.
- Oldest unmatched event: `2026-12-04 16:10:50 UTC`; three-day replay cutoff: `2026-12-07 16:10:50 UTC` (about 25h08m after snapshot). Replay code is not deployed.
- Deployed analyzer is Edge Function v6/rules v2; main is rules v3. Main uses deterministic rules with an optional Cloudflare Workers AI provider path; no OpenAI/Anthropic call was found. The deployed analyzer omits the optional provider path. No live workflow data exists to validate diagnosis.
- PR #44 consolidates GitHub fixes from PRs #39/#42/#43/#48 and passes 3/3 CI (124 Deno tests, DB replay security tests, 12 Playwright tests). PR #47 consolidates PR #41 Team Chat performance with private Realtime and database write limits and passes 3/3 CI (89 Deno tests, 11 Playwright tests, DB Realtime/rate-limit tests). Both remain unmerged.


### Deployment and active-frontend evidence

- Main production deployment: `READY` for `59cd017e`; SSO is enabled for all configured `.vercel.app` domains, and no custom domain is configured.
- Latest PR-head Vercel checks are blocked; currently available READY preview deployments are stale for PRs #44/#45/#47, and PR #46 has no preview. No paid plan upgrade was made.
- Root package scripts delegate to `frontend`; the duplicate root `src/` tree contains a “Workspace settings are coming soon” notice, but the active `frontend/src/pages/TeamsPage.tsx` does not. Deployment file-tree proof is unavailable; do not delete the duplicate until build-root verification is complete.
