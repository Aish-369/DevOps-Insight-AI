# Production Configuration and Acceptance

Last updated: 2026-12-07  
Application: https://dev-ops-insight-ai.vercel.app  
Supabase project: `mtrmvvtobbbjusiteyvp`

## Current deployed state

The frontend production deployment is READY for main commit `463124029da8a3edc6f2100a2d8d4d9a6ab776f6`. All 11 deployed Supabase Edge Functions report ACTIVE, but the GitHub webhook function is failing because no GitHub installation is mapped to a workspace. Hosted migration history contains 12 versions; repository filenames differ for the two Team Chat migrations and the original foundation SQL is reconstructed. Do not run `supabase db push`, reapply migrations, or rewrite hosted migration history until the discrepancy is reconciled. This is deployment completion, not end-to-end production acceptance.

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

The hosted database has 12 migration versions, including `20261204140926_allow_owner_to_select_new_workspace`, which lets a workspace owner read the row returned by their own INSERT while preserving member-only access for other users. Do not reapply it. The hosted Team Chat migration versions differ from the repository filenames; see the production readiness audit before any migration operation.\n\nThe internal `private.api_rate_limits` table has RLS enabled. It has no client policies or client table grants; the server-side `service_role` retains the required privileges and bypass-RLS capability.

### Email and desktop notification scope

The selected notification channels are **Email + browser desktop notifications**. Telegram is not supported.

- Email requires `RESEND_API_KEY` and a verified `EMAIL_FROM` sender in Supabase Edge Function Secrets.
- Scheduled dispatch requires the same random value (at least 32 characters) in three places: Supabase Edge Function secret `ALERT_SCHEDULER_SECRET`, Supabase Vault secret `alert_scheduler_secret`, and GitHub Actions repository secret `ALERT_SCHEDULER_SECRET`.
- Supabase Cron runs every 30 seconds but intentionally does nothing until the Vault secret exists. GitHub Actions is a five-minute fallback and can be run manually.
- Browser desktop notifications are opt-in and work only while the app is open with its authenticated Realtime connection active. They do not work after the browser/app is closed; background delivery requires Web Push and a service worker.
- Never put scheduler/provider secrets in the repository, frontend variables, screenshots or chat.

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

Install the App only on a controlled test repository first. Complete the app installation flow from the application and verify repository sync before connecting production repositories.

## 4. Auth redirect settings

In Supabase Authentication URL configuration, verify:
- Site URL: `https://dev-ops-insight-ai.vercel.app`
- Redirect allow-list includes: `https://dev-ops-insight-ai.vercel.app/auth/callback`
- Add only the exact local development callback URLs actually used by the team.

Test signup, email confirmation, login, logout and password recovery with a controlled account.

## 5. Live acceptance checklist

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

## 6. Zero-cost and safety constraints

- Keep Supabase Free and Vercel Hobby/Free; do not create paid branches, upgrade plans or enable paid compute.
- Do not add hosted AI calls or payment-required fallback providers. Failure analysis currently uses deterministic local rules, not an LLM.
- Resend is an optional provider integration; check its current free quotas/terms before enabling it. If it requires a card, paid plan or billable usage, leave email delivery disabled.
- Never place server-only secrets in browser variables, GitHub source files, screenshots or chat.
- Gateway JWT verification is disabled for these functions by the checked-in Supabase config because the code performs its own authorization: user endpoints validate Supabase bearer tokens and team roles, the GitHub webhook verifies HMAC, and the scheduler validates its independent secret. Do not remove or weaken these in-function checks.
