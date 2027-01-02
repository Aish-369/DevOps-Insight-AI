# DevOps Insight AI

<div align="center">

**Turn CI/CD noise into evidence-led engineering decisions.**

A workspace-first DevOps intelligence platform that brings GitHub Actions activity, failure diagnostics, team collaboration, and delivery signals into one calm, reviewable workflow.

[![Frontend CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/frontend-ci.yml/badge.svg?branch=main)](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/frontend-ci.yml)
[![Edge Functions CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/edge-functions-ci.yml/badge.svg?branch=main)](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/edge-functions-ci.yml)
[![Database Security CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/database-security-ci.yml/badge.svg?branch=main)](https://github.com/Aish-369/DevOps-Insight-AI/actions/workflows/database-security-ci.yml)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Supabase](https://img.shields.io/badge/Backend-Supabase-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)

[Explore the live app](https://dev-ops-insight-ai.vercel.app) · [Report a bug](https://github.com/Aish-369/DevOps-Insight-AI/issues) · [Read the operations guide](docs/PHASE-3-OPERATIONS.md)

</div>

---

## The idea

A failed pipeline is not just a red check. It is lost engineering time, fragmented evidence, interrupted delivery, and a team trying to work out what changed.

**DevOps Insight AI is built to shorten that distance.**

It connects a GitHub App to team workspaces, collects workflow activity, preserves useful execution history, and helps engineers investigate failures with traceable evidence. Collaboration and operational signals live alongside the workflow context instead of being scattered across tabs and chat threads.

The product principle is simple:

> **Show the evidence. Explain the uncertainty. Keep the engineer in control.**

This is an engineering decision-support tool—not an autonomous deployment system. It does not silently change source code, apply fixes, merge pull requests, or claim that a suggested remediation has been proven.

## At a glance

| Capability | What it is designed to do |
|---|---|
| Team workspaces | Organize repositories, members, roles, and activity within a workspace boundary. |
| GitHub App integration | Connect installations, synchronize repository metadata, and receive signed webhook events. |
| Workflow intelligence | Browse workflow runs, jobs, attempts, branches, and source run links. |
| Failure diagnostics | Analyze completed unsuccessful runs using bounded, redacted logs and deterministic signatures. |
| Evidence-led investigation | Compare a failure with relevant workflow history and retain the source evidence behind a diagnosis. |
| Team collaboration | Discuss workflow incidents and share team activity in workspace-scoped experiences. |
| Delivery alerts | Configure verified email destinations, alert rules, deduplication, and guarded dispatch. |
| Operational insight | Surface deployment-risk signals, troubleshooting history, and fix-verification evidence where the required data and services are available. |

Feature availability depends on the deployed version, workspace data, provider configuration, and acceptance status. See [production readiness](docs/PRODUCTION-READINESS-REGISTER.md) before treating any capability as operationally accepted.

## Product principles

- **Evidence before confidence.** A diagnosis should be traceable to actual workflow output. Unknown failures stay unknown.
- **Human approval stays in the loop.** Suggestions are guidance, not permission to change a repository or release.
- **Workspace boundaries matter.** Team membership and database policies scope access; a UI filter is never treated as authorization.
- **Fail closed.** Missing credentials, invalid signatures, unavailable guards, and ambiguous delivery outcomes must not silently become success.
- **Useful without a model API.** Core failure diagnostics run with deterministic rules. An external model is not required.
- **Cost is a product constraint.** The default path is designed to work without paid AI inference. Optional third-party services must remain disabled unless their cost, quota, and data terms are explicitly acceptable.
- **Operational truth over green badges.** Passing CI or deploying a function is not the same as completing live end-to-end acceptance.

## How it works

```mermaid
flowchart LR
    GH[GitHub App & Actions] --> WH[Signed webhook]
    WH --> EF[Supabase Edge Functions]
    EF --> DB[(PostgreSQL)]
    DB --> UI[React workspace]
    UI --> AN[Failure diagnostics]
    AN --> EV[Evidence & history]
    DB --> AL[Alert queue]
    AL --> EM[Optional email provider]
    DB --> RT[Private Realtime]
    RT --> UI
```

1. A workspace administrator connects a GitHub App installation.
2. GitHub sends signed installation, repository, workflow, job, push, and pull-request events.
3. Server-side functions validate and normalize events before persisting workspace-scoped records.
4. Team members explore workflow history and request analysis for eligible completed failures.
5. The diagnostics path bounds and redacts logs, evaluates known signatures, and returns evidence with an explicit confidence level.
6. Alert rules and a guarded queue coordinate notifications when the relevant provider and scheduler configuration is present.

The frontend uses a Supabase publishable key. Server-only credentials stay in Supabase Edge Function configuration and are never exposed through `VITE_` variables.

## Failure diagnostics: useful, honest, inspectable

The default analyzer uses deterministic log signatures for recognizable categories such as dependency installation, missing modules, TypeScript, linting, tests, permissions, network access, Docker, and language build failures.

The analysis path is intentionally constrained:

- It processes bounded workflow log content.
- Common credential patterns are redacted before analysis.
- A suggested cause must be supported by source-log evidence.
- Unknown or unverifiable output falls back to a low-confidence result instead of inventing a root cause.
- Suggested fixes are not automatically executed.
- A per-workspace daily usage guard helps protect the analysis endpoint from abuse.

**Important distinction:** deterministic diagnostics are not an LLM. They do not provide open-ended reasoning over arbitrary logs. Optional model adapters exist in the codebase, but they are not required for the core path and must not be enabled if doing so would introduce paid usage or an unacceptable data-sharing dependency.

See [Advanced Intelligence Capabilities](docs/ADVANCED-INTELLIGENCE.md) for the trust model around troubleshooting memory, deployment-risk signals, and fix verification.

## Architecture

| Area | Technology | Responsibility |
|---|---|---|
| Web application | React 19, TypeScript 6, Vite 8 | Authenticated workspace UI, workflow views, collaboration, and settings |
| Routing and UI | React Router, Tailwind CSS, Lucide | Navigation, interface styling, and icons |
| Authentication | Supabase Auth | User sessions, password lifecycle, and identity |
| Data layer | PostgreSQL, Row Level Security | Workspace data, membership boundaries, event history, analysis, and alerts |
| Server layer | Supabase Edge Functions, Deno | GitHub integration, webhook validation, diagnostics, collaboration, and dispatch |
| Source control events | GitHub App and webhooks | Repository access and CI/CD event ingestion |
| Realtime | Supabase Realtime private channels | Workspace-scoped team and incident activity |
| Email delivery | Optional Resend integration | Verified email alert delivery when explicitly configured |
| Quality gates | GitHub Actions | Frontend, Edge Function, and database-security checks |

### Repository map

```text
.
├── .github/
│   └── workflows/              # CI and scheduled alert-dispatch workflows
├── docs/                       # Architecture, operations, security, and readiness docs
├── frontend/
│   ├── e2e/                    # Browser-level regression tests
│   ├── scripts/                # Focused frontend regression checks
│   └── src/
│       ├── components/         # Shared UI and collaboration components
│       ├── pages/              # Product routes and workspace screens
│       └── lib/                # Supabase client and domain utilities
├── scripts/                    # Repository-level validation scripts
└── supabase/
    ├── functions/
    │   ├── _shared/             # Shared auth, security, GitHub, and alert logic
    │   └── tests/               # Deno unit and regression tests
    └── migrations/              # Ordered PostgreSQL migrations
```

## Get started locally

### Prerequisites

- Node.js **22.16.0 or newer** (the repository's `.nvmrc` is the version source of truth).
- npm.
- A Supabase project for authenticated application use.
- GitHub App credentials only if you are testing the GitHub integration end to end.
- Deno for Edge Function checks.

### 1. Clone and install

```bash
git clone https://github.com/Aish-369/DevOps-Insight-AI.git
cd DevOps-Insight-AI/frontend
npm ci
```

### 2. Configure the frontend

Copy `frontend/.env.example` to `frontend/.env.local` and provide the public Supabase connection values:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_LEGACY_ANON_KEY
VITE_ENABLE_ADVANCED_INTELLIGENCE=false
```

Use a Supabase publishable key or legacy anon key. The advanced-intelligence flag is opt-in and should only be enabled after its migrations, functions, and acceptance checks are complete.

**Never put any of the following in a frontend environment variable:**

- Supabase secret or service-role keys
- GitHub App private keys or webhook secrets
- Email-provider API keys
- Scheduler or verification secrets
- Any credential that grants server-side access

### 3. Run the web app

```bash
npm run dev
```

Vite prints the local URL in the terminal. Open it in a browser.

### 4. Build for production

```bash
npm run build
npm run preview
```

### 5. Configure backend services only when needed

The placeholder template is [supabase/functions/.env.example](supabase/functions/.env.example). It documents server-side variables for local development and deployment; it is not a file to commit with real values.

For the full deployment sequence, Auth redirects, GitHub App setup, Edge Function secrets, scheduler behavior, and acceptance steps, follow:

- [Production configuration](docs/PRODUCTION-CONFIGURATION.md)
- [Phase 3 operations guide](docs/PHASE-3-OPERATIONS.md)
- [Authentication guide](docs/AUTHENTICATION.md)
- [Operations and recovery](docs/OPERATIONS_AND_RECOVERY.md)

Do not apply migrations to a hosted database by copying commands from an old audit. Check the current migration history and the production configuration guide first.

## Quality checks

Run the frontend checks from `frontend/`:

```bash
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

Run Edge Function checks from `supabase/functions/`:

```bash
deno install --frozen
deno task check
deno task lint
deno task fmt:check
deno task test
```

The repository's GitHub Actions workflows also run database-security checks against an isolated PostgreSQL test environment. Those checks are designed to validate database behavior without using the hosted production database.

### CI workflows

| Workflow | Scope |
|---|---|
| [Frontend CI](.github/workflows/frontend-ci.yml) | Dependency audit, security floor, unit/regression tests, lint, typecheck, build, and browser tests |
| [Edge Functions CI](.github/workflows/edge-functions-ci.yml) | Deno checks, formatting, lint, and function tests |
| [Database Security CI](.github/workflows/database-security-ci.yml) | PostgreSQL security, RLS, grants, and data-integrity regression checks |
| [Scheduled alert dispatch](.github/workflows/scheduled-alert-dispatch.yml) | Five-minute fallback dispatch when its required repository configuration is present |

## Security model

Security is enforced on the server and in the database—not only in the interface.

- **Authentication:** protected product routes rely on Supabase Auth session state.
- **Authorization:** workspace operations validate membership and role on the server.
- **Tenant isolation:** PostgreSQL Row Level Security and scoped queries protect workspace-owned records.
- **GitHub webhook integrity:** signatures are checked against the raw request body; delivery IDs support duplicate detection.
- **Secret handling:** provider credentials remain server-side; bounded log processing and redaction reduce accidental exposure.
- **Rate limiting:** shared database-backed limits are applied to authenticated function requests; limiter failures are fail-closed.
- **Alert safety:** verified destinations, deduplication, atomic claims, idempotency, and explicit unknown-delivery states reduce unsafe duplicate sends.
- **Realtime privacy:** private channels are scoped to workspace membership.
- **Human control:** analysis does not run repository commands, push commits, or deploy fixes.

Security behavior and operational caveats are documented in [Database Hardening Reconciliation](docs/DATABASE-HARDENING-RECONCILIATION.md), [Production Readiness Audit](docs/PRODUCTION-READINESS-AUDIT-2026-12-14.md), and [the readiness register](docs/PRODUCTION-READINESS-REGISTER.md).

## Notifications and operating cost

The supported notification scope is **verified email alerts and opt-in browser desktop notifications**. Telegram is not a supported channel.

- Browser desktop notifications use the authenticated Realtime connection while the application is open.
- They are **not** background Web Push; they do not arrive after the browser or app session is closed.
- Email delivery requires a configured provider, verified sender, and scheduler credentials.
- Supabase Cron is configured for a 30-second schedule and reads its scheduler credential from Vault. It remains safely dormant until the matching secret is configured in Vault and the Edge Function environment.
- GitHub Actions provides a five-minute scheduled fallback when its URL variable and scheduler secret are configured.
- The alert dispatcher intentionally does not blindly retry ambiguous provider outcomes.

### Zero-paid-dependency policy

The core application and deterministic diagnostics do not require a paid AI API. Do not enable a provider, plan, add-on, or fallback that can incur charges without explicit budget approval. Optional AI integrations and email delivery are separate provider dependencies; review their current terms and limits before enabling them. If a required capability is unavailable within the approved free allowance, leave it disabled and report the limitation—never silently switch to a paid service.

## Current release truth

A successful build, a green CI workflow, an active Edge Function, or a healthy hosting deployment is useful evidence—but none of those alone proves that a complete user journey works in production.

The project maintains a separate readiness register so that these states are not confused:

1. **Repository quality:** code checks and automated tests pass.
2. **Platform deployment:** frontend and backend resources are deployed and healthy.
3. **Live acceptance:** authenticated browser flows, GitHub installation/webhooks, workspace isolation, Realtime authorization, diagnostics, and alert delivery are verified with controlled test data.

The latest known readiness evidence and outstanding acceptance gates are maintained in [docs/PRODUCTION-READINESS-REGISTER.md](docs/PRODUCTION-READINESS-REGISTER.md). Treat that document—not a badge or an old README status line—as the operational source of truth.

## Documentation

| Guide | Why it exists |
|---|---|
| [Authentication](docs/AUTHENTICATION.md) | Session lifecycle, redirects, and authentication behavior |\n| [Privacy and data handling](docs/PRIVACY-AND-DATA-HANDLING.md) | Engineering data inventory, privacy controls, and publication gates (draft) |\n| [Security threat model](docs/THREAT-MODEL.md) | Assets, trust boundaries, attack paths, controls, and residual risks |
| [Production configuration](docs/PRODUCTION-CONFIGURATION.md) | Hosted setup and configuration sequence |
| [Phase 3 database](docs/PHASE-3-DATABASE.md) | Database structure and security context |
| [Phase 3 operations](docs/PHASE-3-OPERATIONS.md) | GitHub App, secrets, scheduler, providers, and deployment operations |
| [Operations and recovery](docs/OPERATIONS_AND_RECOVERY.md) | Safe operational procedures and recovery boundaries |
| [Advanced intelligence](docs/ADVANCED-INTELLIGENCE.md) | Evidence trust, memory, deployment risk, and fix verification |
| [Database hardening reconciliation](docs/DATABASE-HARDENING-RECONCILIATION.md) | Security hardening decisions and database alignment |
| [Production readiness audit](docs/PRODUCTION-READINESS-AUDIT-2026-12-14.md) | Dated audit evidence and known limitations |
| [Production readiness register](docs/PRODUCTION-READINESS-REGISTER.md) | Current release gates and acceptance status |

## Contributing

Contributions should be small, reviewable, and backed by evidence.

1. Open an issue describing the problem, expected behavior, and reproduction steps.
2. Create a focused branch from `main`.
3. Preserve existing workspace boundaries, API contracts, and migration history.
4. Add or update tests for the behavior being changed.
5. Run the relevant local checks before opening a pull request.
6. Explain security, data, migration, and operational impact in the PR description.
7. Do not include secrets, real customer data, or unreviewed production changes.

For security-sensitive issues, avoid publishing exploitable details in a public issue. Use the repository owner's preferred private reporting channel.

## Project status and roadmap

The long-term direction is to make CI/CD failure investigation more contextual and less repetitive while keeping engineers accountable for release decisions.

Areas of continued validation include:

- Stronger authenticated end-to-end acceptance across workspace roles and multiple tenants.
- Reliable GitHub App callback and fresh webhook delivery verification.
- Evidence quality and regression coverage for failure diagnostics.
- Safe validation of proposed remediations without automatically applying them.
- Trustworthy troubleshooting memory and deployment-risk signals.
- Fully accepted notification delivery and background delivery behavior, without introducing paid dependencies.

These are engineering goals, not claims that every item is already production-complete. The readiness register records what has actually been verified.

---

<div align="center">

**DevOps Insight AI**  
*Less noise. Better evidence. More deliberate releases.*

Built for teams that want to understand a failure before they rush to fix it.

</div>
