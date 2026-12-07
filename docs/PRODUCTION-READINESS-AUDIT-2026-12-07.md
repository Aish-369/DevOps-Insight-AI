# Production Readiness Audit — 2026-12-07 (refreshed)

Repository: [Aish-369/DevOps-Insight-AI](https://github.com/Aish-369/DevOps-Insight-AI)  
Audited main commit: `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Vercel project: `dev-ops-insight-ai`

## 1. Executive decision

**NOT PRODUCTION READY.**

The deployed frontend is READY on Vercel and the hosted Supabase project is ACTIVE_HEALTHY. All 11 deployed Edge Functions report ACTIVE. The core product acceptance path is still broken: no GitHub App installation is mapped to a workspace, no repository/workflow rows exist, and webhook deliveries continue to fail with `INSTALLATION_NOT_MAPPED`.

No merge, production migration, Edge Function deployment, webhook replay, GitHub App setting change, Auth/Realtime setting change, or production deployment was performed during this audit. No secrets were read or printed. All database inspection was read-only.

## 2. Repository and build inventory

- Default branch: `main`; current HEAD: `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`.
- Application: React 19 + TypeScript + Vite 8 in `frontend/`; Supabase Postgres + Deno Edge Functions in `supabase/`.
- Root `package.json` forwards dev/build/typecheck/lint/test commands to `frontend/`. The frontend app entry is `frontend/index.html` → `frontend/src/main.tsx`.
- Root `src/` is a second, divergent source tree. It is not the frontend package's Vite entry, but it has not been deleted; confirm all deployment, test and tooling references before any cleanup.
- Root and frontend package manifests/lockfiles both exist. CI's frontend workflow operates in `frontend/`.
- Four GitHub Actions workflows are present: Frontend CI, Edge Functions CI, Database Security CI, and scheduled alert dispatch.
- Supabase currently has 11 Edge Functions ACTIVE. The controlled replay function proposed by PR #55 is not deployed.
- Repository has 13 migration files. One file, `20261125112000_reliable_event_delivery.sql`, is an intentionally empty historical placeholder. Hosted migration history has 12 versions. Two Team Chat migration versions differ:
  - Repository: `20261204153000_create_workspace_team_chat`; hosted: `20261205090540_create_workspace_team_chat`.
  - Repository: `20261205120000_team_chat_collaboration_features`; hosted: `20261205101946_team_chat_collaboration_features`.
  - The original workspace foundation migration is a documented reconstruction. Exact byte-for-byte equivalence of the differently versioned hosted Team Chat migrations has not been proven.
- **Do not run `supabase db push`, rewrite migration history, fabricate migration rows, reset production, or apply pending migrations until the history discrepancy is reconciled.**

## 3. PR and branch reconciliation

Current-main PRs #51–#56 use the exact current main base SHA above. Their latest inspected heads have Frontend CI, Edge Functions CI and Database Security CI successful; their Vercel status checks are also successful.

| PR | Scope | Current assessment |
|---|---|---|
| [#51](https://github.com/Aish-369/DevOps-Insight-AI/pull/51) | Readiness audit documentation | Refreshed by this commit; docs-only |
| [#52](https://github.com/Aish-369/DevOps-Insight-AI/pull/52) | Private Realtime channels and chat write limits | Current-main remediation; draft; hosted migration not applied |
| [#53](https://github.com/Aish-369/DevOps-Insight-AI/pull/53) | Edge request IDs and safe server errors | Current-main remediation; draft |
| [#54](https://github.com/Aish-369/DevOps-Insight-AI/pull/54) | AI prompt isolation, unsafe-output filtering and secret redaction | Current-main remediation; draft |
| [#55](https://github.com/Aish-369/DevOps-Insight-AI/pull/55) | Installation ownership, repository sync and controlled webhook replay | Current-main remediation; draft; migration/function not deployed |
| [#56](https://github.com/Aish-369/DevOps-Insight-AI/pull/56) | Canonical auth origin and login redirect/session handling | Ready for review; not merged or deployed |
| [#57](https://github.com/Aish-369/DevOps-Insight-AI/pull/57) | Workflow Runs stale-workspace request invalidation | Ready for review; Frontend, Edge Functions, Database Security CI and Vercel checks pass; not merged |

Duplicate/overlap findings from actual patch comparison:

- #49 and #54 have exactly identical patches across all six changed files. Prefer current-main #54; do not merge both.
- #50 and #53 have exactly identical patches across all three changed files. Prefer current-main #53; do not merge both.
- #44 and #55 share the 18 core webhook recovery/ownership files. #55 is the current-main reconciliation; #44 is based on an older main SHA and contains additional helper/test changes that are already present in current main. Do not merge #44 separately.
- #47 and #52 share the private Realtime migration. #47 also contains Team Chat history/performance changes; those overlap the already-merged #41 work. #52 is the narrower current-main Realtime remediation.
- #45 remains a large, old-base security PR (38 files, five new migrations, 172 commits). Its invitation/membership, privilege, metadata and FK-index changes need migration-by-migration review and dependency validation against #52 and #55 before integration.
- #46 is an old-base, non-mergeable branch with large dashboard/workspace monitoring changes (22 files). Reapply selected changes onto current main and rerun tests; do not merge the stale branch.
- #44/#45 are based on `f0a1d058...`; #46/#47 on `59cd017e...`; #49/#50 on `e0a8d174...`. Their CI passing does not prove compatibility with current main. Their inspected Vercel statuses failed due provider build-rate limits; no paid upgrade was made.

## 4. CI and deployment evidence

- PR heads #44–#50: Frontend, Edge Functions and Database Security workflows completed successfully on the inspected heads. PR #45 additionally passed Supabase Local Stack Security CI. These branches are old-base; Vercel checks showed build-rate-limit failures.
- PR heads #52–#56: Frontend, Edge Functions and Database Security workflows completed successfully; Vercel status checks were successful. PR #57 also passed all three GitHub CI suites and its Vercel check. PR #51's previous head passed all three suites, but its latest documentation-only commits are still awaiting their final CI/Vercel checks.
- These CI results are automated code/fixture evidence. They do not prove authenticated production browser behavior, a real GitHub App callback, live webhook ingestion, hosted Realtime authorization, or tenant isolation.
- Latest inspected production deployment: `dpl_ABs9W4f9h1uq8HPTeu23rgkFge4c`, state READY, target production, source `main` SHA `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`.
- No PR remediation has been merged into main or deployed to production.
- Vercel SSO protection is currently **disabled** (verified project setting). Supabase application authentication remains enabled; disabling Vercel SSO did not disable Supabase login or authorization.

## 5. Hosted Supabase state and security

- Project status: ACTIVE_HEALTHY; PostgreSQL 17.11; region `ap-northeast-1`.
- All inspected public application tables have RLS enabled.
- `private.api_rate_limits` has RLS enabled and no client policies; its client grants are revoked. This is deny-by-default, not an exposed table.
- `realtime.messages` parent is a partitioned table with RLS enabled but has **zero RLS policies**. The inspected `anon` and `authenticated` roles have SELECT/INSERT grants. The date partitions themselves report RLS disabled; clients should use the parent table and the missing parent policies are the relevant authorization gap.
- The hosted Realtime “Allow public access” setting was not available through read-only project inspection and remains **NOT VERIFIED**. Private-channel migration tests do not prove the live WebSocket handshake.
- **Team Chat metadata integrity gap (confirmed):** authenticated currently has table-level UPDATE/DELETE on `public.team_messages` and column UPDATE privileges for `team_id`, `sender_id`, `created_at`, `pinned_by` and `body`. RLS restricts updates to the sender's own row and requires membership in the resulting team, but it does not restrict those columns. The hosted table has no user-defined validation trigger. A user who belongs to multiple workspaces can therefore attempt to move their own message between those workspaces or alter timestamps/pin attribution; reply references also lack a same-team trigger check. PR #45's column-level grants and metadata validation trigger address this but are not deployed. Treat this as a P0 Team Chat integrity blocker.
- Supabase Advisor reports leaked-password protection disabled (known Free-plan limitation) and multiple permissive SELECT policies on `public.teams` (`teams_select_member`, `teams_select_owner`). Do not pay to upgrade or enable billing. Do not remove the owner policy without a tested replacement for workspace creation's INSERT ... RETURNING behavior.
- The current hosted catalog shows SECURITY DEFINER functions using an empty search_path for the inspected functions. A complete per-function argument/ACL review and real anon/authenticated/service_role execution matrix remains outstanding.
- Storage bucket inventory was not verified in this pass; no storage feature is claimed as accepted.
- PR #45's proposed invitation/member RPC hardening, default function privileges, chat metadata protection and FK indexes are not deployed. CI fixtures are not hosted acceptance.

## 6. Live GitHub integration and webhook backlog

Latest read-only aggregate query:

| Hosted table/state | Current count |
|---|---:|
| `github_installations` | 0 |
| `team_repositories` | 0 |
| `workflow_runs` | 0 |
| `teams` | 1 |
| `team_members` | 1 |
| `github_installation_states` | 10 |

Latest webhook state query:

| Status | Rows | Last error |
|---|---:|---|
| failed | 11,155 | `INSTALLATION_NOT_MAPPED` |
| unmatched | 598 | `INSTALLATION_NOT_MAPPED` |
| processed | 1 | — |
| **Total** | **11,754** | |

- Failed and unmatched events refer to one unmapped GitHub installation ID. No installation is connected to a workspace.
- The 10 installation state records were previously verified expired/unconsumed; no active callback state was present.
- Supabase health checks reported the `github-webhook` function failing 100% of its most recent 62 requests. The function is ACTIVE, but ACTIVE does not mean it is processing successfully.
- The deployed webhook/installation functions are older than the current-main fixes proposed in #55. The replay endpoint and `20261206093000_controlled_webhook_replay.sql` are not deployed.
- Do not replay, bulk-edit, or mark events processed. First complete a fresh authenticated GitHub App installation callback and verify a single correct workspace mapping, repository pagination, private repository access and ownership. Then review/deploy the bounded replay implementation and test a small eligible delivery before considering any backlog recovery.
- The oldest unmatched delivery's three-day cutoff is `2026-12-07 16:10:50 UTC`. This is the cutoff for the oldest row, not proof that any replay is currently possible. Expired deliveries must remain expired.

## 7. AI diagnosis and application acceptance

- Main currently uses deterministic rules for failure analysis; it is not an LLM and does not require a paid AI provider. No claim of provider-backed AI is made.
- Main analysis code includes bounded log downloads and secret redaction, but the expanded prompt-injection isolation, unsafe remediation filtering and broader credential redaction are in PR #54, not production.
- PR #54 tests are unit/regression evidence only. They do not guarantee complete secret detection or verify an external provider.
- PR #56 fixes known auth alias/session redirect issues in code and has passing CI, but no real authenticated Supabase browser session or GitHub OAuth round-trip has been accepted against production.
- Workspace creation, invitation create/accept/revoke, Owner/Admin/Member boundaries, two-workspace isolation, repository sync, workflow ingestion, alert delivery, Team Chat and Incident Chat still need controlled live acceptance.
- Private Realtime WebSocket join/subscribe and denial tests for anon/non-members remain outstanding.
- Dashboard/monitoring changes in #46 are not integrated; no production workflow metrics should be inferred from code or synthetic fixtures.

## 8. Prioritized task register

### P0 — release blockers
1. Integrate migrations in timestamp/dependency order: PR #55's controlled-replay migration (09:30 version timestamp) before PR #45's five hardening migrations (10:41–11:43), then PR #52's Realtime migration (13:00 version timestamp). Reconcile every branch to current main and rerun CI; do not merge stale branches blindly.
2. Apply PR #45's reviewed Team Chat metadata column-grant/trigger hardening before production Team Chat writes. Test same-workspace replies, pin attribution and attempted cross-workspace message moves.
3. Reconcile hosted/repository migration versions, especially the two Team Chat migration pairs. Preserve hosted history; do not blindly push.
4. Integrate independent current-main fixes #53 (request IDs), #54 (AI safety), #56 (auth) and #57 (stale workspace request guard) after reviewing overlapping files; rerun all checks.
5. Complete a fresh GitHub App install callback on the correct production origin and verify the original installation ID is mapped to exactly one workspace. Never map old events to a new installation ID by guess.
6. Verify webhook signature rejection, valid delivery persistence, duplicate handling, repository pagination, workflow/job ingestion and cross-workspace ownership denial.
7. Deploy and test private Realtime authorization only after the SQL/client changes and hosted public-access setting are reviewed and approved.
8. Complete live Owner/Admin/Member and two-workspace isolation acceptance.

### P1 — required for reliable release
1. Validate invitations, email matching, one-time acceptance, revocation and owner/admin restrictions with controlled accounts.
2. Trigger a controlled failing workflow; verify logs, redaction, evidence, unknown-failure behavior and safe recommendations.
3. Verify alert scheduler configuration and delivery only for channels intentionally configured within the zero-cost constraint.
4. Integrate/retest the dashboard/workspace monitoring work from #46 on current main.
5. Refresh all readiness documentation and review current dependency audit findings.

### P2 — cleanup
1. Prove root `src/` is unused across build, test, deployment and tooling before deleting it.
2. Review FK-index and multiple-permissive-policy advisories with workload-aware tests.
3. Reassess unused indexes only after representative workload data exists.

## 9. Required user/provider actions

- After approved code deployment, sign in on the canonical production origin and complete a **fresh GitHub App installation** for the intended workspace. The previous installation states are expired.
- Confirm the GitHub App's required repository permissions/events and server-side secrets in provider dashboards. Never paste secret values into chat or commit them.
- Confirm the Supabase Realtime “Allow public access” setting before enabling private-only channel use.
- Complete live browser acceptance using controlled accounts/workspaces. Do not use customer repositories for initial tests.

## 10. Final verdict

**NOT READY.** The codebase and CI have materially advanced, and the current production frontend deployment is READY. The hosted database is healthy and all 11 Edge Functions are ACTIVE. However, the live GitHub integration is not connected, the webhook backlog is failing, private Realtime authorization is incomplete, current-main remediation PRs are unmerged, and authenticated end-to-end acceptance is missing.

No production changes were made in this audit. Zero additional cost remains a hard constraint.
