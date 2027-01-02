# Production Readiness Register

Last reviewed: 2027-01-02  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `0d883bbb87646030cf1e706bf64f8ae32ac685c1`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register distinguishes source/CI evidence, hosted deployment evidence and authenticated live acceptance. A green CI run, ACTIVE Edge Function or READY frontend deployment does not by itself prove a complete SaaS release.

## Executive verdict

**MAIN CI GREEN; VERCEL PRODUCTION READY; WEB PUSH MIGRATION AND FUNCTIONS DEPLOYED; FINAL PUSH ACTIVATION AND ACCEPTANCE BLOCKED ON VAPID SECRETS AND OPERATOR TEST SETUP.**

- Main HEAD is `0d883bbb87646030cf1e706bf64f8ae32ac685c1`; PR #123, #124, #125, #126, #128 and #129 are merged.
- Frontend CI, Edge Functions CI and Database Security CI passed on this exact main commit (**3/3**).
- PR #126 also passed the full Supabase Local Stack Security CI, including complete migration reset, Auth/PostgREST/Edge integration and private Realtime WebSocket checks.
- Supabase is ACTIVE_HEALTHY; 15/15 currently deployed Edge Functions are ACTIVE; hosted migration history is 33/33. The Web Push migration is applied and its subscription table is RLS-protected with no anon/authenticated grants.
- The 30-second Supabase Cron job is active, but Vault secret `alert_scheduler_secret` is absent. The Cron wrapper safely no-ops.
- GitHub Actions scheduled-dispatch secret is configured and the latest run authenticated successfully, but returned `workspace_count: 0`, `processed: 0`, `sent: 0`; this proves endpoint authentication, not email delivery.
- Fresh read-only alert snapshot on 2027-01-02: 3 sent, 738 skipped, 0 pending rows. No customer-facing alert was dispatched during this refresh.
- Web Push migration is applied; `manage-web-push` v1 and updated `dispatch-alerts` v15 are ACTIVE. VAPID secrets still require operator configuration, so real background delivery and closed-browser acceptance remain unverified.
- Push delivery currently mirrors eligible email alerts after provider acceptance; it does not replace every foreground Team Mission Realtime announcement.
- This refresh used read-only production queries. No production schema/data mutation, migration, Edge Function redeployment, secret change, Auth/Realtime configuration change, alert dispatch or historical webhook replay was performed.

## 1A. Fresh live verification — 2027-01-02

The following checks were repeated against the connected production project and GitHub/Vercel state:

- GitHub default branch `main` is at `24e650a179d67811ec69d1f2e1f3a53d52750d87`; latest Frontend, Edge Functions and Database Security push workflows all completed successfully (**3/3**).
- Vercel production deployment for the current main commit is `READY` (deployment `dpl_HsgNKLzmJRTPBfrWUSrjBummX1uR`) and the production alias resolves to `dev-ops-insight-ai.vercel.app`.
- Supabase project is `ACTIVE_HEALTHY` on PostgreSQL 17.11. The hosted migration count is **33**; `public.web_push_subscriptions` exists with RLS enabled, one deny policy, and zero anon/authenticated table grants. The migration was applied as `20270102093400_add_team_web_push_subscriptions`.
- Exactly **15** Edge Functions are listed as ACTIVE. `manage-web-push` is deployed at version 1 and `dispatch-alerts` at version 15. Background Web Push is not operational until VAPID secrets are configured and an approved end-to-end test succeeds.
- Alert queue snapshot: **0 pending, 3 sent, 738 skipped**. The latest scheduled GitHub Actions dispatch authenticated and completed, but processed **0 workspaces** and sent **0** messages.
- Supabase Vault metadata confirms `alert_scheduler_secret` is absent. The active 30-second Cron job remains unable to authenticate its dispatch request and safely no-ops.
- Supabase health advisor returned no findings. Security advisor still reports leaked-password protection disabled and two RLS-enabled/no-policy internal tables; those two tables are intentionally deny-by-default and must not receive broad client policies. Performance advisor reports 43 unused-index candidates; no index should be dropped without query-plan/workload evidence.
- Live data snapshot: 2 team memberships, 1,539 workflow runs, 13,365 failed historical webhook events and 601 unmatched events. Historical webhook backlog was not modified.

This follow-up applied one reviewed additive migration and deployed the two Web Push Edge Functions. It did not alter secrets, change Auth settings, create test identities, dispatch alerts or replay historical webhook deliveries.

## 1. Repository and deployment evidence

