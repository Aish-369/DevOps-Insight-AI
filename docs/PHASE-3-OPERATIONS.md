# Production Operations and Acceptance Guide

**Audit snapshot:** 2026-12-06 (read-only)  
**Repository:** `Aish-369/DevOps-Insight-AI`  
**Audited main commit:** `59cd017e81887bfef2aa022f0b1d11a02a07e75e`  
**Supabase project:** `mtrmvvtobbbjusiteyvp`  
**Production URL:** https://dev-ops-insight-ai.vercel.app

> **Release decision: NOT PRODUCTION READY.** This guide records the current hosted state and the remaining acceptance gates. It is not authorization to change production.

## 1. Current platform state

- Supabase project: `ACTIVE_HEALTHY`, PostgreSQL 17.11, region `ap-northeast-1`, Free plan.
- Vercel production deployment for the audited main SHA: `READY`, Hobby plan.
- All 11 deployed Supabase Edge Functions report `ACTIVE`; all have gateway `verify_jwt = false` and rely on application-level bearer/JWT validation, GitHub webhook HMAC validation, or scheduler-secret validation.
- Main GitHub Actions: Frontend CI, Edge Functions CI and Database Security CI passed 3/3.
- Main contains the known ownership and transaction risks described in `docs/PRODUCTION-READINESS-AUDIT-2026-12-06.md`.
- PRs #39–#48 are open and unmerged. Their changes are not live until reviewed and merged; production deployments require separate approval.
- Vercel preview builds for PRs #45 and #46 were blocked by a provider build-rate-limit/upgrade message. No paid upgrade was made.

The production deployment being READY proves that Vercel completed a deployment; it does not prove the application flows, GitHub ingestion, alert delivery, AI analysis, backup/restore or mobile/accessibility behavior have passed live acceptance.

## 2. Hosted database and migration history

The hosted project has 12 migration records:

1. `20261112100118_create_team_workspace_foundation`
2. `20261125111227_secure_workspace_data_plane`
3. `20261125111400_index_phase3_foreign_keys`
4. `20261125111523_restrict_sensitive_workspace_columns`
5. `20261125111715_deny_client_access_to_internal_tables`
6. `20261125134153_reliable_event_delivery`
7. `20261125134241_index_workflow_run_attempts_fk`
8. `20261204122241_enable_rls_private_api_rate_limits`
9. `20261204134008_create_realtime_incident_chat`
10. `20261204140926_allow_owner_to_select_new_workspace`
11. `20261205090540_create_workspace_team_chat`
12. `20261205101946_team_chat_collaboration_features`

**Historical discrepancy:** the two hosted Team Chat versions do not match the checked-in repository filenames:
- Hosted `20261205090540_create_workspace_team_chat` vs repository `20261204153000_create_workspace_team_chat.sql`.
- Hosted `20261205101946_team_chat_collaboration_features` vs repository `20261205120000_team_chat_collaboration_features.sql`.

Hosted SQL bodies were not available for byte-for-byte comparison. Preserve the applied migration history. Do not rename or edit applied historical migrations, fabricate migration rows, reset production, or run `supabase db push`. Reconcile the exact SQL bodies and resulting schema before proposing any forward-only migration.

The current repository also contains PR #45 migrations (invitation/membership RPCs, function privileges, Team Chat metadata hardening and FK indexes). Those PR migrations are **not applied** to the hosted project.

## 3. Database security and current row counts

Read-only catalog and SQL checks found:

- 26 application tables: 25 in `public`, one in `private`; all have RLS enabled.
- No `anon` table grants were found on the application tables.
- `private.api_rate_limits` has RLS enabled without policies and no anon/authenticated table grants (deny-by-default).
- Nine inspected application `SECURITY DEFINER` functions have an empty `search_path`.
- No public/private application views were found.
- The `teams` table has separate permissive member and owner SELECT policies. The owner policy is retained for owner workspace creation/INSERT RETURNING behavior; any consolidation needs regression-tested replacement behavior.
- Eight unindexed foreign-key advisor findings and 27 unused-index notices remain. Do not add or drop indexes on production from advisor output alone.
- Leaked-password protection is disabled; Supabase Advisor reports this as a warning on the current Free plan. No paid upgrade is authorized.

