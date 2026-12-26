# Advanced Intelligence Capabilities

This document describes the evidence and trust boundaries for the troubleshooting memory and deployment risk features.

## Troubleshooting Memory

The analysis pipeline creates a SHA-256 fingerprint from the normalized failure category and verified, redacted log evidence. Fingerprints are scoped by workspace and GitHub repository.

Only the following are persisted:

- Evidence snippets that the Fix Validator matched against redacted source logs.
- Remediation steps that passed the deterministic unsafe-action filter and still require human review.
- The analysis root-cause hypothesis and source run reference.
- Occurrence count and first/last-seen timestamps.

A separate internal occurrence ledger stores one unique record per memory entry and workflow run. The database uniqueness constraint makes retries idempotent; the occurrence counter advances only when a new run record is inserted. Completion timestamps determine first/last-seen ordering, so delayed analysis of an older run cannot overwrite a newer diagnosis or move the latest-seen pointer backwards. The RPC also verifies that the source run is completed and belongs to the exact workspace/repository pair, and that a supplied analysis belongs to that run. Clients cannot read or write this internal ledger.

The memory retrieval order prioritizes verified records when they exist, then observed records with more occurrences. Exact fingerprint matches are updated idempotently for the same workflow run; repeat analysis of one run does not inflate the occurrence count.

**Trust boundary:** a stored diagnosis is an observed incident, not proof that the suggested fix worked. The current product does not mark a fix verified merely because it was suggested, approved, or stored. A future verification workflow must pass actual isolated tests before raising a memory entry to `verified`.

This first version uses exact fingerprints and same-category retrieval. It does not require embeddings, model fine-tuning, or a paid inference API.

## Workflow fix verification

The Workflow Runs page can compare a failed run with a later completed run from the same repository and workflow. The verification endpoint requires both runs to belong to the selected workspace and requires the follow-up run to be later.

- **Passed after a new commit:** the follow-up workflow passed on a different commit. This is positive verification evidence, not proof that the code change caused the recovery.
- **Recovered without change:** the same commit passed on a later run. Treat this as a retry or transient recovery, not a verified code fix.
- **Verification failed:** the follow-up run failed or timed out.
- **Insufficient data:** the runs are unrelated, incomplete, out of order, or missing commit metadata.

Results are persisted in a workspace-scoped table with read-only member access and service-role writes. The endpoint does not rerun workflows, modify source code, merge changes, or promote troubleshooting memory to a verified trust level. Human review of the diff and test evidence is still required.

## Deployment Risk Predictor

The predictor is available for completed successful workflow runs. It analyzes up to 30 earlier completed runs for the same workspace, repository and workflow, then compares the target commit with the nearest earlier successful commit when GitHub comparison is available.

Signals include:

- Historical failed and timed-out run rate.
- Recent failures in the last 10 historical runs.
- Workflow runs already marked flaky.
- Changed database migration, security/authentication, dependency, infrastructure and CI files.

Risk levels:

- **Insufficient data:** fewer than five historical completed runs, or evidence is too weak.
- **Low:** at least ten historical runs, under 10% historical failure rate, no flaky runs, and no flagged high-risk file groups.
- **Medium:** moderate failure history, flaky runs, or risk-sensitive file changes.
- **High:** high historical failure rate, repeated recent failures, multiple flaky runs, or security changes combined with elevated failures.

The historical failure rate is descriptive history only. It is **not** a calibrated probability that the next deployment will fail. Missing GitHub compare data is reported as a limitation rather than silently treated as no changed files.

## AI provider architecture

Failure analysis uses the provider-neutral `AIProvider → ModelAdapter → InferenceService` boundary. The current adapter order is:

1. **Self-hosted OpenAI-compatible endpoint** (for example, an Ollama server exposed through a secured HTTPS endpoint). No API key is required when the self-hosted service does not require one.
2. **Cloudflare Workers AI** as an optional provider using its account allocation.
3. **Deterministic rule analysis** when no model provider is configured, unavailable, rate-limited, or returns invalid/unverifiable output.

