# Production Readiness Register

Last reviewed: 2026-12-14  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `db77432ff4aff49c385d49e700c64eda2553a584`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register separates code/CI evidence from hosted deployment and live acceptance. A green CI run, ACTIVE Edge Function, or READY frontend deployment does not prove a live integration works.

## Verified state

- Supabase project: ACTIVE_HEALTHY, PostgreSQL 17.11, region `ap-northeast-1`.
- Hosted migration history: 12 versions. Repository migration files: 13, including an intentionally empty historical placeholder. Two Team Chat migration version names differ between repository and hosted history. Exact SQL equivalence has not been established; do not run `supabase db push` or rewrite migration history.
- Edge Functions: 11/11 deployed functions report ACTIVE. The controlled webhook replay function proposed by PR #55 is not deployed.
- Vercel production: READY for main SHA `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`.
- Vercel SSO protection: disabled after explicit approval. Supabase application authentication/authorization remains enabled.
- Public application tables inspected have RLS enabled. The `realtime.messages` parent has RLS enabled but zero policies; the hosted “Allow public access” setting is not verified.
- The private `api_rate_limits` table has RLS enabled, no client policies and no anon/authenticated table grants.
- Supabase Free leaked-password protection remains disabled; this is a known plan limitation.

## Live integration snapshot

| Area | Hosted state |
|---|---|
| Teams / team members | 1 / 1 |
| GitHub installation mappings | 0 |
| Team repositories | 0 |
| Workflow runs | 0 |
| Webhook events | 11,754 total |
| Webhook failed | 11,155 — `INSTALLATION_NOT_MAPPED` |
| Webhook unmatched | 598 — `INSTALLATION_NOT_MAPPED` |
| Webhook processed | 1 |
| GitHub installation states | 10; previously verified expired/unconsumed |

The latest Supabase health check reports the `github-webhook` function failing 100% of its most recent 62 requests. The function is deployed and ACTIVE, but live webhook processing is not healthy.

## Open remediation PRs

| PR | Scope | Status |
|---|---|---|
| #51 | Refreshed readiness documentation | Open |
| #52 | Private Realtime channels and chat write limits | Open/draft; migration not applied |
| #53 | Edge request correlation and safe server errors | Open/draft |
| #54 | AI log prompt isolation, unsafe-output filtering and secret redaction | Open/draft |
| #55 | Installation ownership and controlled webhook recovery | Open/draft; migration/function not deployed |
| #56 | Canonical auth origin and login redirect/session handling | Open/ready for review; not merged |
| #57 | Stale Workflow Runs data/request guard across workspace switches | Open/ready for review; all three GitHub CI suites and Vercel check pass |

PR #49 is an exact duplicate of #54's six-file patch. PR #50 is an exact duplicate of #53's three-file patch. PR #44 overlaps the core changes in current-main PR #55. PR #47 overlaps the Realtime migration in #52 and includes older Team Chat changes. PR #45 and #46 are based on older main commits and need selective reapplication/reconciliation, not blind merges.

All inspected current-main PR heads #51–#56 passed Frontend CI, Edge Functions CI, Database Security CI and their Vercel status check. Those results do not replace live production acceptance.

## Remaining blockers