Current aggregate application data:
- Auth users: 4; profiles: 4.
- Teams: 1; team members: 1; invitations: 1.
- GitHub installation mappings: 0; synced repositories: 0; workflow runs: 0; pending workflow jobs: 0.
- Alert channels: 0; alert rules: 0; sent alerts: 0.
- Failure analyses: 0; analysis feedback: 0.
- Team Chat messages: 1; incident messages: 0; activity events: 0; team audit events: 1.
- Storage buckets and objects: 0.

These are aggregate counts only; no user email, token, secret or message body was retrieved.

## 4. GitHub App and webhook operations

Current read-only webhook snapshot at 2026-12-06 13:32:15 UTC:

| Event status | Error | Count |
|---|---|---:|
| failed | `INSTALLATION_NOT_MAPPED` | 7,125 |
| unmatched | `INSTALLATION_NOT_MAPPED` | 598 |
| processed | none | 1 |
| **Total** | | **7,724** |

The 7,724 event rows reference one distinct installation ID. All have one recorded attempt and `dead = false`. There are zero installation mappings, repositories and workflow runs. The installation-state table has 10 rows: all 10 are expired; zero are consumed and zero are active/unconsumed.

Event breakdown:
- `workflow_run`: 3,270 failed + 253 unmatched.
- `workflow_job`: 3,089 failed + 252 unmatched.
- `push`: 388 failed + 54 unmatched.
- `pull_request`: 378 failed + 37 unmatched.
- `installation_repositories`: 2 unmatched.
- `installation`: 1 processed.

The installation webhook event was processed, but no workspace installation mapping was created. The callback states expired without being consumed. The exact reason is **NOT VERIFIED**; do not infer that the GitHub App callback URL, login session, private key or GitHub settings are correct.

The hosted `github-webhook`, `complete-github-installation` and `sync-github-installation` source matches the audited main implementation (the webhook handler has only package-relative import-path differences). The deployed code therefore contains the workspace ownership races described in PRs #43 and #44. Main also treats legacy `unmatched` missing-installation deliveries as terminal duplicates; PR #39 makes that specific case retryable.

**Recovery sequence after the ownership fixes are approved and deployed:**
1. Complete a controlled GitHub App installation through the production UI using the correct signed-in owner/admin account.
2. Verify the installation mapping and repository sync through read-only database queries.
3. Verify one valid signed webhook, one duplicate delivery, one unauthorized signature rejection, and one workflow failure event.
4. Redeliver eligible GitHub webhook deliveries from GitHub's delivery UI only after mapping and ownership are confirmed.
5. Confirm workflow runs/jobs and the resulting failure analysis before enabling alerts.
6. Do not manually insert installation mappings, edit webhook rows, or replay events with SQL.

## 5. Edge Function deployment parity

All 11 deployed functions report ACTIVE. Read-only source comparison found:

- Ten deployed function entrypoint files are byte-identical to current main.
- The deployed `github-webhook` handler differs only by six relative import paths due to function packaging; its shared webhook-delivery, webhook-security, auth, HTTP and rate-limit files match main.
- Deployed `complete-github-installation` v5, `sync-github-installation` v4 and `github-webhook` v5 match main. Their ownership races are live.
- Deployed `analyze-failed-run` v6 (updated 2026-12-04) is stale: it uses `ci-rules-v2` and has no optional AI provider code. Main uses `ci-rules-v3` and contains an optional Cloudflare Workers AI fallback.
- Supabase function metadata does not expose a Git commit SHA. The file-content comparison is the available parity evidence.

The `verify_jwt = false` gateway setting is safe only while every user-facing handler validates the bearer token with Supabase Auth and applies team-role checks. The webhook must validate the raw-body HMAC; the scheduler must validate its high-entropy scheduler secret. Do not remove those checks.

## 6. Authentication and authorization

