# DevOps Insight AI — Production Readiness Audit

**Audit date:** 2026-12-06  
**Repository:** `Aish-369/DevOps-Insight-AI`  
**Baseline branch:** `main`  
**Baseline commit:** `59cd017e81887bfef2aa022f0b1d11a02a07e75e`  
**Audit work branch:** `audit/production-readiness-2026-12-06`  
**Supabase project:** `mtrmvvtobbbjusiteyvp`

## Executive assessment

The existing application is a React 19 / TypeScript 6 / Vite 8 frontend backed by Supabase Auth, PostgreSQL, RLS and Deno Edge Functions. GitHub App installation and webhooks provide repository/workflow ingestion. Failure diagnostics are deterministic log rules by default, with an optional Cloudflare Workers AI fallback when explicitly configured. Email and Telegram alerts are optional integrations.

The current main commit builds, passes its three GitHub Actions quality workflows, and has a READY Vercel production deployment. Read-only hosted function source retrieval also confirmed that the analyzer deployment is stale relative to main. The Supabase project is ACTIVE_HEALTHY and all 11 Edge Functions report ACTIVE.

**Release decision: NOT PRODUCTION READY.** Main contains verified multi-workspace ownership race patterns; hosted GitHub ingestion is not accepted and has a large installation-mapping backlog; hosted migration history does not align by filename with two repository migrations; and live authentication, authorization, provider and user-flow acceptance remains incomplete.

No CRITICAL vulnerability was confirmed in this baseline. HIGH findings below are sufficient to block controlled production acceptance.

## 1. Evidence snapshot

### Git and deployment

- Main head: `59cd017e81887bfef2aa022f0b1d11a02a07e75e`.
- This is a normal revert of `9186c2094337fc4b580849005aafb3a1edae93ba`; it removes the accidentally added Supabase local-stack workflow from main without rewriting history.
- Main CI: Frontend, Edge Functions and Database Security workflows all passed (3/3).
- Vercel production deployment for this exact main SHA: READY, project plan Hobby, alias https://dev-ops-insight-ai.vercel.app.
- PR #45 is still open/draft/unmerged. Six GitHub Actions checks passed on its feature head; its Vercel preview failed due to a provider build-rate-limit/upgrade message. No paid upgrade was made.
- PRs #39–#47 remain open; fixes in those PRs are not part of main until reviewed and merged.

### Hosted database and Supabase

- Project ACTIVE_HEALTHY; PostgreSQL 17.11; region `ap-northeast-1`.
- 12 hosted migration records exist. The hosted Team Chat versions `20261205090540` and `20261205101946` differ from repository filenames `20261204153000_create_workspace_team_chat.sql` and `20261205120000_team_chat_collaboration_features.sql`. Hosted SQL bodies were not available for byte-for-byte comparison.
- All 26 application tables (25 in `public`, one in `private`) have RLS enabled. No `anon` table grants were found on these application tables. Authenticated grants are limited to selected tables/operations.
- `private.api_rate_limits` has RLS enabled and no policies, but no anon/authenticated table grants; this is deny-by-default.
- Nine inspected application SECURITY DEFINER functions have empty `search_path`. No public/private application views were found.
- Auth trigger `on_auth_user_created` exists.
- Counts: 4 Auth users, 4 profiles, 1 team, 1 team member, 1 invitation, 0 GitHub installation mappings, 0 repositories, 0 workflow runs. One installation ID appears in webhook events; 10 callback-state rows are expired, none consumed and none active.
- Storage buckets and objects: 0. Storage system tables have RLS enabled; no application Storage policies or active Storage workflow were found. Alert channels: 0; alert rules: 0; alerts sent: 0; failure analyses: 0; activity events: 0; pending workflow jobs: 0; incident messages: 0. There is one Team Chat message and one team audit event.
- All 11 Edge Functions report ACTIVE. Gateway JWT verification is disabled for all; application-level bearer authentication and role checks must remain in each user-facing handler. Webhook HMAC and scheduler-secret validation must remain in their respective handlers.

### Webhook backlog

Read-only grouped counts from `public.webhook_events`:

| Status | Error | Count |
|---|---|---:|
| failed | `INSTALLATION_NOT_MAPPED` | 8,650 |
| unmatched | `INSTALLATION_NOT_MAPPED` | 598 |
| processed | none | 1 |

Total: 9,250 (snapshot observed at 2026-12-06 15:02 UTC). No installation mapping, repository sync or workflow run exists in the hosted project. No event was replayed, deleted or modified.

