# Production Readiness Register

Last reviewed: 2026-12-25 13:25 UTC  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `e56ff62eac0f5de17c5663caa7dda4158617c0a5`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register distinguishes repository/CI evidence, hosted deployment evidence, and authenticated live acceptance. A green CI run, ACTIVE Edge Function, or READY frontend deployment does not by itself prove a complete SaaS release.

## Executive verdict

**NOT YET PRODUCTION-ACCEPTED.** The frontend and backend are deployed, all three main CI workflows pass on the current main commit, and the migration source/history reconciliation is complete (32 repository migrations match 32 hosted applied migrations). Remaining release gates are authenticated browser/OAuth acceptance, live Owner/Admin/Member and cross-workspace tests, private Realtime WebSocket acceptance, controlled intelligence feature acceptance, and alert scheduler configuration/acceptance.

No production database mutation, migration, Edge Function deployment, secret/configuration change, alert dispatch, or historical webhook replay was performed during this review.

## Repository and deployment evidence

- Main HEAD: `e56ff62eac0f5de17c5663caa7dda4158617c0a5` (PR #115 squash merge).
- Main push CI on this exact commit: Frontend CI, Edge Functions CI, and Database Security CI all completed successfully (3/3).
- Vercel production deployment for this main commit: **READY**.
- Vercel runtime errors: none returned for the preceding 24-hour query.
- Supabase project: ACTIVE/HEALTHY, PostgreSQL 17.11, region `ap-northeast-1`.
- All 15 deployed Edge Functions report ACTIVE.
- Relevant deployed functions: `github-webhook` v11, `complete-github-installation` v12, `analyze-failed-run` v15, `replay-github-webhook-delivery` v6, `assess-deployment-risk` v1, and `verify-fix` v1.
- Hosted migration history includes the controlled webhook replay, private Realtime, chat metadata hardening, advanced intelligence, and fix-verification evidence migrations. Do not reapply or rename already-applied migrations.

## Live workspace and product data snapshot

Read-only hosted queries returned:

| Entity | Count |
|---|---:|
| Teams | 2 |
| Team memberships | 2 |
| Membership roles | 2 Owner; 0 Admin; 0 Member |
| GitHub installation mappings | 1 |
| Team repository mappings | 1 |
| Workflow runs | 1,130 |
| Workflow jobs | 1,075 |
| Persisted failure analyses | 3 |
| Troubleshooting Memory entries | 1 |
| Deployment Risk assessments | 1 |
| Fix Verification records | 0 |

The two hosted memberships are both Owners. There are no live Admin or Member accounts in the current snapshot, so production Owner/Admin/Member behavior cannot be fully accepted with the present data. CI and isolated database tests pass, but they do not replace authenticated live tests using separate controlled accounts and two workspaces.

## GitHub webhook ingestion and backlog

Current hosted `webhook_events` status snapshot:

| Status | Rows | Latest received |
|---|---:|---|
| processed | 7,329 | 2026-12-25 read-only snapshot |
| failed | 13,365 | historical; no replay attempted |
| unmatched | 600 | historical/current mix; no replay attempted |

- All 13,364 failed rows are recorded as `INSTALLATION_NOT_MAPPED`.
- Of the unmatched rows, 598 are `INSTALLATION_NOT_MAPPED`; one is `WORKFLOW_RUN_ALREADY_LINKED`.
- New `workflow_run`, `workflow_job`, `push`, and `pull_request` events have been processed successfully through 2026-12-16 10:50 UTC.
- The historical failed rows are older than GitHub's three-day redelivery window at the time of this review. Most unmatched rows are also historical and ineligible; the already-linked event must not be replayed.
- The controlled replay endpoint is active, but its existence does not make expired, ownership-conflicted, already-processed, or otherwise ineligible events replayable.

**Action:** Leave the historical backlog untouched. Do not bulk replay, mark rows processed, reset attempts, or delete event history. Continue monitoring fresh signed deliveries and only consider a single delivery replay when the endpoint confirms that exact delivery is eligible and the workspace owner/admin explicitly requests it.

## Failure analysis and advanced intelligence

One persisted analysis exists for workflow run `49729061347`:

- Category: `unknown`; confidence: `low`; model: `rules-v1`.
- It was created at 2026-12-16 10:19 UTC with ruleset `ci-rules-v3`.
- The corresponding GitHub Actions job log shows an npm audit failure caused by a moderate `semver` advisory (`GHSA-rfgr-cjwv-66j6`).
- Commit `871dba8ee00586179e30b07dde662361cf6996e8` (2026-12-16 10:28 UTC) added evidence-backed npm audit vulnerability classification and bumped the ruleset to `ci-rules-v4`.
- The production `analyze-failed-run` function was updated to version 15 at 2026-12-16 10:29 UTC, after that fix commit.
- Main CI subsequently passed on `08b0125`.

This establishes that the stored `unknown` result predates the ruleset fix. It does **not** prove that a fresh authenticated reanalysis now returns the expected classification. Run a controlled authenticated reanalysis of this run (or an equivalent test-repository run) and verify exact evidence, redaction, persisted result, and memory behavior before accepting the feature.

Advanced intelligence code and active functions exist in main/production:
- Evidence-gated Fix Validator: present; no fix is auto-applied and suggestions are not represented as proven fixes.
- Workflow Fix Verification: function active; no live verification records yet.
- Troubleshooting Memory: function integration present; no live memory records yet.
- Deployment Risk Predictor: function active; no live assessment records yet.
- Optional AI providers remain optional; deterministic rules are the safe fallback. Do not add paid providers, billing, or frontend secrets.

## Realtime and chat security

- Hosted migration `20261211152538_secure_team_realtime_channels` is applied.
- The hosted `realtime.messages` table has membership-scoped authenticated SELECT and INSERT policies for Team Chat and Incident Chat topics.
- Main frontend code uses private channels; CI includes regression coverage.
- Team Chat metadata/privilege hardening migrations are present in hosted history.
- A live authenticated WebSocket join/subscribe test and non-member denial test have not been performed in this review.
- The dashboard-level Realtime public-access setting was not independently verified.

**Action:** Test with two controlled workspaces: member join succeeds only for their workspace; anonymous and non-member joins/subscriptions fail; unauthorized writes, edits, reactions, and read receipts are denied.

## Authentication and GitHub App

- Main contains the canonical production-origin/session redirect handling and regression coverage for the previously observed duplicate-login flow.
- One GitHub installation and one repository mapping now exist.
- Fresh authenticated browser acceptance of signup/login, OAuth/App callback, state validation, return URL preservation, and repository scope has not been performed here.
- Verify that the installation remains associated with the intended workspace and cannot be transferred by a concurrent callback or a different workspace.

## Alerts and notification safety

Hosted `alerts_sent` snapshot (2026-12-25 read-only query):

| Status | Rows |
|---|---:|
| pending | 0 |
| sent | 3 |
| skipped | 670 |

The earlier 462-pending snapshot is stale; the current query returns zero pending rows. The 3 sent and 670 skipped records remain historical delivery outcomes. No alert was dispatched, reset, deleted, or marked complete during this audit.

**Scheduler blocker:** the Supabase Cron job is active every 30 seconds, but the Vault secret `alert_scheduler_secret` is missing, so Cron runs safely no-op. The GitHub Actions fallback has successfully authenticated one scheduled dispatch request, which returned `workspace_count: 0` and `processed: 0`; reliable five-minute cadence has not been proven. The user will add the existing `ALERT_SCHEDULER_SECRET` value to Supabase Vault later. Do not request the value in chat, change secrets, or run manual dispatch.

## Supabase security and performance findings

Latest read-only review confirms:
- `auth_leaked_password_protection`: disabled warning. Do not upgrade the plan or change billing to enable it.
- `rls_enabled_no_policy`: informational findings for internal tables `private.api_rate_limits` and `public.troubleshooting_memory_occurrences`. These are deny-by-default; prior privilege checks showed no browser-role table grants. Do not add client policies to silence the warning.
- `unindexed_foreign_keys`: 11 informational candidates across deployment-risk, fix-verification, troubleshooting-memory and occurrence tables. Review query plans and workload before proposing indexes.
- `unused_index`: 43 informational candidates in the latest advisor result. Do not drop indexes based on the advisor alone.
- No production SQL/DDL was changed during this review.

## Open pull requests and branch hygiene

Several older remediation PRs remain open even though parts of their work are already present in current main and/or deployed. Their bases are substantially behind main. In particular, old PRs covering intelligence, auth, webhook replay, installation ownership and private Realtime must be compared at the file level against current main before any action.

- Do not merge stale PRs or duplicates blindly.
- Do not close a PR solely because its title overlaps a feature now in main; first verify whether its remaining diff contains unique, still-needed changes.
- Main CI is green; do not treat old PR-head CI or stale PR descriptions as current production evidence.
- Keep production DB, secrets, GitHub App permissions, Auth/Realtime settings, scheduler, and webhook recovery unchanged without explicit approval.

## Release acceptance checklist

- [ ] Complete a fresh authenticated production login and GitHub App callback; verify canonical origin, state, workspace ownership and repository sync.
- [ ] Re-run the npm vulnerability failure analysis using the current `ci-rules-v4` analyzer and verify exact evidence plus secret redaction.
- [ ] Test a genuinely unknown failure and confirm no invented cause or unsafe remediation.
- [ ] Validate Fix Validator persistence and human-review-only behavior.
- [ ] Validate Troubleshooting Memory creates an observed entry only from verified evidence and does not inflate counts on retry.
- [ ] Validate Fix Verification against comparable real runs; ensure it never claims causation.
- [ ] Validate Deployment Risk on a completed successful run with sufficient earlier history; confirm limitations when history/commit comparison is missing.
- [ ] Run authenticated Owner/Admin/Member and two-workspace isolation tests with controlled accounts.
- [ ] Run private Team/Incident Realtime WebSocket join, subscription and denial tests.
- [ ] Verify fresh signed webhook delivery, duplicate idempotency and job/run synchronization; leave expired backlog untouched.
- [ ] After the user adds `alert_scheduler_secret` to Supabase Vault, verify the Cron dispatcher authenticates and safely processes only genuinely due alerts; test delivery only through an approved controlled channel.
- [ ] Re-run a final read-only production audit after the above acceptance evidence is recorded.

## Final verdict

**Deployment: healthy. CI: passing. New webhook ingestion: processing. Full production acceptance: incomplete.**

The remaining blockers are authenticated browser/OAuth testing, live role/tenant tests with Admin and Member accounts, WebSocket authorization acceptance, controlled end-to-end intelligence feature tests, and scheduler configuration/acceptance after the user supplies the Vault secret. Historical webhook backlog must remain untouched unless a specific delivery is proven eligible and separately approved. A production-ready claim is not justified until these gates have evidence.