The frontend source implements:
- Email/password signup and login.
- GitHub OAuth login.
- Auth callback code exchange and safe internal redirect allow-list.
- Password-reset request and recovery-session validation.
- Session persistence and automatic token refresh through Supabase JS.
- Logout and protected-route checks using `auth.getUser()`.

These are source-level findings, not proof of live Supabase Auth settings. Email confirmation requirements, redirect allow-list, session lifetime, password policy, provider configuration and production recovery-email delivery were not read or live-tested in this audit. Do not change Auth settings or secrets without separate approval.

The invitation acceptance/revocation and membership role-change paths on main are not transactional. A concurrent invitation revoke can race with acceptance and membership insertion. PR #45 adds row-locked transactional RPCs and same-transaction audit writes; those changes are not deployed.

## 7. AI diagnostics and cost controls

- Hosted workflow runs: 0; hosted failure analyses: 0. No live end-to-end AI/diagnostic result has been accepted.
- The deployed analyzer v6 uses deterministic `ci-rules-v2`; it does not include the optional AI provider.
- Current main uses deterministic `ci-rules-v3` by default and has an optional Cloudflare Workers AI fallback only when `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AI_MODEL` are configured.
- Secret values were not read, so provider configuration is **NOT VERIFIED**. Keep the optional provider disabled unless current pricing, quotas and payment-method requirements are confirmed to satisfy the strict zero-cost requirement.
- The analyzer bounds log input, redacts known secret formats, validates provider output and retains deterministic fallback behavior. It must not present unknown results as proven root causes.

Do not add OpenAI, Vercel AI Gateway, paid model credentials, billing, payment methods or autopay. If a free quota is reached, return a clear unavailable/limit state.

## 8. GitHub API rate limits

Main `fetchWithRetry` handles `Retry-After` for secondary limits and short transient failures, but does not honor `X-RateLimit-Reset` for primary `403` rate-limit responses. Callers map those responses to a generic `502`, so the UI has no reliable retry window. PR #48 proposes reset-header handling and an actionable `503 GITHUB_RATE_LIMITED` response with unit tests; latest head passed Frontend, Deno and PostgreSQL security CI 3/3, but the change is not merged.

## 9. Alerts and scheduler

Hosted state currently has zero alert channels, zero alert rules and zero sent alerts. No scheduled run was returned for the audited main SHA. The scheduled workflow exists, but scheduler secret configuration and actual delivery are **NOT VERIFIED**.

Email/Telegram providers are optional and may have provider-specific free quotas or payment requirements. Do not enable a provider until its cost, quota, sender/bot configuration and failure behavior are confirmed. The app must not silently fall back to a paid provider.

## 10. Team Chat and Realtime

- The hosted `realtime.messages` partitioned table has RLS enabled but no policies.
- `TeamChatPage` currently joins a public channel and uses Broadcast typing plus Presence. `IncidentChatPage` uses a public channel for Postgres Changes.
- Supabase documents that public channels skip RLS authorization when project-level "Allow public access" is enabled (the default). The current project's setting was not exposed by the connector and is **NOT VERIFIED**.
- Postgres Changes on `team_messages` and `incident_messages` still apply the source tables' RLS policies; the current finding is public presence/typing metadata and spoofing, not proven message-body exposure.
- PR #47 implements membership-scoped RLS policies on `realtime.messages`, `private: true` channels and database-side chat write limits. Its latest head passed all three CI workflows, including disposable PostgreSQL assertions for all chat throttling triggers and the 30/31 message limit. A full Realtime WebSocket join remains unverified. Before production, verify that handshake in a local Supabase stack and disable "Allow public access" in Realtime Settings. The project-level setting change requires separate approval. Do not ALTER the Realtime schema or create objects inside it; only supported RLS policy changes should be considered.
- Main Team Chat loads the oldest 100 messages and merges realtime inserts without a bounded window. PR #41 fixes the latest-100 window and scopes extras; it is open and unmerged.
- PR #45 adds immutable Team Chat metadata checks and stricter grants; it is open and unmerged.

