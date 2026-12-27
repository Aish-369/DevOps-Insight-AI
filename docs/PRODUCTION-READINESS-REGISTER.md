# Production Readiness Register

Last reviewed: 2026-12-27  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `f6faf58355458e7a1a4be3e73bea77fc7e232a2e`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register distinguishes source/CI evidence, hosted deployment evidence and authenticated live acceptance. A green CI run, ACTIVE Edge Function or READY frontend deployment does not by itself prove a complete SaaS release.

## Executive verdict

**MAIN CI GREEN; SUPABASE HEALTHY; ALERT CRON CONFIGURED BUT VAULT-BLOCKED; FINAL PRODUCTION ACCEPTANCE INCOMPLETE.**

- Main HEAD is `f6faf58355458e7a1a4be3e73bea77fc7e232a2e`; PR #123 and PR #124 are merged.
- Frontend CI, Edge Functions CI and Database Security CI passed on this exact main commit (**3/3**).
- Supabase is ACTIVE_HEALTHY; 14/14 Edge Functions are ACTIVE; hosted migration history is 32/32.
- The 30-second Supabase Cron job is active, but Vault secret `alert_scheduler_secret` is absent. The Cron wrapper safely no-ops.
- GitHub Actions scheduled-dispatch secret is configured and the latest run authenticated successfully, but returned `workspace_count: 0`, `processed: 0`, `sent: 0`; this proves endpoint authentication, not email delivery.
- Current alerts snapshot: 3 sent, 682 skipped, 0 pending rows. No customer-facing alert was dispatched during this refresh.
- Web Push is not implemented. Browser desktop notifications remain foreground-only.
- This refresh used read-only production queries. No production schema/data mutation, migration, Edge Function redeployment, secret change, Auth/Realtime configuration change, alert dispatch or historical webhook replay was performed.

## 1. Repository and deployment evidence

