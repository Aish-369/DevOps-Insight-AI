# Operations Runbook — Current Status Addendum

**Verified:** 2027-01-02  
**Repository:** `Aish-369/DevOps-Insight-AI`  
**Production:** https://dev-ops-insight-ai.vercel.app

> **Read this addendum before using the historical incident snapshots below.** The original sections in this runbook were written on 2026-12-06. Their installation IDs, event counts, deployed function versions, PR references, commit SHAs, and statements that fixes were not deployed are historical observations, not current operating instructions. Do not execute recovery steps based on those old counts or deployment claims. Use the [Production Readiness Register](./PRODUCTION-READINESS-REGISTER.md) as the current source of truth for dated production evidence and acceptance gates.

## 1. Current repository and hosted evidence

- The repository `main` HEAD at this review is `2ffd69d49036e0f541c0a0965cd9c77b5f7d79ba`.
- Frontend CI, Edge Functions CI, and Database Security CI all passed on that exact push commit:
  - [Frontend CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279581804)
  - [Edge Functions CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279581801)
  - [Database Security CI](https://github.com/Aish-369/DevOps-Insight-AI/actions/runs/53279581822)
- Vercel production runtime error aggregation returned no errors in the inspected 24-hour window. A separate 30-minute production error/fatal log query returned no matching records. These observations are time-bounded and do not replace route, authentication, or end-to-end acceptance.
- The latest Production Readiness Register reports Supabase ACTIVE_HEALTHY, 33/33 hosted migrations, and 15/15 active Edge Functions. It also records the remaining production acceptance gates; do not interpret green CI or a READY deployment as full release acceptance.

## 2. Current known blockers — do not simulate success

The following items remain operator-owned or require controlled live acceptance. Their status must be rechecked before any release decision:

1. **Scheduler:** Supabase Vault entry `alert_scheduler_secret` is absent in the latest register snapshot. The Cron wrapper safely no-ops. The GitHub Actions fallback authenticated but processed zero workspaces and sent zero alerts; this is not delivery proof.
2. **Web Push:** source, subscription lifecycle, Service Worker, migration and protocol tests are implemented. Production background delivery remains blocked until `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` are configured as Supabase Edge Function secrets and a controlled browser delivery test passes.
3. **Authentication and workspace authorization:** fresh production signup/login/recovery, GitHub App callback, Owner/Admin/Member role matrix, cross-workspace denial, and production private Realtime WebSocket acceptance remain unverified.
4. **Product workflow acceptance:** controlled authenticated tests are still required for failure analysis, Fix Validator, Troubleshooting Memory idempotency, Fix Verification, and Deployment Risk using real completed workflow runs.
5. **Recovery:** encrypted backup export and restore into a disposable target have not been completed. A database dump alone does not back up Auth configuration/users, Storage objects, deployed functions, secrets, or provider configuration.
6. **Free-plan limitations:** leaked-password protection is unavailable on the current Free plan. Do not upgrade or enable paid services to clear the warning. Document the residual risk and apply the controls available on the existing plan.

## 3. Safety rules

- Never paste secrets, database passwords, API keys, private keys, or connection strings into ChatGPT, Git, issue comments, or logs.
- Never trigger customer-facing alert delivery to manufacture test evidence. Verify the exact recipient count and alert summary and obtain explicit approval first.
- Never bulk replay historical failed/unmatched GitHub webhook deliveries. Inspect one exact delivery, verify replay eligibility and idempotency, and obtain separate approval before replay.
- Never create disposable users or alter real customer memberships in production to manufacture RBAC evidence. Use an approved isolated workspace and test identities.
- Never run production migrations, remote reset, migration repair, restore, change Auth/Realtime settings, modify secrets, or deploy Edge Functions without a reviewed change, explicit authorization where required, and a rollback plan.
- Do not add broad RLS policies to internal deny-by-default tables or drop unused-index candidates without workload/query-plan evidence.
- Keep the project on its existing free tiers. Do not introduce paid providers, paid fallbacks, or Telegram.

## 4. Backup and restore procedure

The manual Free-plan export and disposable restore procedure in Section 2 and Section 3 of the original runbook remains a **procedure only**, not proof that a backup or restore has been completed. Before using it, verify the installed CLI version, the target project reference, secure destination capacity, and the current Supabase CLI syntax. Keep exports encrypted and outside Git. Restore only into a disposable target and record checksums, row-count comparisons, restore duration, and Auth/Storage/configuration recovery gaps.

## 5. Evidence discipline

For every release gate, record one of:

- **PASS** — direct current evidence from the intended environment.
- **FAIL** — a reproducible failure with redacted evidence.
- **NOT VERIFIED** — no valid test has been run, or the test was run only in a mock/disposable environment.

Do not convert NOT VERIFIED into PASS because source code exists, CI is green, a function is ACTIVE, or a scheduler endpoint returns HTTP 200. Update the [Production Readiness Register](./PRODUCTION-READINESS-REGISTER.md) after each controlled acceptance run.