### Realtime authorization

- `realtime.messages` is a partitioned table with RLS enabled, but the hosted project has no policies on the `realtime` schema.
- `TeamChatPage.tsx` joins `team-chat-<team UUID>` as a public channel (no `config.private: true`) and uses Broadcast for typing plus Presence for online-user metadata. `IncidentChatPage.tsx` also uses a public channel, but only for Postgres Changes.
- Supabase's current Realtime documentation says public channels skip RLS authorization when the project's "Allow public access" setting is enabled (the default); anyone holding the publishable/anon key can subscribe and broadcast on a public topic. The current project's Realtime setting was not exposed by the connector and is **NOT VERIFIED**.
- Postgres Changes on `team_messages` and `incident_messages` still apply the tables' RLS policies, so this finding does **not** establish that message bodies are publicly readable. The confirmed concern is public presence/typing metadata and the ability to inject fake presence/typing if a topic is known.
- PR #47 integrates PR #41's bounded history/performance changes with membership-scoped policies on `realtime.messages` and `private: true` channels. Its latest head passed Frontend, Edge Functions and Database Security CI 3/3 (89 Deno tests, 11 Playwright tests and disposable PostgreSQL policy tests). The SQL policy fixture is not a full Realtime WebSocket handshake test. PR #47 is not merged/deployed and does not change the hosted "Allow public access" setting; that setting requires separate approval. Realtime schema is locked down; do not ALTER the table or create objects in the `realtime` schema. RLS policies on `realtime.messages` remain supported.

### Advisor findings

- Leaked-password protection disabled (WARN); documented Supabase Free-plan limitation.
- Eight unindexed foreign-key findings.
- 27 unused-index notices.
- One multiple-permissive-policy warning for `teams` SELECT (`teams_select_member` and `teams_select_owner`).
- `private.api_rate_limits` RLS-without-policy informational notice; no client grants were found.

### Deployed Edge Function source parity

Read-only `get_edge_function` source retrieval was compared with the checked-in `main` entrypoints:

- 10 of 11 deployed function entrypoint files are byte-identical to main.
- The deployed `github-webhook` handler differs only in six relative import paths introduced by function packaging; its `webhook-delivery.ts`, `webhook-security.ts`, `auth.ts`, `http.ts` and `rate-limit.ts` shared files are byte-identical to main.
- `complete-github-installation` v5 (updated 2026-12-05), `sync-github-installation` v4 (updated 2026-12-04), and `github-webhook` v5 (updated 2026-12-05) match the audited main implementation. The ownership race patterns are therefore present in the hosted functions, not merely in an unmerged source branch.
- `analyze-failed-run` v6 (updated 2026-12-04) is stale: hosted source uses `ci-rules-v2` and does not include the optional AI provider. Main uses `ci-rules-v3` and includes the optional provider. Production diagnosis behavior therefore does not match current main.
- Supabase function metadata does not provide a Git commit SHA; the source-file comparison above is the available parity evidence.

### Webhook event breakdown

At the 2026-12-06 15:02 UTC snapshot, failed/unmatched events were:
- `workflow_run`: 3,919 failed + 253 unmatched
- `workflow_job`: 3,734 failed + 252 unmatched
- `push`: 491 failed + 54 unmatched
- `pull_request`: 506 failed + 37 unmatched
- `installation_repositories`: 2 unmatched
- `installation`: 1 processed

All 9,250 records have one recorded attempt; all are `dead = false`; all webhook rows reference one distinct installation ID. Failed records span 2026-12-05 16:33 UTC through 2026-12-06 15:02 UTC. The unmatched records span 2026-12-04 16:10 UTC through 2026-12-05 15:02 UTC. On main, `unmatched` deliveries are terminal duplicates. PR #44 integrates PR #39's `INSTALLATION_NOT_MAPPED` retry classification and owner/admin replay endpoint; its integrated CI passed, but it is not deployed. GitHub does not automatically retry failed webhook deliveries, so an operator must request redelivery after installation ownership is repaired. No production replay was triggered.

## 2. Findings

### AUD-01 — HIGH: workspace ownership can be reassigned through race-prone upserts

**Evidence on main:**
- `supabase/functions/complete-github-installation/index.ts`: checks an existing installation mapping, then upserts using the global `installation_id` conflict target.
- `supabase/functions/sync-github-installation/index.ts`: preflights repository ownership, then upserts using global `github_repo_id`.
- `supabase/functions/github-webhook/handler.ts`: workflow-run and workflow-job upserts use global GitHub IDs as conflict targets.