- Main HEAD: `0cb9070790f4fe5fe5bda0c8c08aa91bbeff751e` (PR #126 background Web Push implementation merged).
- Latest main push CI on `0d883bbb87646030cf1e706bf64f8ae32ac685c1`: Frontend CI [run 53279371808](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279371808), Edge Functions CI [run 53279371766](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279371766) and Database Security CI [run 53279371812](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279371812) all completed successfully (**3/3**). The dependency audit remediation in PR #129 upgrades `minimatch` to 11.0.33 and `@isaacs/nonrecursive-glob-match` to 1.1.15.
- PR #126 head `03eee01bb917b514d400ca721b8940478b9919ae` passed Frontend, Edge Functions, Database Security and [Supabase Local Stack Security CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/52089884693). This includes Web Push RFC 8291 payload decrypt/round-trip, VAPID signature verification, subscription RLS/privilege checks and complete disposable Supabase migration/Auth/Realtime acceptance.
- Frontend CI included dependency audit, Vite security floor, foundation tests, ESLint, TypeScript, production build and Playwright browser regression tests; every step passed.
- Vercel production deployment is READY for current main commit `24e650a179d67811ec69d1f2e1f3a53d52750d87` (deployment `dpl_6GmAT5qtUAwPVJYJQB8ppJtzohVZ`) with alias `dev-ops-insight-ai.vercel.app`. This confirms deployment status, not a closed-browser push delivery test.
- Supabase: `ACTIVE_HEALTHY`, PostgreSQL 17.11. All 14 deployed Edge Functions report ACTIVE.
- Hosted migration history: 32 applied migrations; latest version `20261221144715`. Repository main has 33 migration files; `20261227120000_add_team_web_push_subscriptions` remains pending production application.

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

One email channel exists and is verified. No Telegram channel is configured or supported. Browser desktop notifications are opt-in and work only while the app is open with its authenticated Realtime connection.

**Background Web Push source is implemented and merged (PR #126), but production activation is pending.** The change adds:
- `/sw.js` Service Worker to display background notifications and safely navigate to the app.
- Alert Settings opt-in, browser permission, subscribe/unsubscribe and workspace-scoped status.
- `web_push_subscriptions` migration with RLS and no direct anon/authenticated table access.
- `manage-web-push` Edge Function for authenticated, member-scoped subscription lifecycle.
- RFC 8291 `aes128gcm` encryption and VAPID ES256 signing using Web Crypto; expired 404/410 endpoints are removed.
- Best-effort push delivery after an eligible email alert is accepted. Push failures do not change email delivery state.
- Deno protocol tests for payload decrypt/round-trip and VAPID signature validation; PostgreSQL RLS/privilege integration tests.

The current production deployment includes the frontend source, but the hosted database still has only 32 migrations and 14 Edge Functions. The new migration is not applied, `manage-web-push` is not deployed, and `dispatch-alerts` is not updated in production. VAPID secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` are not configured. Therefore background delivery is not active. The implementation currently mirrors eligible email alerts only, not every Team Mission Realtime event.

The 30-second Supabase Cron job `devops-insight-alert-dispatch` is active. However, read-only Vault inspection confirms `alert_scheduler_secret` is absent, and `net._http_response` contains zero dispatch HTTP responses in the preceding 24 hours. The Cron wrapper therefore safely no-ops.

The GitHub Actions fallback workflow is configured every five minutes. Latest inspected scheduled run on 2027-01-02 (run #106, [workflow run 53272827604](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53272827604)) authenticated successfully and returned `ok: true`, `workspace_count: 0`, `processed: 0`, `sent: 0`, `failed: 0`, `expired: 0`, `workspace_errors: 0`. This is a successful zero-work dispatch, **not proof of email delivery**. No pending alert rows existed in the current snapshot.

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
- [x] Main push CI green (3/3) on latest main commit `24e650a179d67811ec69d1f2e1f3a53d52750d87`.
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
- [x] Implement and merge background Web Push source, authenticated subscription lifecycle, Service Worker, RFC 8291/VAPID protocol tests and PostgreSQL subscription isolation tests (PR #126; all CI passed).
- [x] Apply Web Push subscription migration `20270102093400_add_team_web_push_subscriptions`; verify table exists, RLS is enabled, one deny policy exists and anon/authenticated grants are zero.
- [ ] Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in Supabase Edge Function secrets, then run approved subscription and closed-browser delivery acceptance. `manage-web-push` v1 and `dispatch-alerts` v15 are already deployed.
- [ ] Verify unsubscribe, multi-workspace endpoint behavior and expired 404/410 endpoint cleanup in the hosted environment.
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
2. Configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` as Supabase Edge Function secrets. Generate the key pair locally using the free `web-push` CLI; never paste the private key into chat or commit it.
3. The Web Push migration is applied and `manage-web-push` v1 plus `dispatch-alerts` v15 are deployed. Configure VAPID secrets, then run the controlled acceptance tests. No secret values should be pasted into chat or committed.
4. Approve two disposable test email identities (Admin and Member) and an isolated workspace for live RBAC/Realtime tests; do not use customer accounts.
5. Approve a disposable Supabase restore target and secure backup destination for the recovery drill.
6. Approve any future customer-facing alert delivery only after scheduler health and exact recipients are verified.

The application code and CI can be advanced independently, but the production acceptance gates above cannot be truthfully marked complete until operator-controlled credentials, test identities and recovery infrastructure exist.

## Final verdict

**Main CI: passing. Supabase: healthy; 33/33 migrations and 15/15 Edge Functions ACTIVE. Vercel production deployment: READY. Web Push migration and functions are deployed, but VAPID secrets and real background delivery acceptance remain pending. GitHub Actions scheduler authentication: verified with zero work. Supabase Cron: Vault-blocked. Full production acceptance: incomplete.**

Do not claim 100% production readiness until the remaining authenticated operator acceptance, scheduler and backup/restore gates have evidence. Historical webhook backlog remains untouched.
