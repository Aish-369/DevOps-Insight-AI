# Production Readiness Register

Last reviewed: 2026-12-26  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `a71a627ac19d36f805da88b0bab370f8064e532c`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register distinguishes source/CI evidence, hosted deployment evidence and authenticated live acceptance. A green CI run, ACTIVE Edge Function or READY frontend deployment does not by itself prove a complete SaaS release.

## Executive verdict

**DEPLOYMENT HEALTHY; PHASE 3 IMPLEMENTATION DEPLOYED; FINAL PRODUCTION ACCEPTANCE INCOMPLETE.**

- Repository and hosted migration history are aligned at **32/32**.
- All **14** deployed Edge Functions are ACTIVE.
- Current main push CI passed Frontend CI, Edge Functions CI and Database Security CI (**3/3**).
- Vercel production deployment for the current main commit is READY.
- PR #117's isolated Supabase Local Stack/Auth integration, PostgreSQL RLS and frontend checks passed. PR #118's actual authenticated Realtime WebSocket integration checks also passed on the disposable Supabase stack and are now merged.
- PR #118 passed actual authenticated Realtime WebSocket tests on the disposable CI stack. Frontend, Database Security, Edge Functions, Supabase Local Stack/Auth and Vercel Preview Comments checks all passed on that PR head. This does not replace live production WebSocket acceptance.

No production schema/data mutation, migration, Edge Function redeployment, secret change, Auth/Realtime configuration change, alert dispatch or historical webhook replay was performed during this review.

## 1. Repository and deployment evidence