A preflight SELECT followed by an upsert is not atomic. Concurrent requests from different workspaces can pass the preflight check and later overwrite the existing row's `team_id`. This is a multi-tenant isolation risk. Source-file comparison confirmed the deployed `complete-github-installation`, `sync-github-installation` and `github-webhook` functions contain the same patterns as main.

**Existing proposed remediation:** PR #44 consolidates PR #43's ownership-preserving installation insertion/state recovery with workspace-safe repository/run/job conflict handling, checked webhook status transitions, complete-inventory reconciliation, fail-closed pagination, PR #39 replay/retry, PR #42 callback tests and PR #48 rate-limit handling. The integrated head passed Frontend, Edge Functions and Database Security CI 3/3 (124 Deno tests, 12 Playwright tests and disposable PostgreSQL replay assertions). PR #44 remains open and unmerged. Live GitHub acceptance remains unverified; main is not fixed until reviewed and merged.

### AUD-02 — HIGH: GitHub integration has not passed live acceptance

There are no hosted GitHub installation mappings, repositories or workflow runs. There is one distinct installation ID in webhook events; 10 callback-state rows are expired and none were consumed. The 9,248 failed/unmatched webhook deliveries are all associated with `INSTALLATION_NOT_MAPPED`. PR #44 integrates retry classification and an owner/admin-only single-delivery replay API with idempotency, audit logging, a three-day age limit, an eight-attempt cap and a two-minute active-request cooldown. It remains unmerged/undeployed and cannot run until a valid installation mapping exists. A controlled installation, repository sync, valid signed webhook, duplicate replay test and failure-log analysis test remain required.

### AUD-03 — HIGH: hosted migration history is not aligned with repository filenames

Hosted versions:
- `20261205090540_create_workspace_team_chat`
- `20261205101946_team_chat_collaboration_features`

Repository filenames:
- `20261204153000_create_workspace_team_chat.sql`
- `20261205120000_team_chat_collaboration_features.sql`

Do not rename/edit applied historical migrations, fabricate migration records, reset production, or blindly run `supabase db push`. Reconciliation requires a reviewed mapping of exact SQL bodies and schema effects, plus a safe forward-only plan if any difference is found.

### AUD-04 — MEDIUM: foreign-key indexes and advisor performance warnings remain

The hosted advisor reports eight unindexed foreign keys and 27 unused indexes. PR #45 proposes seven indexes and explains that the composite `incident_messages` FK is covered by an existing index. Validate that exact claim in disposable PostgreSQL. Do not apply PR #45 migrations to production or drop unused indexes based on a low-traffic database.

### AUD-05 — MEDIUM: Edge Functions rely on application-level auth

All 11 functions have gateway `verify_jwt = false`. The source contains shared bearer-token validation and team-role helpers, and the webhook has HMAC validation. This configuration is safe only if every handler uses the correct validation path. Main CI has unit tests but no full hosted Auth/PostgREST/Edge acceptance. PR #45 adds a local-stack integration workflow; it is not a production test.

### AUD-06 — MEDIUM: duplicated, divergent frontend source trees

There are 30 paired source files under root `src/` and `frontend/src/`; 17 pairs differ. Root package scripts and current CI execute the `frontend/` project. Vercel reports framework Vite, but the project root-directory setting was not exposed in the read-only deployment metadata. Do not delete root `src/` until the Vercel project root and build settings are confirmed.

### AUD-07 — MEDIUM: optional AI provider configuration is not verified

The current main analyzer is deterministic by default and can call Cloudflare Workers AI only when `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AI_MODEL` are all configured. Secret values were not read. The deployed `analyze-failed-run` v6 does not contain this optional provider, so no live provider invocation was established. Leave this integration unconfigured unless its current quota, billing and payment-method requirements are explicitly confirmed to satisfy the zero-cost constraint.

### AUD-08 — MEDIUM: deployed failure analyzer is behind main

Hosted `analyze-failed-run` v6 was updated 2026-12-04 and still uses `ci-rules-v2`; current main uses `ci-rules-v3` and has the optional AI provider integration. The deployed file does not match main. This creates inconsistent diagnosis behavior and means the latest source changes are not live. Deploy only after review and separate explicit production approval.

### AUD-09 — LOW: readiness documentation was stale

Several docs still described ten migrations and old zero-row/backlog counts. This audit branch refreshes the register and configuration/operations snapshots; production state remains unchanged.