| Area | Status | Required action |
|---|---|---|
| GitHub App installation | BLOCKED | Complete a fresh authenticated callback for the intended workspace; verify one correct mapping |
| Webhook ingestion | FAIL | Verify signature rejection, valid delivery persistence, idempotency, retry classification and workflow/job sync |
| Webhook backlog | BLOCKED | Do not replay until installation mapping and approved bounded replay code are deployed; expired rows remain ineligible |
| Private Realtime | BLOCKED | Review/apply PR #52 only after approval; verify hosted public-access setting and live WebSocket joins/denials |
| Team Chat metadata integrity | FAIL / P0 | Hosted `team_messages` grants authenticated table-level UPDATE/DELETE including `team_id`, `created_at`, `pinned_by`; no validation trigger. Review/apply PR #45's column grants and metadata trigger, then test cross-workspace move and pin/reply tampering |
| Auth flow | CODE FIX PENDING DEPLOY | Review/merge PR #56 only after approval; perform real Supabase browser session and GitHub OAuth round-trip |
| AI safety | CODE FIX PENDING DEPLOY | Review/merge PR #54; test prompt injection, secrets, unsafe recommendations and unknown failures |
| Edge diagnostics | CODE FIX PENDING DEPLOY | Review/merge PR #53; validate request IDs and client-safe errors |
| Invitation/member lifecycle | CODE FIX PENDING DEPLOY | Review PR #45 migrations, verify history and test owner/admin/member boundaries in disposable and hosted controlled environments |
| Workspace isolation | NOT LIVE-TESTED | Test two authenticated workspaces and cross-tenant read/write denial |
| Alerts/scheduler | NOT ACCEPTED | Verify scheduler secret/configuration and provider delivery only if intentionally configured |
| Migration reconciliation | BLOCKED | Resolve the two Team Chat version differences and reconstructed foundation baseline; preserve hosted history |
| Performance/indexes | REVIEW | Evaluate FK indexes and multiple permissive SELECT policies with tests; do not drop unused indexes without workload evidence |

## Release acceptance criteria

1. A real GitHub App installation maps to exactly one intended workspace.
2. A signed workflow event is persisted once; duplicates do not duplicate workflow data.
3. Repository pagination and cross-workspace ownership checks pass, including private repositories.
4. Workflow runs/jobs appear in the correct workspace and a controlled failing run receives evidence-backed diagnostics.
5. Unknown failures do not receive fabricated causes; unsafe remediation and secret disclosure are rejected.
6. Owner/Admin/Member rules and two-workspace isolation pass with controlled accounts.
7. Private Team/Incident Realtime channels pass authenticated member join/subscribe and anon/non-member denial tests.
8. Invitations are email-bound, single-use and revocable; Owners cannot be demoted/removed by Admins.
9. Alert scheduler/provider delivery is verified without enabling paid services.
10. Production deployment and database migration state are verified separately after explicit approval.

## Safety and cost

- No secrets in this document. Never paste provider secret values into chat or commit them.
- No production migration, DDL/DML, Edge deployment, GitHub App change, webhook replay, Auth/Realtime setting change, merge or production deployment without explicit approval.
- No paid plan upgrade, billing change or autopay. Keep the solution within current free-plan resources.

## Final verdict

**NOT READY.** The frontend deployment is READY and the hosted backend is healthy at the platform level, but the core GitHub integration is disconnected, webhook deliveries are failing, private Realtime authorization is incomplete, remediation PRs remain unmerged, and live end-to-end acceptance is missing.

See [Production Readiness Audit — 2026-12-07](./PRODUCTION-READINESS-AUDIT-2026-12-07.md) for the evidence-backed detailed report.


## 2026-12-14 verified update

The latest read-only verification supersedes the older snapshot above:

- Main: `db77432ff4aff49c385d49e700c64eda2553a584`; PRs #67, #68, #69, #71 and #72 are merged.
- Main push: Frontend CI, Edge Functions CI and Database Security CI passed; Vercel status passed.
- Production landing page returned HTTP 200.
- Supabase `analyze-failed-run` is ACTIVE version 12; `dispatch-alerts` is ACTIVE version 11.
- Live rows: 1 GitHub installation mapping, 1 team repository, 120 workflow runs, 0 persisted failure analyses.
- Alerts: 102 pending (83 recovered, 19 failure), all untouched with attempt_count 0 and provider_started_at NULL; 3 sent.
- Webhook events: 13,364 failed, 598 unmatched, 804 processed. Do not replay the backlog without an approved bounded recovery process.
- Security Advisor: private.api_rate_limits RLS/no client policies (INFO); leaked-password protection disabled (WARN). Performance Advisor reports 30 unused-index candidates; do not drop them without workload evidence.
- Authenticated browser OAuth, controlled failing-run analysis, RBAC/two-workspace isolation, private Realtime and alert delivery remain unaccepted.

See [Production Readiness Audit — 2026-12-14](./PRODUCTION-READINESS-AUDIT-2026-12-14.md) for the current evidence and release checklist.
