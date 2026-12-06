# Production Configuration and Acceptance

Last updated: 2026-12-06  
Application: https://dev-ops-insight-ai.vercel.app  
Supabase project: `mtrmvvtobbbjusiteyvp`

## Current deployed state

The frontend production deployment is READY at main commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e`, and main-branch Frontend, Database Security and Edge Functions CI passed. All 11 Supabase Edge Functions report ACTIVE, but the deployed `github-webhook` is operationally failing: at 2026-12-06 13:15:12 UTC the webhook table contained 6,517 records (5,914 failed, 598 unmatched, 1 processed), with zero installation mappings. Function logs showed 5,904 HTTP 503 webhook requests in the preceding 24 hours. No `complete-github-installation` invocation was observed; the most recent installation-link creation was on 2026-12-05 14:42 UTC. 12 migration records are applied in the hosted database. Two Team Chat migration version identifiers differ from the checked-in filenames; do not run `supabase db push` until the source/history alignment is reconciled. This is deployment completion, not end-to-end production acceptance.

## 1. Supabase Edge Function secrets

Open [Supabase Edge Function Secrets](https://supabase.com/dashboard/project/mtrmvvtobbbjusiteyvp/functions/secrets) and configure values there. Never commit them or paste them into ChatGPT.

| Secret name | Required for | Notes |
|---|---|---|
| `APP_BASE_URL` | Optional custom/preview frontend origin | Production origin is safely allow-listed and used as the invitation-link fallback; set this only when using a different trusted frontend origin |
| `GITHUB_APP_ID` | GitHub App integration | Numeric GitHub App ID |
| `GITHUB_APP_SLUG` | GitHub App installation URL | App slug |
| `GITHUB_APP_PRIVATE_KEY` | GitHub App API calls | Full PEM private key; server-side only |
| `GITHUB_WEBHOOK_SECRET` | Webhook signature validation | Must exactly match the GitHub App webhook secret |
| `ALERT_SCHEDULER_SECRET` | Scheduled alert dispatch | Generate at least 32 random characters; use the identical value in GitHub Actions |
| `ALERT_VERIFICATION_PEPPER` | Alert destination verification | Long, random, independent secret |
| `RESEND_API_KEY` | Optional email alerts | Workspace invitations use secure copy-and-share links and do not require an email provider |
| `EMAIL_FROM` | Optional email alerts | Required only when email alert delivery is enabled |
| `TELEGRAM_BOT_TOKEN` | Telegram alerts | Only if Telegram delivery is selected |

The hosted database has 12 applied migration records, including `20261204140926_allow_owner_to_select_new_workspace` and two Team Chat migrations whose hosted version IDs differ from repository filenames. Do not reapply any recorded migration or run `supabase db push` until this discrepancy is reconciled. The owner SELECT migration which lets a workspace owner read the row returned by their own INSERT while preserving member-only access for other users. Do not reapply it.

The internal `private.api_rate_limits` table has RLS enabled. It has no client policies or client table grants; the server-side `service_role` retains the required privileges and bypass-RLS capability.

Supabase automatically injects `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS`. Do not manually copy a service-role/secret key into frontend settings or any `VITE_` variable.

## 2. GitHub Actions scheduler configuration

Open [GitHub Actions repository settings](https://github.com/Aish-369/DevOps-Insight-AI/settings/secrets/actions).

Add:
- Repository **variable** `SUPABASE_FUNCTIONS_URL` = `https://mtrmvvtobbbjusiteyvp.supabase.co/functions/v1`
- Repository **secret** `ALERT_SCHEDULER_SECRET` = the exact same value configured in Supabase Edge Function Secrets.

The workflow supports the legacy `SUPABASE_FUNCTIONS_URL` repository secret as a fallback, but the URL is not sensitive and should normally be a repository variable. Then open [Scheduled alert dispatch](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/scheduled-alert-dispatch.yml) and run it with **Run workflow**. A successful response must report `ok: true`. Do not treat a green configuration check alone as proof that alerts were sent.

## 3. GitHub App configuration

Create or use a GitHub App owned by the project owner. Configure:
- Webhook URL: `https://mtrmvvtobbbjusiteyvp.supabase.co/functions/v1/github-webhook`
- Webhook secret: generate a strong random value and store the same value in Supabase as `GITHUB_WEBHOOK_SECRET`.
- Subscribe to: `installation`, `installation_repositories`, `workflow_run`, `workflow_job`, `push`, and `pull_request`.
- Repository permissions: Metadata **Read-only** and Actions **Read-only** for repository listing and workflow log access. Do not grant write permissions unless a later reviewed feature explicitly requires them.
- Store App ID, App slug and generated private key in Supabase as `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, and `GITHUB_APP_PRIVATE_KEY`.

**Required GitHub App Setup URL:** `https://dev-ops-insight-ai.vercel.app/integrations/github/callback`. This frontend callback route is registered in the application router. GitHub must redirect a completed installation to this exact URL with `installation_id`, `setup_action` and the one-time `state` query parameter. The callback page then invokes the `complete-github-installation` Edge Function. Hosted logs currently show no invocation of that function, so verify the GitHub App's Setup URL in its settings before attempting another installation. A valid callback must create one row in `public.github_installations` for the authorized workspace.

Install the App only on a controlled test repository first. Complete the app installation flow from the application and verify repository sync before connecting production repositories.

## 4. Auth redirect settings

In Supabase Authentication URL configuration, verify:
- Site URL: `https://dev-ops-insight-ai.vercel.app`
- Redirect allow-list includes: `https://dev-ops-insight-ai.vercel.app/auth/callback`
- Add only the exact local development callback URLs actually used by the team.

Test signup, email confirmation, login, logout and password recovery with a controlled account.

## 5. Realtime authorization requirement