### AUD-10 — LOW / ACCEPTED: leaked-password protection is disabled

Supabase Advisor reports this warning. Current Free-plan constraints are documented; no paid upgrade is authorized or required for this audit.

### AUD-11 — MEDIUM: Team Chat Realtime presence/typing is not authorized

The current Team Chat uses a public Realtime channel for presence and typing; `realtime.messages` has RLS enabled but no policies. The project-level Allow public access setting is not available through the connector; Supabase defaults it to enabled. This is a conditional exposure of presence/typing metadata and spoofing, not evidence of message-body leakage. Add team-membership policies, use private channels and disable public access before production acceptance. Do not modify the Realtime schema itself.

### AUD-12 — HIGH: invitation acceptance can race with revocation

`accept-team-invitation/index.ts` reads a pending invitation, validates it, inserts the team membership, and only then updates the invitation status. `revoke-team-invitation/index.ts` updates the invitation separately. There is no shared row lock or transaction spanning these steps. A concurrent revoke can win after the accept handler has read the pending row but before it inserts membership, allowing membership to be created from a now-revoked invitation. A membership insert can also succeed while the later invitation-status update fails. The deployed accept/revoke entrypoints match main. PR #45 replaces these operations with transactional RPCs that lock the invitation row and write audit events in the same transaction; its concurrency tests passed on the PR branch. The fix is not deployed.

### AUD-13 — MEDIUM: GitHub installation callback can consume state before persistence

`complete-github-installation/index.ts` claims/marks the one-time state as consumed before the installation mapping upsert completes. If the later database write fails, the callback cannot be retried with the same state. The deployed function matches main. PR #44 integrates PR #43's state-claim release, ownership-safe insertion and explicit audit-write handling. The consolidated Edge/Frontend/Database CI passes; the failure path has not been exercised against a hosted non-production project.

### AUD-14 — MEDIUM: webhook processing can acknowledge success after status-write failure

`github-webhook/handler.ts` ignores PostgREST errors from several webhook-event status updates. A handler can return HTTP 200 even when the status transition to processed/failed was not persisted, leaving a stale processing row and preventing GitHub from retrying the delivery. The deployed handler matches main apart from package-relative import paths. PR #44 introduces checked status updates (including zero-row update detection), retry classification, controlled replay and fail-closed repository pagination; the integrated 124-test Deno suite and PostgreSQL replay security suite pass. This fix is not deployed.

### AUD-15 — MEDIUM: Team Chat message metadata is not immutable

The hosted `team_messages_update_own` RLS policy verifies that the sender is the authenticated user and remains a workspace member, but it does not freeze `team_id`, `reply_to_message_id`, or pin attribution fields. A user who belongs to multiple workspaces can move their own message between those workspaces or create a cross-workspace reply reference; pin metadata can also be spoofed through direct PostgREST updates. The deployed Team Chat schema has no metadata-guard trigger. PR #45 adds a database trigger and stricter column-level grants/constraints, with local database tests; it is not deployed.

### AUD-16 — MEDIUM: Team Chat loads the oldest 100 messages and grows without a bounded window

Main `TeamChatPage.tsx` queries messages in ascending order with `limit(100)`, so a workspace with more than 100 messages initially sees the oldest 100 rather than the most recent history. Realtime inserts are merged without a cap, and initial reaction/read-receipt queries are not scoped to the visible message window. PR #47 integrates PR #41's newest-first query, bounded 100-message window, scoped reactions/read receipts, debounced typing broadcasts, private Realtime channels and database-side chat write throttles. Its latest CI passed 3/3 (89 Deno tests, 11 Playwright tests and PostgreSQL Realtime/rate-limit assertions); the fix is not merged.

### AUD-17 — LOW: GitHub integration actions were shown to members despite server-side denial

Main `IntegrationsPage.tsx` did not load the current user's workspace role and displayed Connect/Sync actions to members, while the Edge Functions correctly require owner/admin. PR #46 adds role-aware action visibility, a workspace-scoped Dashboard/Pipelines/Repositories source of truth, bounded pagination, a separate public GitHub Explorer route, and stale-data clearing on workspace switches. Both lockfiles use patched `minimatch@11.0.10`; frontend CI enforces low-severity audit findings and reports zero vulnerabilities. Frontend, Deno and PostgreSQL security CI passed 3/3. Vercel preview is provider-rate-limited; the fix is not merged.

