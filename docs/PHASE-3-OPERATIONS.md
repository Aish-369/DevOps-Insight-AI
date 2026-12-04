# Phase 3 — Operations and deployment guide

Last reviewed: 2026-12-04  
Supabase project: `mtrmvvtobbbjusiteyvp`  
Production frontend: https://dev-ops-insight-ai.vercel.app

## Verified deployment state

- Supabase project is ACTIVE_HEALTHY on PostgreSQL 17.11.
- Eight migrations are applied, including `20261204122241_enable_rls_private_api_rate_limits`.
- All 11 Edge Functions report ACTIVE.
- `private.api_rate_limits` has RLS enabled. Browser roles have no table grants; `service_role` retains the required server-side CRUD access and bypass-RLS privilege.
- Vercel production is READY and main-branch frontend CI is green.
- The analyzer uses deterministic local rules; it does not call a hosted LLM.

## Operational rule

Do not reapply existing migrations. Do not deploy or provision paid branches, paid compute, paid model APIs or provider fallbacks. Keep server credentials out of Git, browser variables and chat.

## Remaining launch work

The code and function deployment are in place, but live integrations still need owner configuration and acceptance:
- Configure Supabase Edge Function secrets.
- Register/configure the GitHub App and install it on a non-production repository.
- Configure the scheduler URL repository variable and matching scheduler secret in GitHub Actions and Supabase.
- Verify Supabase Auth Site URL and redirect allow-list.
- Run controlled webhook, workflow-failure analysis, RBAC/workspace isolation and alert-delivery tests.

See [Production Configuration and Acceptance](./PRODUCTION-CONFIGURATION.md) for the exact configuration keys, endpoints and test procedure. See [Production Readiness Register](./PRODUCTION-READINESS-REGISTER.md) for the release decision and outstanding blockers.
