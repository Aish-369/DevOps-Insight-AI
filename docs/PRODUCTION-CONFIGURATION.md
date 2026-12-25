# Production Configuration and Acceptance

**Last verified:** 2026-12-25  
**Application:** https://dev-ops-insight-ai.vercel.app  
**Supabase project:** `mtrmvvtobbbjusiteyvp`  
**Current main commit:** `998c9d72e6cef69d896c2262310b21adfed3c24c`

This document describes the current deployed configuration and the remaining operator-owned acceptance steps. A successful CI run or READY deployment does not prove live authentication, WebSocket authorization or provider delivery.

## 1. Current deployed state

- Supabase project status: `ACTIVE_HEALTHY`, PostgreSQL 17.11.
- Repository migration history and hosted applied history: **32/32**. Never reapply historical Phase 3 migrations.
- Deployed Supabase Edge Functions: **14/14 ACTIVE**.
- Vercel production deployment for the current main commit: **READY**.
- Main push CI: Frontend CI, Database Security CI and Edge Functions CI passed **3/3**.
- The isolated Supabase Local Stack/Auth suite and actual private-channel WebSocket integration passed in PR #118. This verifies the disposable local Realtime service; live production WebSocket acceptance remains separate.
- One GitHub installation and one workspace repository mapping exist. Fresh signed webhook ingestion continues to process events.
- Hosted memberships currently comprise two Owners and no Admin or Member accounts. Live role acceptance therefore remains incomplete.

## 2. Supabase Edge Function secrets

Manage secrets only in Supabase Dashboard → Edge Functions → Secrets. Never paste values into chat, commit them, or place them in Vite variables.

| Name | Purpose | Current handling |
|---|---|---|
| `GITHUB_APP_ID` | GitHub App numeric ID | Server-side only |
| `GITHUB_APP_SLUG` | GitHub App installation URL | Server-side only |
| `GITHUB_APP_PRIVATE_KEY` | GitHub App API access | Private PEM; never expose |
| `GITHUB_WEBHOOK_SECRET` | Raw-body webhook HMAC verification | Must match GitHub App setting |
| `ALERT_SCHEDULER_SECRET` | Scheduled dispatch authentication | Existing value is not to be pasted into chat |
| `ALERT_VERIFICATION_PEPPER` | Email destination verification | Independent random server secret |
| `RESEND_API_KEY` | Optional email delivery | Only enable within verified free quota and no paid fallback |
| `EMAIL_FROM` | Verified email sender | Required when email delivery is enabled |
| `APP_BASE_URL` | Optional trusted custom/preview origin | Canonical production origin is already allow-listed |

Supabase automatically injects the project URL and API key dictionaries. Keep secret/service-role keys out of all `VITE_*` variables.

## 3. Authentication and redirects

Intended production configuration:

- Site URL: `https://dev-ops-insight-ai.vercel.app`
- Auth redirect allow-list: `https://dev-ops-insight-ai.vercel.app/auth/callback`
- Add only exact local development callback URLs actually used by the project.

**Acceptance status:** the repository has mocked Playwright coverage for signup, login errors, password recovery redirects, callback handling, persisted session and protected navigation. The live Supabase Auth Site URL/redirect settings and a fresh real production signup/login/recovery session have not been independently verified in this review.

The current Free plan reports leaked-password protection disabled. Supabase documents this protection as a Pro-and-above feature. Do not upgrade or enable paid billing solely to clear the warning.

## 4. GitHub App and webhook configuration

Expected webhook endpoint:

`https://mtrmvvtobbbjusiteyvp.supabase.co/functions/v1/github-webhook`

Subscribe to:
- `installation`
- `installation_repositories`
- `workflow_run`
- `workflow_job`
- `push`
- `pull_request`

Keep repository permissions at Metadata Read-only and Actions Read-only unless a separately reviewed feature requires more. The app callback route is `/integrations/github/callback`; preserve the callback state and original return URL through any sign-in step.

Current hosted evidence: one installation mapping and one repository mapping exist; fresh signed deliveries are being processed. This does not replace a fresh authenticated production installation/callback acceptance test.

### Webhook backlog safety

Latest read-only status snapshot:

| Status | Rows | Latest received |
|---|---:|---|
| processed | 7,475 | 2026-12-25 13:38 UTC |
| failed | 13,365 | 2026-12-21 14:15 UTC |
| unmatched | 600 | 2026-12-20 23:39 UTC |

