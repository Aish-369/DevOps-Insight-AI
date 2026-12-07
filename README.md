<div align="center">

# DevOps Insight AI

### Team workspaces, GitHub CI monitoring, failure analysis and delivery alerts

**A React + Supabase application that connects GitHub App installations to team workspaces and turns GitHub Actions events into searchable workflow history and reviewable failure insights.**

[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3.8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Edge%20Functions-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)

</div>

---

## What is implemented in this branch

### Authentication and workspaces
- Email/password sign-up, sign-in, sign-out, password recovery and reset flows, protected routes, and Supabase Auth callback handling.
- Team workspaces with owner/admin/member roles.
- Team invitations with single-use random tokens, hashed token storage, seven-day expiry, verified-email matching, revoke support, and server-side acceptance. Owners/admins can copy and share invitation links directly; email delivery is not required.
- Member role management and removal. The database prevents removal/demotion of the final workspace owner.
- Active workspace selection persists across Teams, GitHub App Integrations and Workflow Runs pages, scoped by authenticated user and validated against accessible workspaces.

### GitHub integration and monitoring
- GitHub App installation flow bound to an authenticated workspace admin through a short-lived one-time state token.
- Installation metadata and repository sync using short-lived GitHub installation tokens.
- Signed GitHub webhook endpoint. It verifies the raw request body with HMAC-SHA256, rejects duplicate delivery IDs, records only a payload digest (not the raw payload), and reconciles installation, repository, workflow-run, job, push and pull-request events.
- Team-scoped workflow history and links to the corresponding GitHub Actions run.
- Durable workflow-attempt history, out-of-order job reconciliation, stale-event protection and shared database-backed rate limiting.

### Zero-cost failure diagnostics
- Authenticated team members can request analysis of completed unsuccessful workflow runs.
- Logs are size-bounded and common credential patterns are redacted before analysis.
- The default analyzer uses deterministic log signatures for common dependency, module, TypeScript, lint, test, permissions, network, Docker and language build failures.
- Unknown signatures may use an optional Cloudflare Workers AI fallback only when all three server-side settings are configured; otherwise the deterministic low-confidence result is retained.
- AI receives redacted, bounded logs; its evidence is checked against the source logs, and unverifiable evidence causes a low-confidence fallback with no suggested fixes.
- Provider failures, invalid responses, missing credentials and timeouts do not break analysis. No AI provider is required for the core feature.
- Daily analysis usage is reserved by an atomic PostgreSQL function and capped per team.
- This implementation is deterministic diagnostics, not an LLM. It makes no hosted-model requests, requires no AI API key, and never applies code changes automatically.

### Alerts
- Email and Telegram destinations require a verification code before they can receive alerts.
- Alert rules support branch filters, recovery notifications and `skip_flaky` (suppress a failed-run alert when a later retry succeeds; a 10-minute grace period allows an immediate rerun).
- Delivery records use deduplication keys and atomic claims. Resend email uses an idempotency key; ambiguous provider outcomes become `delivery_unknown` and are never blindly retried. Check provider logs before any manual resend.
- A five-minute GitHub Actions scheduler is included. It only activates after the required repository secrets and Supabase Edge Function secret have been configured and the workflow is present on the default branch.

## Architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Browser | React 19, TypeScript, Vite 8 | Authentication UI, workspaces, integrations, workflow history, alert settings |
| Data/auth | Supabase Auth + PostgreSQL | User identity, team membership, RLS, event/analysis/alert persistence |
| Server | Supabase Edge Functions (Deno 2) | Invitations, GitHub App, webhook verification, failure diagnostics, alert delivery |
| GitHub | GitHub App + webhooks | Repository access, workflow events, logs |
| Email alerts | Optional Resend integration | Only when email alert delivery is explicitly configured |
| Telegram | Telegram Bot API | Verified chat delivery |
| CI diagnostics | Deterministic rules + optional Cloudflare Workers AI | Evidence-verified failure analysis with deterministic fallback |

The frontend talks to Supabase using only a publishable/anon key. The service-role key and all provider secrets remain in Edge Function/server configuration and are never Vite variables.

## Important deployment status

**The frontend is deployed to Vercel production. The Supabase backend has 11 deployed Edge Functions and the hosted database migrations are applied. Live end-to-end acceptance is still in progress.**

