# Production Readiness Register

Last reviewed: 2026-12-04  
Repository: `Aish-369/DevOps-Insight-AI`  
Integrated branch: `main`  
Supabase project: `mtrmvvtobbbjusiteyvp`

This register separates code/CI verification from hosted deployment and live-provider acceptance. Passing CI or deploying a function does not prove that GitHub, email, Telegram, or browser-to-production flows are operational.

## Verified current state

- Supabase project is `ACTIVE_HEALTHY`, PostgreSQL 17.11, region `ap-northeast-1`.
- Hosted migration history contains all ten applied migrations:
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
- `private.api_rate_limits` now has RLS enabled; direct `anon`/`authenticated` privileges remain revoked, while `service_role` retains required CRUD privileges and bypass-RLS access.
- All 11 repository Edge Functions were deployed and the live Supabase inventory returned 11 functions with status `ACTIVE`: `accept-team-invitation`, `analyze-failed-run`, `complete-github-installation`, `create-github-installation-link`, `create-team-invitation`, `dispatch-alerts`, `github-webhook`, `manage-team-member`, `revoke-team-invitation`, `sync-github-installation`, `verify-alert-channel`.
- Function gateway JWT verification is disabled as declared in `supabase/config.toml`; user-facing functions perform their own Supabase user validation and role checks, GitHub webhook verifies HMAC signatures, and scheduled dispatch checks its independent scheduler secret. Keep these in-function checks intact.
- Vercel production deployment for commit `816878f46f83c5b5fcf86f526e16767d2f0ffd91` is `READY`; verified project alias: `https://dev-ops-insight-ai.vercel.app`.
- Frontend CI for the same main commit passed, including npm audit, Vite security floor, unit tests, lint, typecheck, production build, Playwright browser regression and source archive packaging.
- PR #14 (zero-cost deterministic diagnostics) and PR #15 (dependency security remediation) are merged. PR #15 patched `cross-spawn` and React Router dependency advisories.
- Failure diagnostics are deterministic rules, not an LLM. No hosted model or AI API key is required.

## Remaining production blockers

| Area | Current status | Required action |
|---|---|---|
| Supabase Edge Function code deployment | COMPLETE | 11/11 functions report ACTIVE; nine user-facing functions redeployed with production/preview CORS allow-list, and invitation creation no longer depends on Resend |
| Hosted migrations | COMPLETE | All ten hosted migrations verified; do not reapply |
| Frontend deployment and CI | COMPLETE ON MAIN | Main production deployment is READY and main CI is green; PR #26 CI is green but its Vercel status is rate-limited, so the exact PR head is not deployed |
| Supabase Edge Function secrets | PARTIALLY CONFIGURATION-DEPENDENT | GitHub App, scheduler and optional alert providers still need setup; production CORS and share-link invitations no longer require APP_BASE_URL or Resend |
| GitHub App registration and installation | NOT VERIFIED | Configure App ID, slug, private key, webhook secret, required events/permissions; install on a non-production test repository |
| GitHub webhook live ingestion | NOT TESTED | Verify signature rejection, valid delivery persistence and duplicate-delivery handling |
| Failure-log analysis end-to-end | NOT TESTED | Trigger a controlled failing workflow and verify evidence, diagnosis and unknown-case handling |
| Scheduler | BLOCKED | Add repository variable `SUPABASE_FUNCTIONS_URL` and matching repository/Supabase secret `ALERT_SCHEDULER_SECRET`; run workflow_dispatch |
| Workspace creation and invitations | CODE + MIGRATION PRESENT; LIVE ACCEPTANCE PENDING | The owner SELECT migration is applied and PostgreSQL CI passes; live logs showed a 403 on workspace INSERT before that migration, and no post-migration creation test is recorded. Create a test workspace, then verify invite, email matching and one-time acceptance |
| Email alerts | NOT CONFIGURED / NOT TESTED | Configure Resend and verified sender only if this channel is selected |
| Telegram alerts | NOT CONFIGURED / NOT TESTED | Configure Telegram bot token only if this channel is selected |
| Supabase Auth Site URL / redirect allow-list | NOT VERIFIED | Confirm production origin and `/auth/callback` redirect |
| RBAC / workspace isolation in live environment | CI VERIFIED; LIVE ACCEPTANCE PENDING | The hosted project currently has zero teams/members; test owner/admin/member and cross-workspace denial with controlled accounts |
| End-to-end production acceptance | NOT COMPLETE | Complete the acceptance checklist in `docs/PRODUCTION-CONFIGURATION.md` |

## Required configuration (do not commit values)

See [Production Configuration and Acceptance](./PRODUCTION-CONFIGURATION.md) for exact secret names, GitHub App setup, scheduler configuration and safe test steps.

Supabase injects `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` for Edge Functions. Do not add secret/service-role keys to any `VITE_` variable or browser bundle.

## Latest live audit (2026-12-04)

- Read-only inventory: 10 hosted migrations; 11/11 Edge Functions ACTIVE; Vercel main production deployment READY.
- Current hosted counts are zero for teams, team members, GitHub installations, repositories, workflow runs, failure analyses, alert channels and alert deliveries. No live end-to-end workflow has been accepted yet.
- Supabase Security Advisor: leaked-password protection is disabled (Free-plan limitation). Performance Advisor reports two permissive `teams` SELECT policies and unindexed `incident_messages` foreign keys (`sender_id` and `(github_run_id, team_id)`). The 37 unused-index notices are not actionable before real workload exists; do not drop indexes based on an empty database.
- `private.api_rate_limits` has RLS enabled and no policies; read-only grants inspection confirmed no `anon` or `authenticated` table grants. The server-side `service_role` retains access, so this is intentional and not a client exposure.
- The latest UI PR #26 has Frontend, Edge Functions and Database Security checks passing. Its Vercel status check reports a deployment rate limit; do not treat the PR head as production-deployed. Main remains READY.

## Security and zero-cost policy

- Keep the project on existing Free/Hobby plans. Do not create paid Supabase branches, upgrade plans, enable paid compute or configure paid AI fallbacks.
- Keep GitHub App private key, webhook secret, scheduler secret, Supabase secret key, Resend key and Telegram token out of source control, browser variables and chat.
- Provider credentials are optional until the corresponding channel is selected. If a provider requires a card or paid plan, leave that channel disabled; do not enable billing or autopay.
- The analyzer uses local deterministic rules with bounded, redacted logs and evidence excerpts. It must not be described as generative AI.
- The current Supabase Free plan does not include leaked-password protection (HaveIBeenPwned check); retain this as a known plan limitation, not a fixed finding.
- The original SQL source for the pre-existing workspace foundation migration was unavailable; the repository copy is a reconstruction. Do not use it to overwrite an existing database or provision a new database without recovering and reviewing the original source.
- Do not blindly retry alerts in `delivery_unknown`; check provider delivery logs first, especially for Telegram.

## Release decision

**NOT PRODUCTION READY YET.** Code and deployment gates are materially advanced, including all 11 Edge Functions deployed. Production readiness requires secure provider configuration, GitHub App installation, verified Auth redirects, real webhook ingestion, a controlled failed-workflow analysis, alert delivery and live RBAC/workspace-isolation acceptance.