Leave the historical failed/unmatched backlog untouched. Do not bulk replay, reset attempts, mark events processed or delete history. Only consider a single delivery when the controlled replay endpoint confirms eligibility and an owner/admin separately approves it.

## 5. Notifications and alert scheduler

Selected channels are **Email + opt-in browser desktop notifications**. Telegram is not supported.

- Desktop notifications use authenticated Team Realtime and work only while the application is open. They are not Web Push and do not arrive after the browser is closed.
- One verified email channel exists. The database contains three historical `sent` and 670 `skipped` alert rows; there are currently zero pending rows. Do not interpret historical sent rows as a fresh delivery test.
- Email delivery requires `RESEND_API_KEY`, a verified `EMAIL_FROM` sender and a valid alert destination.
- Supabase Cron is active every 30 seconds. The Vault secret named `alert_scheduler_secret` is currently missing, so Cron safely no-ops.
- The user intends to copy the existing GitHub Actions secret value into Supabase Vault later. Do not ask for that value in chat or change it.
- GitHub Actions provides a five-minute fallback. One prior authenticated request returned `ok: true` with zero workspaces processed; that is not proof of reliable cadence or actual delivery.

After the owner adds the existing value to Supabase Vault under the exact name `alert_scheduler_secret`, verify a scheduled invocation authenticates and processes only genuinely due alerts. Test actual delivery only through an explicitly approved controlled channel. Do not manually dispatch or reset historical alerts.

## 6. Deterministic diagnostics and advanced intelligence

Failure analysis currently uses deterministic local rules and redacted workflow-log evidence. It is not LLM reasoning and requires no paid model key. Unknown/low-confidence results must remain unknown; never invent a root cause.

Advanced features deployed in active Edge Functions:
- Evidence-gated Fix Validator.
- Troubleshooting Memory with run-level idempotency.
- Fix Verification comparing later workflow runs without claiming causation.
- Deployment Risk based on historical workflow evidence and changed-file groups.

Unit and isolated tests cover the rule boundaries. Live authenticated UI/persistence acceptance with controlled workflow runs remains outstanding. Do not add paid model providers, credits, payment methods, autopay or a paid fallback.

## 7. Realtime and workspace security

Hosted RLS is enabled on all 30 public tables. The two current RLS-enabled/no-policy findings are internal deny-by-default tables; browser roles have no table grants for those records. Do not add public policies just to silence the advisor.

Private Realtime SQL policies exist for Team Chat, Incident Chat and Team Mission. SQL-level authorization tests cover workspace membership and outsider denial. A live production authenticated WebSocket join/send and non-member denial test remains outstanding; the current PR adds actual WebSocket coverage to the disposable CI stack.

The hosted project currently has two workspaces with one Owner membership each. Create/test separate Admin and Member accounts only in an approved controlled environment; do not mutate production membership rows as test fixtures.

## 8. Backup and restore

The project is intentionally kept on the Free plan. The current operations runbook describes a manual encrypted database export and a restore drill against a disposable target. Neither a production export nor a restore drill has been completed in this review.

A schema-only dump is not a complete project backup. Auth users/configuration, Storage objects, Edge Function source/deployments, secrets and provider configuration require separate recovery planning. Do not restore into production during a drill.

## 9. Final acceptance checklist

- [ ] Fresh real production signup/login, password recovery and GitHub App callback.
- [ ] Verify Auth Site URL and exact redirect allow-list.
- [ ] Live Owner/Admin/Member and two-workspace isolation with controlled accounts.
- [ ] Live production private Realtime WebSocket join, publish and outsider denial.
- [ ] Controlled failing workflow: analysis evidence, redaction and unknown-failure behavior.
- [ ] Fix Validator, memory retry idempotency, Fix Verification and Deployment Risk UI/persistence.
- [ ] After the owner adds `alert_scheduler_secret` to Supabase Vault, verify Cron authentication and safe due-alert processing.
- [ ] Complete an encrypted backup export and disposable restore drill.
- [ ] Re-run the read-only production audit and update the readiness register.

## 10. Zero-cost and change-control policy

- Keep Supabase and Vercel on their existing Free/Hobby plans.
- Do not create paid branches, upgrade plans, enable paid compute or add paid services.
- Do not change production SQL/schema, Auth settings, Realtime settings, Edge Function secrets, GitHub App permissions or scheduler configuration without explicit approval.
- Do not expose credentials in source, frontend variables, screenshots, logs or chat.
- Do not bulk replay historical webhooks or dispatch historical alerts.
