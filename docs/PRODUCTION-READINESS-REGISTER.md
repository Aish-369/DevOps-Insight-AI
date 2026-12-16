# Production Readiness Register

Last reviewed: 2026-12-16 23:00 UTC  
Repository: `Aish-369/DevOps-Insight-AI`  
Production main commit: `08b01259905a084448ff44c46812ab35150c1e57`  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production URL: https://dev-ops-insight-ai.vercel.app

This register distinguishes repository/CI evidence, hosted deployment evidence, and authenticated live acceptance. A green CI run, ACTIVE Edge Function, or READY frontend deployment does not by itself prove a complete SaaS release.

## Executive verdict

**NOT YET PRODUCTION-ACCEPTED.** The frontend and backend are deployed, the main CI suites pass, current webhook ingestion is processing new events, and the major intelligence/security code paths exist in main. Remaining release gates are authenticated browser/OAuth acceptance, real Owner/Admin/Member and cross-workspace tests, private Realtime WebSocket acceptance, real intelligence feature acceptance, and safe alert/backlog operations.

No production database mutation, migration, Edge Function deployment, secret/configuration change, alert dispatch, or historical webhook replay was performed during this review.

## Repository and deployment evidence

- Main HEAD: `08b01259905a084448ff44c46812ab35150c1e57`.
- Main push CI: Frontend CI, Edge Functions CI, and Database Security CI all completed successfully.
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
| Workflow runs | 568 |
| Workflow jobs | 523 |
| Persisted failure analyses | 1 |
| Troubleshooting Memory entries | 0 |
| Deployment Risk assessments | 0 |
| Fix Verification records | 0 |

The two hosted memberships are both Owners. There are no live Admin or Member accounts in the current snapshot, so production Owner/Admin/Member behavior cannot be fully accepted with the present data. CI and isolated database tests pass, but they do not replace authenticated live tests using separate controlled accounts and two workspaces.

## GitHub webhook ingestion and backlog

Current hosted `webhook_events` status snapshot:

| Status | Rows | Latest received |
|---|---:|---|
| processed | 3,693 | 2026-12-16 10:50 UTC |
| failed | 13,364 | 2026-12-13 09:16 UTC |
| unmatched | 599 | 2026-12-16 02:55 UTC |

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

Hosted `alerts_sent` snapshot:

| Status | Kind | Rows | Attempts | Provider started |
|---|---|---:|---:|---:|
| pending | failure | 112 | 0 | 0 |
| pending | recovered | 350 | 0 | 0 |
| sent | recovered | 3 | 1 | 3 |

There are 462 pending alerts, all with zero attempts and no provider start recorded. These may represent real recipients. No alert was dispatched, reset, deleted, or marked complete.

**Action:** Do not run the scheduler or dispatch pending alerts until recipients, channel configuration, provider free-tier constraints, deduplication, and intended test scope are reviewed and explicitly approved. Validate against a dedicated test channel first.

## Supabase security and performance findings

Latest read-only review confirms:
- `auth_leaked_password_protection`: disabled warning. Do not upgrade the plan or change billing to enable it.
- `rls_enabled_no_policy`: informational findings for internal tables `private.api_rate_limits` and `public.troubleshooting_memory_occurrences`. These are deny-by-default; prior privilege checks showed no browser-role table grants. Do not add client policies to silence the warning.
- `unindexed_foreign_keys`: 11 informational candidates across deployment-risk, fix-verification, troubleshooting-memory and occurrence tables. Review query plans and workload before proposing indexes.
- `unused_index`: 37 informational candidates. Do not drop indexes based on the advisor alone.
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
- [ ] Review the 462 pending alerts and test delivery only to a controlled channel after explicit approval.
- [ ] Re-run a final read-only production audit after the above acceptance evidence is recorded.

## Final verdict

**Deployment: healthy. CI: passing. New webhook ingestion: processing. Full production acceptance: incomplete.**

The remaining blockers are authenticated browser/OAuth testing, live role/tenant tests with Admin and Member accounts, WebSocket authorization acceptance, controlled end-to-end intelligence feature tests, and safe alert delivery acceptance. Historical webhook backlog and pending alerts must remain untouched unless separately approved. A production-ready claim is not justified until these gates have evidence.