The private-channel policy in PR #47 limits channel access to workspace members, but presence keys and typing `user_id` values remain client-supplied. A malicious member can spoof another member's online/typing indicator inside that workspace. This is low-severity UI metadata spoofing, not message-body or cross-workspace data exposure.

### Direct chat write rate limiting

Team Chat and Incident Chat still write directly through PostgREST on main, where no database-side message-rate trigger is deployed. PR #47 fixes this in its unmerged branch using per-user triggers (30 messages/minute, 60 reactions/minute, 120 read receipts/minute) and disposable PostgreSQL regression tests. Keep this release gate open until PR #47 is reviewed and its migration is applied under explicit approval.

## 11. Frontend, CI/CD and deployment

- A static source scan of 18 page files found no `href="#"` placeholder links, TODO/FIXME markers or explicit mock/fake-data labels. This does not replace browser-level click testing.
- The frontend CI runs dependency audit, Vite security floor, foundation/role/workspace tests, ESLint, TypeScript, production build and Playwright auth smoke tests.
- Main Playwright coverage is limited to authentication smoke flows; invitation, team management, Team Chat, alerts, GitHub App callback, mobile and accessibility journeys are not fully browser-tested.
- PR #42 adds a GitHub App callback query-preservation regression test. PR #46 adds role-aware Connect/Sync visibility and role-helper tests; its frontend, Edge and database CI passed. PR #46's Vercel preview was rate-limited.
- The checked-in frontend Vercel configuration provides SPA rewrites but no explicit security response headers. Vercel project-level response headers and the live browser response were not verified.
- Vercel production deployment for main SHA `59cd017e81887bfef2aa022f0b1d11a02a07e75e` is READY. Preview deployment failures are provider quota blockers; do not upgrade.
- GitHub branch protection settings could not be read (API returned 403); required-review/required-check enforcement is **NOT VERIFIED**.
- The Vercel project's configured root directory was not exposed by the available metadata; do not delete root `src/` duplicates until this is confirmed.

### Vercel public production access gate

Vercel project metadata reports `ssoProtection.enabled = true` and `deploymentType = all_except_custom_domains`. Only Vercel-managed `.vercel.app` domains are configured; no custom domain exists. The latest production deployment for main SHA `59cd017e81887bfef2aa022f0b1d11a02a07e75e` is READY, but anonymous access to the production URL has not been established and may be gated by Vercel Authentication.

If this is intended to be a public SaaS, verify the production URL in a clean unauthenticated browser. Vercel's Standard Protection scope protects previews while leaving the production domain public; changing to it requires separate approval. This setting can be changed on Hobby without a paid upgrade. No protection setting was changed.

## 12. Observability, backup and recovery

- Edge Functions use bounded error responses and avoid returning stack traces/database/provider response bodies to browsers.
- Audit writes on main are best-effort in several operations; PR #45 makes invitation/member lifecycle audit writes transactional.
- No app-level correlation ID, external error-tracking service, dedicated health-check endpoint, representative load test or incident-recovery drill was verified.
- No backup/restore drill was performed in this audit. Confirm the Free-plan backup capabilities and retention in Supabase's current project settings, document an export/restore runbook, and perform a restore test in a disposable environment before production acceptance.
- Do not claim recovery readiness from the existence of a backup setting alone.

## 13. PR integration and merge sequencing

The open branches contain overlapping files and must not be merged independently without integration:

- PR #44 now contains the combined PR #39 retry/replay and original PR #44 workspace-safe handler changes. Keep PR #39 open as a source PR; do not merge it independently.
- PR #47 now contains the combined PR #41 bounded-history/performance changes and private-channel changes; its integrated CI passed.
- PR #44, PR #45 and PR #47 all modify `.github/workflows/database-security-ci.yml`. Reconcile webhook replay, transactional invitation/member hardening and private-Realtime migration/test steps before merging; PR #45 also adds the local Supabase stack workflow and transaction tests.
- PR #43 and #48 are integrated into PR #44; PR #46 remains a separate workspace dashboard and role-gating change.
- Keep PR #40 documentation last so its audit snapshot reflects the final integrated branches.