- Main HEAD: `f85c4e735c74a34662b5418a3eae1fc47dc2513b` (production acceptance register correction, PR #122).
- Main push CI on this exact commit: Frontend CI, Edge Functions CI and Database Security CI all completed successfully (**3/3**).
- Vercel production deployment: **READY**, deployment `dpl_AgxvsHj3HRpuhYJsn6bGckMk4thV`, built from current main commit `f85c4e735c74a34662b5418a3eae1fc47dc2513b`.
- Production HTTP smoke checks for `/`, `/login` and `/activity` returned HTTP 200 and the SPA shell; this does not prove authenticated client-side navigation.
- Vercel runtime-error status was not re-queried during this acceptance pass; do not infer zero errors from HTTP smoke checks.
- Supabase: `ACTIVE_HEALTHY`, PostgreSQL 17.11, region `ap-northeast-1`.
- All 14 deployed Edge Functions report ACTIVE. Relevant deployed versions: `github-webhook` v13, `complete-github-installation` v12, `analyze-failed-run` v17, `dispatch-alerts` v14, `replay-github-webhook-delivery` v6, `assess-deployment-risk` v2 and `verify-fix` v2.

## 2. Live workspace and product data snapshot

Latest read-only hosted queries:

| Entity | Count |
|---|---:|
| Teams | 2 |
| Team memberships | 2 (2 Owner, 0 Admin, 0 Member) |
| GitHub installation mappings | 1 |
| Team repository mappings | 1 |
| Workflow runs | 1,195 |
| Workflow jobs | 1,140 |
| Persisted failure analyses | 3 |
| Troubleshooting Memory entries | 1 |
| Deployment Risk assessments | 1 |
| Fix Verification records | 0 |

The current read-only Auth snapshot shows 4 Auth users but only 2 team memberships, both Owner. A fresh query confirms the role split is 2 Owner, 0 Admin, 0 Member. There are no live Admin or Member memberships, so production Owner/Admin/Member behavior cannot be accepted using the current production accounts. Do not promote a real user or modify production roles just to manufacture test evidence; use separately approved disposable test identities/workspace. Isolated PostgreSQL and Auth integration tests cover the permission matrix, but they do not replace live acceptance with separate controlled accounts.

## 3. GitHub webhook ingestion and backlog

Latest read-only `webhook_events` snapshot:

| Status | Rows | Latest received |
|---|---:|---|
| processed | 7,763 | 2026-12-25 14:01 UTC |
| failed | 13,365 | 2026-12-21 14:15 UTC |
| unmatched | 600 | 2026-12-20 23:39 UTC |

Failure/unmatched breakdown:
- Failed: 13,364 `INSTALLATION_NOT_MAPPED`; one `PENDING_WORKFLOW_JOB_LOOKUP_FAILED`.
- Unmatched: 598 `INSTALLATION_NOT_MAPPED`; two `WORKFLOW_RUN_ALREADY_LINKED`.
- Fresh signed webhook ingestion continues to process events.
- No pending normalized workflow-job records were returned by the latest query.

Leave the historical failed/unmatched backlog untouched. Do not bulk replay, mark rows processed, reset attempts or delete history. Only consider a single delivery when the controlled replay endpoint confirms that exact delivery is eligible and an owner/admin separately approves it.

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

Latest hosted `alerts_sent` snapshot:

| Status | Rows |
|---|---:|
| pending | 7 |
| sent | 3 |
| skipped | 675 |

One email channel exists and is verified. No Telegram channel is configured or supported. Browser desktop notifications are opt-in and work only while the app is open with its authenticated Realtime connection. The 30-second Cron job is active and its SQL wrapper returns successfully, but the wrapper explicitly returns without making an HTTP request while Vault secret `alert_scheduler_secret` is absent. A read-only production check on 2026-12-26 confirmed the Vault secret count is zero, and `net._http_response` has no corresponding dispatch requests. Seven failure alerts are currently pending. A fresh read-only check confirms 7 pending, 3 sent, 2 Owner memberships, 4 Auth users, no `alert_scheduler_secret` in Vault, an active Cron job, and zero outbound HTTP requests recorded by `net._http_response` in the preceding 24 hours. They have not been manually dispatched. This is not evidence of alert delivery.

**Scheduler blocker:** the Supabase Cron job is active every 30 seconds, but Vault secret `alert_scheduler_secret` is missing, so Cron safely no-ops. One prior GitHub Actions fallback request authenticated successfully and processed zero workspaces; reliable five-minute cadence and actual delivery are not proven. The operator must add the existing GitHub Actions secret value to Supabase Vault later. The current connected tools do not expose the secret value and must not be used to bypass that operator step. Do not request the value in chat, change secrets or run manual dispatch.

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
- [x] Main push CI green (3/3); current Vercel production deployment READY.
- [x] Isolated PostgreSQL RLS, workspace isolation, owner protection, webhook replay constraints and alert scheduler security tests pass.
- [x] Isolated Auth JWT → PostgREST → Edge Function → PostgreSQL invitation lifecycle tests pass on PR #117.
- [x] Private Realtime SQL policy tests pass.
- [x] Real private Realtime WebSocket integration tests pass on the disposable Supabase stack in PR #118; production WebSocket acceptance remains separately open.
- [ ] Fresh real production signup/login/password recovery and GitHub App callback.
- [ ] Verify Auth Site URL and exact redirect allow-list.
- [ ] Provision two disposable test identities (Admin and Member) and an isolated test workspace using approved addresses; do not alter real customer memberships.\n- [ ] Run Owner/Admin/Member and cross-workspace acceptance; remove the disposable identities/workspace after evidence is captured.
- [ ] Live authenticated private Realtime WebSocket join/send/outsider-denial test using the disposable identities; retain redacted test evidence.
- [ ] Controlled workflow acceptance for failure analysis, Fix Validator, Memory idempotency, Fix Verification and Deployment Risk.
- [ ] Operator adds the existing GitHub Actions `ALERT_SCHEDULER_SECRET` value in Supabase Dashboard → Database → Vault as secret name `alert_scheduler_secret`; do not paste the value into ChatGPT or commit it.\n- [ ] Re-query Vault metadata to confirm the name exists, then verify Cron's outbound HTTP response is authenticated and the scheduler only processes genuinely due alerts.\n- [ ] Before any customer-facing alert delivery, show the exact recipient count and alert summary and obtain explicit approval; do not send the current seven pending alerts by default.
- [ ] Obtain a secure backup export through the Supabase dashboard/CLI using an operator-controlled secure destination (not chat).\n- [ ] Restore into a separately approved disposable Supabase project/target and verify schema, data, Auth/Storage recovery boundaries; never restore over production.
- [ ] Re-run final read-only production audit.

## 10. Operator-only acceptance steps and current blockers

The connected GitHub/Supabase tools can inspect repository state and run read-only SQL, but they do not expose the GitHub Actions secret value, Supabase Vault secret creation, disposable Auth identity provisioning, a secure full-project backup export/download, or a separate restore target. Those are not safe to simulate by writing production SQL or creating unknown users.

Current operator actions required:
1. Add the existing `ALERT_SCHEDULER_SECRET` value to Supabase Vault under `alert_scheduler_secret` in the Dashboard. Do not share the value in chat.
2. Provide/approve two disposable test email identities (Admin and Member) and an isolated workspace for live RBAC/Realtime tests; do not use customer accounts.
3. Provide an approved disposable Supabase restore target and secure backup destination for the recovery drill.
4. Approve sending any queued customer-facing alerts only after the scheduler and recipient list are verified.

Until these are available, production acceptance is blocked by missing operator-controlled credentials/identities/recovery infrastructure, not by a claim that the application code is finished.

## Final verdict

**Deployment: healthy. Main CI: passing. New webhook ingestion: processing. Phase 3 implementation: deployed. Full production acceptance: incomplete.**

Do not claim 100% production readiness until the remaining authenticated operator acceptance, scheduler and backup/restore gates have evidence. Historical webhook backlog remains untouched.