The hosted `realtime.messages` partitioned table already has RLS enabled but no policies. `TeamChatPage` currently joins a public channel for Broadcast typing and Presence. Supabase documents that public channels skip RLS checks when "Allow public access" is enabled (the default); the current project setting is not available from the connector. Postgres Changes remain protected by the source table's RLS, so the confirmed concern is presence/typing metadata and spoofing, not message-body exposure.

PR #47 proposes membership-scoped RLS policies on `realtime.messages` and `private: true` channels. Its initial SQL suite passed; an added anon-role test exposed a missing schema-USAGE grant in the disposable fixture, which was corrected; latest PR #47 head passed all three CI workflows. A full Realtime WebSocket join remains unverified; PR #47 is not merged/deployed. Before production acceptance, verify the policy behavior through a local Realtime WebSocket test and disable "Allow public access" in Realtime Settings. This setting change requires separate approval. Do not ALTER the Realtime schema or re-enable RLS; the table is already RLS-enabled and the Realtime schema is locked down.

## 6. Deployed Edge Function source parity

Read-only source comparison found 10 of 11 deployed entrypoints byte-identical to main. The webhook handler differs only by package-relative import paths; shared webhook helpers match. The deployed installation callback, repository sync and webhook functions therefore contain the ownership race patterns described in PRs #43 and #44. The deployed failure analyzer v6 is stale: it uses `ci-rules-v2` and lacks the optional AI provider included by current main (`ci-rules-v3`).

## 7. Current live acceptance blockers (read-only snapshot, 2026-12-06)

- All 11 Edge Functions report ACTIVE, but gateway JWT verification is disabled; every user-facing handler must continue to enforce its own bearer-token validation and team-role checks.
- Hosted counts: four Auth users/profiles, one team, one team member, one invitation, zero GitHub installation mappings (one distinct installation ID appears in webhook events; ten callback states are expired and unconsumed), zero repositories and zero workflow runs.
- Webhook backlog: 7,125 failed and 598 unmatched deliveries have `INSTALLATION_NOT_MAPPED`; only one delivery is processed. Do not replay or delete these rows without a reviewed recovery plan.
- The current production Vercel deployment for main commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e` is READY. This does not establish browser-level or provider acceptance.
- Eight foreign-key index advisor findings remain on the hosted database. PR #45 contains proposed additive indexes but has not been applied.
- The two hosted Team Chat migration versions do not match the repository filenames. Preserve history and do not run `supabase db push`.

## 8. Live acceptance checklist

Use a non-production test repository and controlled accounts. Do not use customer repositories or send real notifications during initial validation.

1. Confirm all 11 Edge Functions still report ACTIVE.
2. Verify a request with no bearer token to a user-facing function is rejected; verify a member cannot invoke owner/admin-only operations.
3. Verify an invalid GitHub webhook signature is rejected. Then install the App on the test repository and confirm a signed `workflow_run` / `workflow_job` delivery is persisted once; replay the same delivery and verify deduplication.
4. Trigger a controlled failing GitHub Actions workflow. Verify the run and jobs appear in the product, analysis fetches logs, secret-like values are redacted, and a recognized cause includes an exact evidence excerpt.
5. Trigger an unknown failure and confirm the analyzer does not invent a root cause.
6. Create a workspace invitation and verify the owner can copy the link, the intended user must sign in with the invited email, acceptance adds exactly one membership, and the link cannot be reused. Configure one alert channel only after confirming the provider can be used within the strict zero-cost policy. Verify destination verification, one delivery, duplicate suppression, retry limits and conservative `delivery_unknown` handling.
7. Run the scheduled-dispatch workflow with the valid scheduler secret. Confirm the workflow returns `ok: true`; separately verify that an invalid secret cannot dispatch.
8. Test owner/admin/member permissions and cross-workspace access denial using separate controlled accounts.
9. Confirm Auth redirects and browser flows on the production origin.
10. Review Supabase function logs, GitHub Actions logs and provider delivery logs. Record evidence and unresolved issues in the readiness register.

## 9. Vercel public access gate

Read-only Vercel project metadata reports SSO protection enabled with `deploymentType = all_except_custom_domains`. The configured domains are only Vercel-managed `.vercel.app` hostnames; no custom domain is configured. The production deployment for main SHA `59cd017e81887bfef2aa022f0b1d11a02a07e75e` is READY, but anonymous access to the Vercel-managed production URL has not been established and may be gated by Vercel Authentication.

Vercel documents Standard Protection as protecting previews/deployment URLs while leaving the production domain public. If public SaaS access is intended, verify in a clean unauthenticated browser and request approval to change the project scope to Standard Protection (`prod_deployment_urls_and_all_previews`). This is a Vercel project setting change; it was not changed in this audit. Standard Protection is available on Hobby, so no paid upgrade is required.

## 10. Zero-cost and safety constraints

- Keep Supabase Free and Vercel Hobby/Free; do not create paid branches, upgrade plans or enable paid compute.
- Default failure analysis uses deterministic local rules, not an LLM. An optional Cloudflare Workers AI fallback exists only when `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AI_MODEL` are configured. Keep those settings unset unless the provider's current cost, quota and payment requirements are confirmed to satisfy the strict zero-cost policy.
- Resend and Telegram are optional provider integrations; check current free quotas/terms before enabling either. If a provider requires a card, paid plan or billable usage, leave that channel disabled.
- Never place server-only secrets in browser variables, GitHub source files, screenshots or chat.
- Gateway JWT verification is disabled for these functions by the checked-in Supabase config because the code performs its own authorization: user endpoints validate Supabase bearer tokens and team roles, the GitHub webhook verifies HMAC, and the scheduler validates its independent secret. Do not remove or weaken these in-function checks.
