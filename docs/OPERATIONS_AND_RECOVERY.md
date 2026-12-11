# Operations and Recovery Runbook

**Snapshot date:** 2026-12-06  
**Scope:** Vercel frontend, Supabase Postgres/Auth/Edge Functions, GitHub App webhooks  
**Important:** This document is a runbook, not evidence that a backup or restore drill has been completed. No production backup, restore, migration, secret change, Auth setting change, or deployment was performed during this audit.

## 1. Current platform constraints

The project is intentionally operated on the Supabase Free plan. The Free plan does not include automatic database backups, Point-in-Time Recovery (PITR), leaked-password protection, session timeouts, metrics endpoint, log drains, or an uptime SLA. Free projects can also pause after seven days of inactivity. Supabase recommends regular manual exports using the CLI and keeping off-site backups.

References:

- [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI: db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)
- [Supabase plan comparison](https://supabase.com/pricing)

The Supabase CLI `db dump` behavior is important:

- The default dump exports schema, not table data.
- `--data-only` exports data records.
- `--role-only` exports cluster roles.
- Managed schemas including `auth`, `storage`, and extension schemas are excluded by default.
- Storage API objects are not database rows and are not included in a database dump.

Therefore, the three database exports below are **not a complete Supabase project backup**. Auth users, Auth configuration, Storage objects, Edge Function deployments, secrets, and provider configuration require separate recovery procedures. This project had no Storage buckets in the production audit, but Auth users and settings still require separate consideration.

## 2. Manual Free-plan backup procedure

Run this from an authorized workstation. Do not paste database passwords, Supabase access tokens, or connection strings into chat or commit them to Git.

### 2.1 Prerequisites

- Install and pin a reviewed Supabase CLI version.
- Run Docker Desktop; the Supabase CLI executes `db dump` through a container.
- Install PostgreSQL client tools (`psql`) for the restore drill.
- Authenticate with `supabase login`.
- Obtain the project reference and database password from the Supabase Dashboard.
- Confirm the target project reference before linking.
- Ensure the backup destination is private and has sufficient free disk space.

### 2.2 PowerShell export

Run from the repository root:

```powershell
$ErrorActionPreference = "Stop"

if (-not $env:SUPABASE_PROJECT_REF) {
  throw "Set SUPABASE_PROJECT_REF in this PowerShell session first."
}

$backupDir = Join-Path $PWD "backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

# Link is a local CLI configuration step. It does not apply migrations.
supabase link --project-ref $env:SUPABASE_PROJECT_REF

# Schema, application data, and custom roles are separate exports.
supabase db dump --linked --file (Join-Path $backupDir "schema.sql")
supabase db dump --linked --data-only --file (Join-Path $backupDir "data.sql")
supabase db dump --linked --role-only --file (Join-Path $backupDir "roles.sql")

$backupFiles = Get-ChildItem $backupDir -File
Get-FileHash -Algorithm SHA256 $backupFiles.FullName |
  Format-Table -AutoSize
```

The CLI may prompt for the database password during linking. Enter it locally; do not put it in the script or command history.

### 2.3 Protect and retain the exports

- Encrypt the backup directory before moving it off the workstation (for example, with an approved AES-256 encrypted archive).
- Keep at least one encrypted copy outside the workstation.
- Keep the SHA-256 checksums with the encrypted archive.
- Use a documented retention policy and delete expired copies securely.
- Never commit backup files, SQL exports, database dumps, credentials, or decrypted archives to Git.
- A backup is not considered valid until its checksum passes and a restore drill succeeds.

Suggested minimum cadence for this Free-plan project: weekly, and immediately before any approved production migration or high-risk configuration change. A shorter interval may be required if the business accepts less data loss.

## 3. Restore drill — disposable target only

Do not test restoration against production.

1. Create a disposable local Supabase stack or a separate test project.
2. Verify the archive checksum and decrypt it into a protected temporary directory.
3. Review the schema and role exports before execution. Do not blindly restore cluster roles or default privileges into a managed project.
4. Restore the schema and data to the disposable target using its database connection string:

```powershell
$env:RESTORE_DB_URL = "<disposable-target-connection-string>"

psql "$env:RESTORE_DB_URL" -v ON_ERROR_STOP=1 -f ".\backups\schema.sql"
psql "$env:RESTORE_DB_URL" -v ON_ERROR_STOP=1 -f ".\backups\data.sql"
```

5. Restore custom roles only after reviewing the role export and the target project's managed roles/default privileges.
6. Do not assume Auth users or Storage objects were restored. Validate those separately.
7. Run database security tests, RLS/workspace-isolation tests, Edge Function tests, and authentication smoke tests against the disposable target.
8. Record restore duration, row-count comparisons, missing objects, and any manual recovery steps.

Supabase documents that target default privileges can affect restored table permissions. Review and explicitly set the intended grants/RLS behavior before exposing a restored project. Never use `supabase db reset --linked`, `supabase db push`, or migration-repair commands as a substitute for a restore drill.

**Restore status at this audit:** NOT VERIFIED. No backup was exported and no restore was performed.

## 4. Incident response

### 4.1 GitHub webhook ingestion

As of the 2026-12-06 16:12:41 UTC production snapshot, webhook deliveries for installation ID `189071137` were reaching `github-webhook`, but the corresponding `github_installations` mapping was absent. The function returned HTTP 503. Production had zero installation mappings, zero repository mappings, zero workflow runs, and zero failure analyses.

At that snapshot, `webhook_events` contained 10,749 `failed` rows and 598 `unmatched` rows; every failed/unmatched row had `last_error = INSTALLATION_NOT_MAPPED`. There was one processed row. The `github_installation_states` table contained 10 state records: zero consumed, ten expired without consumption, and zero active unused states. The latest state was created at `2026-12-05 14:42:00 UTC` and expired ten minutes later. The installation-link and completion functions had no requests in the latest 24-hour observation window. This is direct evidence that the application-side installation callback has not completed. The oldest unmatched delivery was received at `2026-12-04 16:10:50.156732 UTC`. The not-yet-deployed PR #44 replay implementation is designed to allow replay only within a three-day window. Under that proposed policy, the oldest unmatched event reaches the cutoff at approximately `2026-12-07 16:10:50 UTC`, leaving about 23 hours 58 minutes at this snapshot. Re-query counts and timestamps before any recovery operation; this is a time-sensitive snapshot.

Recovery order:

1. Sign in on the canonical production origin `https://dev-ops-insight-ai.vercel.app` as a workspace owner/admin, select the intended workspace, and start the GitHub App installation from Integrations.
2. Verify the GitHub App's Setup URL is `https://dev-ops-insight-ai.vercel.app/integrations/github/callback`; this external GitHub App setting was not independently verified during the audit.
3. Complete the GitHub installation and return to the callback page. The one-time state expires after ten minutes. If the callback page asks you to sign in, click **Sign in and continue** so it resumes the exact callback URL.
4. Verify that the installation maps to the intended workspace.
5. Verify that repository synchronization completes and repository ownership is correct.
6. Only after the mapping is confirmed, use the reviewed controlled-replay implementation when it is merged and deployed.
7. Replay a small, selected delivery first. Confirm webhook deduplication and workflow-run ingestion before increasing volume.
8. Respect GitHub API `Retry-After` and rate-limit responses. Do not run a bulk replay of the historical backlog without a separately reviewed recovery plan.

The production database does not contain `public.webhook_replay_requests`, and the `replay-github-webhook-delivery` Edge Function is not deployed. PR #44 contains the controlled replay migration/function, but it is not live.

The deployed `sync-github-installation` is version 4 (updated 2026-12-04) and contains the older 6,037-byte `_shared/github.ts` helper without the GitHub rate-limit handling now present in `main` (8,074 bytes). PR #48's rate-limit changes are merged into `main`, but have not been deployed to this Edge Function.

GitHub does not guarantee that failed deliveries will be automatically retried indefinitely. The observed failed/unmatched backlog must not be treated as recovered merely because a later webhook succeeds.

### 4.2 AI diagnosis

The deployed `analyze-failed-run` function was version 6 (updated 2026-12-04) and used deterministic `ci-rules-v2` analysis. The current source has `ci-rules-v3`, the optional Cloudflare AI fallback, and stronger secret redaction. Those changes are not deployed. Do not describe the live analyzer as using the optional external AI provider until a controlled deployment and live test confirm it.

### 4.3 Realtime chat

Production `realtime.messages` had RLS enabled but no channel authorization policies. The current Team Chat uses public broadcast/presence topics. The private-channel policies and client changes in PR #47 are not deployed. Treat the current chat presence/typing metadata as a privacy risk until that remediation is accepted and deployed.

### 4.4 Logs and request correlation

Supabase Free log retention is one day and the Free plan does not include log drains or the metrics endpoint. Preserve incident evidence promptly when investigating failures.

PR #44 adds server-generated request correlation IDs and structured error logs in the shared Edge Function HTTP helper. These changes are not yet verified on its latest commit or deployed. Until then, correlate webhook activity using the GitHub delivery ID, function invocation timestamps, and Supabase database/Edge logs.

## 5. Deployment and change controls

The Vercel production alias currently points to a READY deployment built from commit `59cd017e81887bfef2aa022f0b1d11a02a07e75e`. Current `main` is `e0a8d17423aa613c4b87bed0c88915abd7027d20`, 17 commits ahead. The net frontend changes since the production deployment are test files only; the other changed files are Supabase Edge Function/shared backend code. The frontend runtime source is therefore unchanged by those 17 commits, but the deployed backend functions still need controlled deployment.

Vercel protection metadata reports `ssoProtection.enabled = true` with `deploymentType = all_except_custom_domains`. The project-domain API confirms `dev-ops-insight-ai.vercel.app` is verified and assigned to Production. Vercel documents that Standard Protection leaves production domains public while protecting previews and generated deployment URLs. Metadata therefore indicates the canonical production alias should be public; a clean unauthenticated browser check remains outstanding. No protection setting was changed.

PR preview builds are currently blocked by Vercel's build-rate limit; no paid upgrade was attempted.

- Production database inspection is read-only unless a specific change is approved.
- Never run `db push`, remote `db reset`, migration repair, or production restore without explicit approval.
- Never deploy Edge Functions or Vercel production from an unreviewed branch.
- Keep PR #45 open and unmerged until explicitly approved.
- Never force-push or rewrite shared branch history.
- Verify the exact commit SHA, CI result, migration plan, rollback plan, and provider quota before any deployment.
- Do not upgrade paid plans or enable paid add-ons without explicit approval.

## 6. Outstanding operational acceptance items

- [ ] Complete the GitHub App callback for the unmapped installation and verify repository sync.
- [ ] Review and approve the backend/webhook remediation PRs.
- [ ] Deploy the approved Edge Functions and migrations through a controlled release.
- [ ] Recover only selected failed webhook deliveries and verify idempotency.
- [ ] Complete an encrypted manual database export.
- [ ] Restore that export to a disposable target and record evidence.
- [ ] Define a separate Auth-user/configuration recovery procedure.
- [ ] Add a monitored health check and operational alerting compatible with the current cost limit.
- [ ] Reassess whether the Free plan's backup, log-retention, and uptime limitations are acceptable for the production data's business criticality.