- Supabase project: `mtrmvvtobbbjusiteyvp`, previously verified ACTIVE_HEALTHY.
- Vercel production deployment: READY at `https://dev-ops-insight-ai.vercel.app`.
- All 11 Supabase Edge Functions were verified ACTIVE.
- The hosted database currently records 12 applied migrations, including the workspace-owner SELECT policy and Team Chat schema. Two live Team Chat migration versions differ from the timestamps in the checked-in migration filenames; do not run `supabase db push` until this history alignment is reviewed and corrected. Do not reapply already-recorded migrations.
- GitHub OAuth sign-in has been enabled and manually confirmed successful by the project owner.
- Workspace invitations use one-time, seven-day copy-and-share links; Resend is not required. The invited person must sign in with the invited verified email and accept the link before membership is created.
- GitHub App registration/installation, webhook ingestion, scheduled alert dispatch, and optional alert-provider delivery still require live acceptance. Do not assume those integrations are operational.
- The production readiness register tracks remaining tests and configuration gates.
- The original SQL source for the pre-existing workspace foundation migration was unavailable. The repository copy is a documented reconstruction from read-only catalog inspection. It was not reapplied to the existing project and must not overwrite an existing database.
- Supabase Free does not include leaked-password protection (HaveIBeenPwned check); this remains a known plan limitation.

## Getting started — frontend

Prerequisites: Node.js 22.16.0 and npm.

    git clone https://github.com/Aish-369/DevOps-Insight-AI.git
    cd DevOps-Insight-AI/frontend
    npm ci

Copy frontend/.env.example to frontend/.env.local and set:

    VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
    VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY

Use a Supabase publishable key or legacy anon key. Never put service_role, a secret key, GitHub private keys, provider tokens or webhook secrets in a VITE_ variable.

Start the app:

    npm run dev

Build it:

    npm run build

## Tests

Frontend:

    cd frontend
    npm ci
    npm test
    npm run lint
    npm run typecheck
    npm run build
    npx playwright install chromium
    npm run test:e2e

Edge Functions:

    cd supabase/functions
    deno install --frozen
    deno task check
    deno task lint
    deno task fmt:check
    deno task test

Database CI runs PostgreSQL 17.11 in an isolated GitHub Actions service container. It creates test-only Supabase Auth primitives and applies the reconstructed workspace baseline plus all eleven incremental migrations. It tests RLS/privileges, sensitive-column access, foreign-key indexes, cross-team isolation, owner invariants, cascade behavior, atomic AI quota, shared rate-limit behavior, workflow-attempt ordering and delivery-state constraints. It does not connect to or modify the hosted Supabase project.

## Supabase and provider setup

Follow docs/PHASE-3-OPERATIONS.md for project verification, Auth redirect configuration, Edge Function secrets, GitHub App permissions/webhooks, alert providers and scheduler setup. The currently verified frontend origin is `https://dev-ops-insight-ai.vercel.app`.

Required Edge Function environment variables are listed in supabase/functions/.env.example. That file contains placeholders only. The default CI diagnostics need no AI provider secret. Optional AI fallback uses `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_AI_MODEL` as server-side Edge Function secrets only. Leave them unset for deterministic-only operation. Check Cloudflare's current pricing, limits and data terms before enabling. Keep all provider credentials out of Git.

## Repository workflow

Work is organized into ordered review branches:
1. Phase 1 — foundation and code quality.
2. Phase 2 — authentication lifecycle.
3. Phase 3 — database security, GitHub monitoring, failure diagnostics and alerts.
4. Phase 4 — persistent active-workspace context across monitoring pages.

PRs #8, #11, #12 and #13 are merged. PRs #9 and #10 were already merged into their stacked parent branches. PR #13 integrated Phase 3 reliability and Phase 4 into `main`.

The integrated main commit `f34a74294632d3303303ece4f7b8e98fbb1af0be` passed Frontend CI, Edge Functions CI and Database Security CI. The subsequent readiness-register documentation commit `9486d2249c78adbdba767a70bbdb01cb1e99f57b` also passed Frontend CI. The production-readiness register tracks the latest verification and outstanding deployment gates.

**Release status: not production ready.** Passing CI is not evidence of live provider configuration, deployed Edge Functions or end-to-end acceptance.