### AUD-22 — MEDIUM: direct chat writes bypass Edge Function rate limiting

FIXED IN UNMERGED PR #47: the frontend still writes `team_messages`, `incident_messages`, `team_message_reactions` and `team_message_reads` directly through PostgREST, so the branch adds database-side per-user triggers using the existing private rate-limit store: 30 messages/minute, 60 reactions/minute and 120 read receipts/minute. The trigger function is SECURITY DEFINER with an empty search_path, fails closed for unauthenticated non-service callers and is not directly executable by client roles. Disposable PostgreSQL CI verifies all four triggers and confirms that 30 message inserts succeed while the 31st is rejected. This fix is not on main or deployed.

### AUD-20 — MEDIUM: GitHub primary API rate-limit reset is not honored

Main `fetchWithRetry` respects `Retry-After` for secondary limits but does not use `X-RateLimit-Reset` when GitHub returns `403` with `X-RateLimit-Remaining: 0`. It can spend its short retry budget before the primary reset window and then map the response to a generic `502`, without telling the caller when to retry. PR #44 integrates PR #48's reset-window parsing, actionable `503 GITHUB_RATE_LIMITED` responses and primary/secondary limit tests. The consolidated CI passed; the fix is not merged.

### AUD-19 — HIGH: Vercel public production access is not established

Read-only Vercel project metadata reports `ssoProtection.enabled = true` and `deploymentType = all_except_custom_domains`. The configured domains are only Vercel-managed `.vercel.app` hostnames; no custom domain is configured. The current production deployment `dpl_Bau6hsKHA6W8GyBAH8F8D2aMjyXm` is READY for main SHA `59cd017e81887bfef2aa022f0b1d11a02a07e75e`, but the project protection setting means anonymous access to the Vercel-managed production URL is not established and may be gated by Vercel Authentication. The web reader could not verify anonymous access.

Vercel documents Standard Protection as protecting preview/deployment URLs while leaving the production domain public; All Deployments protection also protects production. The current `all_except_custom_domains` scope is not the Standard Protection setting. Before launch, verify access in a clean unauthenticated browser and, if public SaaS access is intended, request approval to change the project scope to Standard Protection (`prod_deployment_urls_and_all_previews`). This is a Vercel project setting change; no change was made. Standard Protection is available on Hobby, so no paid upgrade is required.

### AUD-18 — LOW: Team Chat presence and typing sender identity is client-controlled

The private-channel proposal restricts access to workspace members, but the current Team Chat client uses the client-supplied `presence.key = auth.user.id` and trusts `payload.user_id` in typing Broadcast events. A malicious workspace member can choose another user's presence key or send a typing payload with another user's ID, spoofing online/typing indicators for that workspace. This does not expose message bodies or cross-workspace data. Treat presence/typing attribution as untrusted UI metadata; a server-verifiable sender identity would require a different event design.

## 3. Test coverage and gaps

| Area | Evidence | Assessment |
|---|---|---|
| Frontend | npm audit, Vite security check, foundation/role/workspace tests, lint, typecheck, production build and 13 Playwright auth smoke tests passed on main; PR #46 adds owner/admin/member role assertions | VERIFIED for CI only |
| Edge Functions | Deno dependency install, typecheck, lint, format and unit tests passed on main | VERIFIED for CI only |
| Database | Checked-in migration sequence applied to disposable PostgreSQL; RLS/privilege SQL tests passed | VERIFIED for that fixture; not production acceptance |
| Auth | Auth callback and protected-route code exists; live signup/verification/reset/expiry/logout acceptance not performed | PARTIALLY VERIFIED |
| RBAC / workspace isolation | RLS and role helper tests exist; live role matrix not performed; AUD-01 is fixed in unmerged PR #44 and AUD-12 is fixed in unmerged PR #45 | PARTIALLY VERIFIED |
| GitHub App / webhooks | HMAC implementation and unit tests exist; zero installation mappings, 10 expired callback states, AUD-13/AUD-14 fixes are in unmerged PR #44, and 9,248 failed/unmatched deliveries | BLOCKED |
| AI diagnostics | Deterministic rules, bounded log handling, redaction and optional provider code exist; no live failing workflow tested | PARTIALLY VERIFIED |
| Alerts / scheduler | Zero channels/rules/sent alerts; no scheduled run found for the audited main SHA; provider/scheduler configuration and actual delivery not verified | NOT VERIFIED |
| Vercel | Exact main SHA deployment READY; PR #45 preview rate-limited | VERIFIED for main deployment only |
| Performance / recovery | Advisor warnings exist; no representative load test or backup-restore drill | NOT VERIFIED |