Do not merge PR #45 until its 155-ahead/2-behind commit-history shape is reviewed, the historical migration discrepancy is reconciled and the hosted migration/deployment plan is approved. The two commits behind main are a net-zero workflow add/revert pair (zero changed files), but no history rewrite is authorized. Do not deploy Edge Functions or apply migrations without separate approval.

## 14. Required release gates

- [ ] Review the consolidated PR #44 GitHub integration fixes (including source work from PRs #39, #42, #43 and #48); merge only after full diff review and hosted non-production acceptance.
- [ ] Review PR #45 transactional invitation/member operations, Team Chat metadata hardening, function privileges and FK indexes. Keep it open until migration history and hosted acceptance plans are reconciled.
- [ ] After PR #44 is reviewed/deployed under separate approval and a valid installation mapping exists, plan controlled GitHub redelivery; do not replay the production backlog before that.
- [ ] Complete a controlled GitHub App callback and prove one installation mapping, repository sync, signed webhook, dedupe and failure analysis.
- [ ] Reconcile the two Team Chat migration version mismatches without rewriting applied history.
- [ ] Generate and test the Realtime authorization migration locally; obtain separate approval before disabling production "Allow public access".
- [ ] Verify live Auth settings and the Owner/Admin/Member matrix with separate test accounts.
- [ ] Test invitations, revocation races, Team Chat, incident chat, alerts and GitHub callback in browser-level tests. PR #47's 11 Playwright tests and database-side chat write throttling tests pass; live Realtime WebSocket acceptance remains outstanding and the migration is not deployed.
- [ ] Test real failure-log ingestion and deterministic diagnosis; verify optional Cloudflare Workers AI remains unconfigured under the zero-cost policy. Deployed analyzer v6 is stale (rules v2 vs main v3).
- [ ] Verify alert provider and scheduler configuration, then perform a controlled test delivery.
- [ ] Run representative performance tests and a backup/restore drill.
- [ ] Verify branch protection, Vercel root directory, security headers, responsive behavior and accessibility.
- [ ] Re-run all CI on the final reviewed PR heads.
- [ ] Obtain separate explicit approval before production migrations, Auth/Realtime settings, secrets, Edge deployment, production deployment or PR merge.

## 15. Non-negotiable safety boundaries

This audit used GitHub source/PR/check APIs, Vercel deployment metadata, Supabase project/function/migration/advisor inventory and read-only SQL. No production DDL/DML, migration, Auth/Realtime setting, secret read/change, Edge deployment, webhook replay, alert dispatch, merge, force-push, reset, resource deletion or paid-plan upgrade was performed.

**Final status: NOT PRODUCTION READY.** Use `docs/PRODUCTION-READINESS-REGISTER.md` and `docs/PRODUCTION-READINESS-AUDIT-2026-12-06.md` as the current evidence register.


## Time-sensitive webhook recovery window — 2026-12-06 15:02 UTC

Latest read-only production snapshot: 9,250 webhook rows (8,650 failed, 598 unmatched, 1 processed, 1 processing). All 9,248 failed/unmatched rows have one attempt, are not dead-lettered, and reference one installation ID. Hosted installation/repository/workflow-run mappings remain zero; ten callback states are expired and none are active. The oldest unmatched delivery was received at 2026-12-04 16:10:50 UTC; its three-day replay cutoff is 2026-12-07 16:10:50 UTC (~25h08m after the snapshot). PR #44's replay code is not deployed; do not attempt production replay until the safe installation path and replay endpoint are deployed under explicit approval.


## Vercel preview and public-access gate

The production deployment is READY for main SHA `59cd017e`, but SSO protection covers the configured `.vercel.app` domains and no custom domain exists. Latest PR-head Vercel checks are blocked; READY previews available for PR #44/#45/#47 are older commits and PR #46 has no preview. Do not use stale previews as acceptance evidence. No paid upgrade or protection change was made. Public access requires explicit approval to change SSO protection or configure a custom domain.