- Main HEAD: `f6faf58355458e7a1a4be3e73bea77fc7e232a2e` (PR #124 production-readiness register correction; PR #123 duplicate mission notification prevention also merged).
- Main push CI on this exact commit: [Frontend CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/52084847567), [Edge Functions CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/52084847593) and [Database Security CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/52084847576) all completed successfully (**3/3**).
- Frontend CI included dependency audit, Vite security floor, foundation tests, ESLint, TypeScript, production build and Playwright browser regression tests; every step passed.
- Vercel production deployment was previously verified READY for this main commit in the immediately preceding audit. A fresh deployment-history query during this refresh was denied by Vercel API (403), and the public deployment URL was not accessible through the available web fetcher. Therefore, do not claim a fresh live deployment verification from this refresh.
- Supabase: `ACTIVE_HEALTHY`, PostgreSQL 17.11. All 14 deployed Edge Functions report ACTIVE.
- Hosted migration history: 32 applied migrations; latest version `20261221144715`.

## 2. Live workspace and product data snapshot

Latest read-only hosted queries on 2026-12-27:

| Entity | Count |
|---|---:|
| Auth users | 4 |
| Team memberships | 2 (2 Owner, 0 Admin, 0 Member) |
| Workflow runs | 1,300 |
| Workflow jobs | 1,245 |
| Persisted failure analyses | 3 |

The current production memberships contain Owners only. Do not promote a real user or modify production roles to manufacture test evidence. Use separately approved disposable test identities and an isolated workspace for live Owner/Admin/Member acceptance. Production authenticated UI and cross-workspace acceptance remain outstanding.

## 3. GitHub webhook ingestion and backlog

Latest read-only `webhook_events` snapshot:

| Status | Rows | Latest received |
|---|---:|---|
| processed | 8,461 | 2026-12-27 09:00 UTC |
| failed | 13,365 | 2026-12-21 14:15 UTC |
| unmatched | 601 | 2026-12-25 20:29 UTC |

Fresh signed webhook ingestion continues to process events. The historical failed/unmatched backlog remains untouched. Do not bulk replay, mark rows processed, reset attempts or delete history. Only consider a single delivery when the controlled replay endpoint confirms that exact delivery is eligible and an owner/admin separately approves it.

## 4. Failure analysis and advanced intelligence

Phase 4 implementation additions merged and deployed:
- PR #119: chronological primary-evidence selection, JavaScript/JVM/runner memory-exhaustion detection and hosted-runner interruption diagnosis.
- PR #120: retain up to five distinct, source-ordered matching evidence lines across known diagnostic signatures; duplicate evidence text is removed and confidence is not inflated merely because several signatures appear.
- PR #120 validation: 213 Deno tests passed; Edge Functions CI, Frontend CI, Database Security CI and Supabase Local Stack Security CI all passed; Vercel production deployment READY.
- Production HTTP smoke checks after the Phase 4.2 deployment returned 200 for /, /login and /activity.
- The changes preserve existing API/database evidence-array contracts. No migration, production data mutation, secret change, alert dispatch or historical webhook replay was performed.
- The Fix Validator still requires exact redacted-log evidence, blocks unsafe remediation and labels safe recommendations review-required; it does not apply fixes or prove recovery.


Persisted records:
- Three failure-analysis rows. Two newer analyses for run `49774629399` use `dependency-vulnerability`, medium confidence and `ci-rules-v4`; one older row for run `49729061347` remains `unknown`/low confidence under `ci-rules-v3`.
- One Troubleshooting Memory entry at trust level `observed`.
- One Deployment Risk assessment for run `50818984829`: low risk, sample size 30, one failure, historical failure rate 3.333%, zero flaky runs.
- Zero Fix Verification records.

These rows prove persistence exists, not full product acceptance. Deterministic Deno tests cover evidence validation, redaction, memory fingerprinting/idempotency, fix-verification classifications and risk boundaries. Controlled authenticated UI/persistence tests using real completed workflow runs remain outstanding. Do not describe deterministic rules as LLM reasoning or treat a suggested fix as verified.

## 5. Realtime and chat security

- Hosted migration `20261211152538_secure_team_realtime_channels` is applied.
- Hosted `realtime.messages` has authenticated member-scoped SELECT/INSERT policies for Team Chat and Incident Chat topics and a member-scoped SELECT policy for Team Mission.
- SQL Realtime authorization regression tests cover member access, cross-workspace denial, non-member denial and anonymous denial.
- PR #117 passed the isolated Supabase Local Stack/Auth and SQL security tests.
- PR #118 merged actual authenticated WebSocket subscribe/send checks against the disposable Realtime service: own-workspace Team Chat, Incident Chat and Team Mission joins plus Broadcast send passed; cross-workspace, non-member and anonymous joins were denied. This is stronger than SQL policy simulation but is not a production WebSocket acceptance test.
- A live production authenticated WebSocket join/send and non-member denial test remains outstanding.

## 6. Authentication and GitHub App

- Main contains canonical production-origin/session redirect handling and regression coverage for the previously observed duplicate-login flow.
- Playwright covers mocked sign-in success/error, session reload, protected-route redirects, dashboard-to-Activity navigation, signup/reset and GitHub App callback parameter preservation.
- Production `/`, `/login` and `/activity` return the SPA shell (200).
- A fresh real production signup/login/password recovery and GitHub App callback with state validation, intended workspace ownership and repository scope has not been performed.
- Verify installation ownership cannot be changed by a concurrent callback or another workspace.

## 7. Alerts and notification safety

Latest hosted `alerts_sent` snapshot on 2026-12-27:

| Status | Rows |
|---|---:|
| pending | 0 |
| sent | 3 |
| skipped | 682 |

One email channel exists and is verified. No Telegram channel is configured or supported. Browser desktop notifications are opt-in and work only while the app is open with its authenticated Realtime connection. **Background Web Push is not implemented**: repository inspection found no Service Worker push handler, VAPID configuration, PushSubscription storage or push-delivery implementation.

The 30-second Supabase Cron job `devops-insight-alert-dispatch` is active. However, read-only Vault inspection confirms `alert_scheduler_secret` is absent, and `net._http_response` contains zero dispatch HTTP responses in the preceding 24 hours. The Cron wrapper therefore safely no-ops.

The GitHub Actions fallback workflow is configured every five minutes. Its latest successful run (2026-12-27 07:51 UTC) confirmed that the GitHub Actions secret is available and authenticated the request to `dispatch-alerts`. The endpoint returned `ok: true`, `workspace_count: 0`, `processed: 0`, `sent: 0`, `failed: 0`, `expired: 0`, `workspace_errors: 0`. This is a successful zero-work dispatch, **not proof of email delivery**. No pending alert rows existed in the current snapshot.

**Scheduler blocker:** add the existing GitHub Actions `ALERT_SCHEDULER_SECRET` value to Supabase Dashboard → Database → Vault as `alert_scheduler_secret`. The connected tools cannot retrieve the existing secret value or safely create the Vault entry. Do not request the value in chat, change secrets or run a manual dispatch. After the operator adds it, re-query Vault metadata and verify Cron's authenticated outbound HTTP response before declaring scheduler acceptance.

Before any future customer-facing alert delivery, show the exact recipient count and alert summary and obtain explicit approval. Do not force-send historical or newly queued alerts just to create test evidence.

## 8. Supabase security and performance

Latest read-only catalog/advisor evidence:
- All 30 public tables have RLS enabled; none are RLS-disabled.
- One public table has RLS enabled with no policy: `public.troubleshooting_memory_occurrences`. This is an internal occurrence ledger; both anon and authenticated roles have no table privileges.
- `private.api_rate_limits` is also RLS-enabled with no client policy; anon and authenticated have no table privileges.
- No anon SELECT/INSERT/UPDATE/DELETE table grants were found in the current privilege query.
- `auth_leaked_password_protection` is disabled (warning). Do not upgrade plans or change billing to enable it.
- Supabase Advisor reports 43 unused-index informational candidates. Do not drop indexes based on the advisor alone; use workload and query-plan evidence first.

The two no-policy findings are intentional deny-by-default internal tables. Do not add client policies to silence the advisor.

## 9. Backup and restore

The Free-plan operations runbook describes a manual encrypted export and a restore drill against a disposable target. Neither a production backup export nor a restore drill has been completed in this review. Schema-only dumps are not full project backups; Auth users/configuration, Storage objects, Edge Function deployments, secrets and provider configuration require separate recovery planning. Never perform a restore drill against production.

## 10. Release acceptance checklist

- [x] Repository/hosted migration parity verified (32/32).
- [x] All 14 deployed Edge Functions ACTIVE.
- [x] Main push CI green (3/3) on `f6faf58355458e7a1a4be3e73bea77fc7e232a2e`.
- [x] Isolated PostgreSQL RLS, workspace isolation, owner protection, webhook replay constraints and alert scheduler security tests pass.
- [x] Isolated Auth JWT → PostgREST → Edge Function → PostgreSQL invitation lifecycle tests pass on the disposable CI stack.
- [x] Private Realtime SQL policy tests pass.
- [x] Real private Realtime WebSocket integration tests pass on the disposable Supabase stack; production WebSocket acceptance remains separately open.
- [x] GitHub Actions scheduler request authenticated successfully; returned zero workspaces and sent zero messages.
- [x] Current alert snapshot has zero pending rows; three previously recorded provider-confirmed sends remain in audit history.
- [ ] Fresh real production signup/login/password recovery and GitHub App callback.
- [ ] Verify Auth Site URL and exact redirect allow-list.
- [ ] Provision two disposable test identities (Admin and Member) and an isolated test workspace using approved addresses; do not alter real customer memberships.
- [ ] Run Owner/Admin/Member and cross-workspace acceptance; remove disposable identities/workspace after evidence is captured.
- [ ] Live authenticated private Realtime WebSocket join/send/outsider-denial test using disposable identities; retain redacted test evidence.
- [ ] Controlled workflow acceptance for failure analysis, Fix Validator, Memory idempotency, Fix Verification and Deployment Risk.
- [ ] Implement and test real background Web Push: Service Worker lifecycle, VAPID keys, subscription persistence, workspace/member authorization, unsubscribe/expired-subscription handling and delivery retries. No implementation is currently present.
- [ ] Operator adds existing GitHub Actions `ALERT_SCHEDULER_SECRET` value to Supabase Vault as `alert_scheduler_secret`; do not paste the value into ChatGPT or commit it.
- [ ] Re-query Vault metadata and verify Cron's outbound HTTP response is authenticated and only genuinely due alerts are processed.
- [ ] Before any customer-facing alert delivery, show exact recipient count and alert summary and obtain explicit approval.
- [ ] Obtain secure backup export through Supabase dashboard/CLI using an operator-controlled secure destination.
- [ ] Restore into a separately approved disposable Supabase project/target and verify schema, data, Auth/Storage recovery boundaries; never restore over production.
- [ ] Re-run final read-only production audit.

## 11. Operator-only acceptance steps and current blockers

The connected GitHub/Supabase tools can inspect repository state and run read-only SQL, but they do not expose the GitHub Actions secret value, Supabase Vault secret creation, disposable Auth identity provisioning, a secure full-project backup export/download, or a separate restore target. Those are not safe to simulate by writing production SQL or creating unknown users.

Current operator actions required:
1. Add the existing `ALERT_SCHEDULER_SECRET` value to Supabase Vault under `alert_scheduler_secret` in the Dashboard. Do not share the value in chat.
2. Approve two disposable test email identities (Admin and Member) and an isolated workspace for live RBAC/Realtime tests; do not use customer accounts.
3. Approve a disposable Supabase restore target and secure backup destination for the recovery drill.
4. Approve any future customer-facing alert delivery only after scheduler health and exact recipients are verified.
5. Configure VAPID public/private keys through the appropriate frontend/server secret stores after Web Push code is implemented; never commit private keys.

The application code and CI can be advanced independently, but the production acceptance gates above cannot be truthfully marked complete until operator-controlled credentials, test identities and recovery infrastructure exist.

## Final verdict

**Main CI: passing. Supabase: healthy. New webhook ingestion: processing. GitHub Actions scheduler authentication: verified with zero work. Supabase Cron: Vault-blocked. Web Push: not implemented. Full production acceptance: incomplete.**

Do not claim 100% production readiness until the remaining authenticated operator acceptance, scheduler and backup/restore gates have evidence. Historical webhook backlog remains untouched.