## 4. Required next phases

1. Review the consolidated PR #44 installation ownership, webhook replay/retry, repository/run/job isolation, callback and GitHub rate-limit protections; do not merge its source PRs independently.
2. Reconcile the two Team Chat migration filename/version discrepancies without touching production history.
3. Complete PR #45 review, including function grants, invitation concurrency, message metadata constraints and all eight FK index findings.
4. Audit every Edge Function's method, origin, bearer/JWT, role, body-size, rate-limit and error-handling path.
5. Complete controlled GitHub App installation and signed webhook acceptance; plan backlog recovery only after mapping is verified.
6. Verify deterministic analysis on controlled success/failure/unknown logs and confirm optional AI provider remains disabled under the zero-cost policy.
7. Complete browser-level owner/admin/member, workspace isolation, invitations, Team Chat, alerts, responsive and accessibility tests.
8. Add operational retention, structured event correlation, backup/restore and incident-recovery evidence where absent.
9. Re-run full CI and verify production deployment only after a separate deployment approval.

## 5. Safety and scope

This audit used GitHub read APIs, Vercel deployment metadata, Supabase project/function/migration/advisor inventory and read-only SQL SELECT queries. No production DDL/DML, migration, Auth configuration, secret read/change, Edge deployment, webhook replay, alert dispatch, resource deletion, merge or production deployment occurred.

**Final baseline status: NOT PRODUCTION READY.** See `docs/PRODUCTION-READINESS-REGISTER.md` for the current release gate.


## Updated live evidence — 2026-12-06 15:02 UTC

A fresh read-only snapshot at **2026-12-06 15:02:20 UTC** supersedes the earlier 14:49 UTC counts:

| Event type | Failed | Unmatched | Processed | Processing |
|---|---:|---:|---:|---:|
| `workflow_run` | 3,919 | 253 | 0 | 1 |
| `workflow_job` | 3,734 | 252 | 0 | 0 |
| `push` | 491 | 54 | 0 | 0 |
| `pull_request` | 506 | 37 | 0 | 0 |
| `installation_repositories` | 0 | 2 | 0 | 0 |
| `installation` | 0 | 0 | 1 | 0 |
| **Total** | **8,650** | **598** | **1** | **1** |

All 9,248 failed/unmatched rows have one attempt, are not dead-lettered, and refer to one distinct installation ID. The hosted `github_installations`, `team_repositories` and `workflow_runs` tables remain empty; ten callback states are expired and zero are active. The webhook backlog continues to grow while the installation is unmapped.

The oldest unmatched delivery was received at **2026-12-04 16:10:50 UTC**. Its three-day replay cutoff is **2026-12-07 16:10:50 UTC**, approximately **25 hours 8 minutes** after this snapshot. PR #44's replay migration/Edge Function are not deployed, so no replay can be performed safely yet.

Additional verified production gaps: deployed failure analyzer is v6/rules v2 while main is rules v3; main uses deterministic rules with an optional Cloudflare Workers AI provider path, not an OpenAI/Anthropic integration. The deployed version omits that optional provider path. No real workflow run exists to validate diagnosis. The production GitHub installation and repository upsert paths still contain the ownership-conflict behavior addressed in PR #44; no rows currently exist in those tables.


### Deployment and active-frontend verification

- Vercel's latest production deployment is `READY` for main SHA `59cd017e`, but project SSO protection is `all_except_custom_domains` and the configured domains are all `.vercel.app`; no custom domain is present. The production app is therefore not publicly accessible to unauthenticated client users.
- Latest PR-head Vercel checks are failing/blocked. The newest available READY previews are stale: PR #44 preview SHA `5ac1e646` vs head `fe7c9a06`; PR #47 preview SHA `021d2231` vs head `362be82a`; PR #45 preview SHA `998a0527` vs head `e63c60fe`. PR #46 has no preview deployment. Do not use these stale previews as acceptance evidence. No paid upgrade was made.
- Root `package.json` delegates build/test/lint/typecheck to `frontend`; `frontend/package.json` runs Vite. The duplicate root `src/` tree contains a visible “Workspace settings are coming soon” notice, while the active `frontend/src/pages/TeamsPage.tsx` has functional workspace/member/invitation controls and no such placeholder. The deployment file-tree API is unavailable, so keep the root duplicate as a maintainability finding and do not delete it without a complete build-root verification.