Configure optional providers only as Supabase Edge Function secrets; never add provider credentials to Vite/frontend variables:

- `OPENAI_COMPATIBLE_BASE_URL`: HTTPS base URL, usually ending in `/v1`.
- `OPENAI_COMPATIBLE_MODEL`: model identifier accepted by the self-hosted server.
- `OPENAI_COMPATIBLE_ALLOWED_HOST`: exact public hostname allowlist; the endpoint is rejected unless it matches.
- `OPENAI_COMPATIBLE_API_KEY`: optional, only when the self-hosted server requires it.
- `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_AI_MODEL`: optional Cloudflare adapter settings.

The self-hosted adapter requires HTTPS and a hostname allowlist; it rejects IP-literal/private/local hosts to reduce SSRF risk. Model output is parsed and exact evidence is checked against redacted logs before it can be accepted. A model response never verifies a fix; the deterministic Fix Validator still requires human review. Provider quotas and pricing are controlled by the provider account, so do not enable an adapter unless its account is configured within the intended free/self-hosted limits. The application does not change billing settings.

## Data protection

- Troubleshooting memory and deployment risk records are workspace-scoped and protected by RLS.
- Authenticated workspace members can read only their own team's memory and risk assessments.
- The occurrence ledger is RLS-enabled with no client policies or client table privileges; it is internal bookkeeping.
- Client roles cannot insert, update or delete memory or risk records.
- Writes use service-role Edge Function paths only.
- The memory RPC is executable only by `service_role`.
- Secrets are redacted before incident memory is persisted.
- The risk assessment records an audit event.

## Release order

1. Apply the additive migrations in timestamp order:
   - `20261214142000_persist_fix_validation_results.sql`
   - `20261214150000_advanced_intelligence_memory_risk.sql`
   - `20261215120000_fix_verification_evidence.sql`
2. Deploy `analyze-failed-run`, `assess-deployment-risk` and `verify-fix` Edge Functions.
3. Deploy the frontend.
4. Sign in and run a controlled failing workflow to validate analysis, memory, refresh persistence and workspace isolation.
5. Run a successful CI workflow to validate the risk assessment.
6. Review actual evidence and logs before treating any observed fix as verified.

No historical webhook backlog replay or pending alert delivery is required to enable these features.


## Phase 4 — evidence-ranked failure intelligence

Phase 4 begins by improving deterministic diagnosis quality without introducing a paid provider or changing production data:

- Diagnostics evaluate all known signatures and select the earliest matching source-log line. A later, higher-priority rule can no longer mask the first actionable error simply because its rule is declared earlier.
- New bounded signatures identify JavaScript/JVM/runner memory exhaustion and GitHub-hosted runner interruption.
- Memory-exhaustion guidance starts with measuring the failing process and reducing unnecessary concurrency; it does not recommend blindly raising memory limits.
- Runner interruption guidance distinguishes platform/runner instability from a source-code defect and recommends retry only for idempotent steps.
- These outcomes remain evidence-backed, medium-confidence hypotheses. Unknown signatures stay unknown, suggested fixes remain human-review-only, and no workflow is automatically rerun or modified.

Regression tests cover chronological evidence selection, memory exhaustion variants, safe resource guidance and runner interruption. This is the first Phase 4 increment; live production acceptance still requires controlled authenticated workflows and the access-dependent checks in the production readiness register.


## Phase 4.2 — multi-signal evidence

The deterministic analyzer now retains up to five distinct, source-ordered log lines that match known diagnostic signatures. The earliest matching signature remains the primary root-cause hypothesis; later signatures are corroborating context for the Fix Validator, troubleshooting memory and incident review.

- Repeated matches on the same log line are deduplicated.
- Corroborating evidence is capped at five lines to bound persisted payload size.
- Multiple signatures do not automatically raise confidence: they may represent separate or cascading failures.
- Existing response and database contracts remain unchanged (evidence remains a string array).
- No automatic remediation, rerun, migration or production data mutation is introduced.

Regression coverage verifies primary-cause ordering, distinct corroborating evidence, deduplication and the five-line cap.
