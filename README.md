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
- Email destinations require a verification code before they can receive alerts; Telegram is not supported.
- Alert rules support branch filters, recovery notifications and `skip_flaky` (suppress a failed-run alert when a later retry succeeds; a 10-minute grace period allows an immediate rerun).
- Delivery records use deduplication keys and atomic claims. Resend email uses an idempotency key; ambiguous provider outcomes become `delivery_unknown` and are never blindly retried. Check provider logs before any manual resend.
- Supabase Cron runs every 30 seconds using `pg_cron` + `pg_net`; it reads `alert_scheduler_secret` from Vault and remains safely dormant until configured. The same random value must also be set as the Edge Function `ALERT_SCHEDULER_SECRET` and GitHub Actions repository secret. GitHub Actions is a five-minute fallback.
- Opt-in browser desktop notifications announce team workflow events through authenticated Realtime while the app is open. They are not Web Push and do not work after the browser is closed.

## Architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Browser | React 19, TypeScript, Vite 8 | Authentication UI, workspaces, integrations, workflow history, alert settings |
| Data/auth | Supabase Auth + PostgreSQL | User identity, team membership, RLS, event/analysis/alert persistence |
| Server | Supabase Edge Functions (Deno 2) | Invitations, GitHub App, webhook verification, failure diagnostics, alert delivery |
| GitHub | GitHub App + webhooks | Repository access, workflow events, logs |
| Email alerts | Optional Resend integration | Only when email alert delivery is explicitly configured |
| Desktop alerts | Browser Notification API + Supabase Realtime | Opt-in, app-open notifications; no background Web Push |
| CI diagnostics | Deterministic rules + optional Cloudflare Workers AI | Evidence-verified failure analysis with deterministic fallback |

The frontend talks to Supabase using only a publishable/anon key. The service-role key and all provider secrets remain in Edge Function/server configuration and are never Vite variables.

## Advanced intelligence

See [Advanced Intelligence Capabilities](docs/ADVANCED-INTELLIGENCE.md) for the troubleshooting memory trust model, deployment risk signals, security boundaries and release order.

## Important deployment status

**Deployment is healthy at the platform level; end-to-end product acceptance is still incomplete.**

Latest verified production evidence (2026-12-14):
- Production URL: `https://dev-ops-insight-ai.vercel.app` (landing page HTTP 200).
- Main commit: `db77432ff4aff49c385d49e700c64eda2553a584`; Frontend CI, Edge Functions CI, Database Security CI and Vercel status passed.
- Supabase project: ACTIVE_HEALTHY.
- `analyze-failed-run`: ACTIVE, version 12; includes root-cause evidence comparison.
- `dispatch-alerts`: ACTIVE, version 11; includes delivery-persistence safeguards.
- PRs #67, #68, #69, #71 and #72 are merged.
- Live database snapshot: 1 GitHub installation mapping, 1 repository mapping, 120 workflow runs and 0 persisted failure analyses.
- Webhook snapshot: 13,364 failed, 598 unmatched and 804 processed events. Do not replay historical events until a bounded recovery process and installation ownership are verified.
- Alert queue: 102 pending (83 recovered, 19 failure), all untouched; 3 sent. Do not dispatch the pending queue without recipient/source audit and explicit approval.
- Supabase Security Advisor reports private `api_rate_limits` RLS with no client policies (deny-by-default) and leaked-password protection disabled (Free-plan limitation). Performance Advisor lists 30 unused-index candidates; do not remove them without workload evidence.

**Not yet accepted:** authenticated GitHub OAuth/App callback, live webhook idempotency, controlled failing-run analysis, RBAC/two-workspace isolation, private Realtime authorization, alert scheduler/provider delivery, and the remaining advanced intelligence roadmap (Fix Validator, Troubleshooting Memory, Deployment Risk Predictor).

See [the 2026-12-14 production readiness audit](docs/PRODUCTION-READINESS-AUDIT-2026-12-14.md) and [readiness register](docs/PRODUCTION-READINESS-REGISTER.md). A green CI run, ACTIVE Edge Function or HTTP 200 landing page is not proof of end-to-end production readiness.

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

Database CI runs PostgreSQL 17.11 in an isolated GitHub Actions service container. It creates test-only Supabase Auth primitives and applies the reconstructed workspace baseline plus all nine incremental migrations. It tests RLS/privileges, sensitive-column access, foreign-key indexes, cross-team isolation, owner invariants, cascade behavior, atomic AI quota, shared rate-limit behavior, workflow-attempt ordering and delivery-state constraints. It does not connect to or modify the hosted Supabase project.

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
