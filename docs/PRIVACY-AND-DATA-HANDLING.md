# Privacy and data-handling notice — implementation baseline

**Status: engineering draft; not a published legal privacy policy.**  
**Last reviewed:** 2027-01-02  
**Product:** DevOps Insight AI  
**Production origin:** https://dev-ops-insight-ai.vercel.app

This document records the data flows evidenced in the current repository and identifies controls that still need implementation or owner/legal review. It must not be presented as a final legal policy until the operator supplies the legal entity/contact details, confirms provider terms and retention periods, and approves the wording for the jurisdictions in which the service is offered.

## 1. What the product does

DevOps Insight AI connects GitHub repositories and GitHub Actions activity to workspace-scoped engineering workflows. It stores workflow metadata and bounded diagnostic evidence, provides deterministic failure analysis, collaboration, risk signals and optional notifications. It is an engineering decision-support tool; it does not automatically modify repositories, merge pull requests or deploy fixes.

## 2. Data categories observed in the implementation

The current application and documented integrations may process:

- **Account data:** email address, authentication identifiers, display name and optional profile image URL managed through Supabase Auth.
- **Workspace data:** workspace membership, role, invitations and workspace configuration.
- **GitHub integration data:** GitHub installation/repository identifiers and metadata, webhook delivery identifiers and workflow, job, branch and pull-request metadata needed for the product.
- **Workflow diagnostics:** bounded workflow log excerpts and derived failure classifications/evidence. The project documents redaction of common credential patterns before analysis; this should not be interpreted as a guarantee that every secret format is detected.
- **Collaboration data:** team and incident messages and related activity records.
- **Notification data:** verified email destinations, alert preferences/queue state and, where enabled, browser push subscription endpoint and cryptographic key material.
- **Operational/security data:** request/rate-limit metadata, audit records, webhook processing status and error diagnostics.

Do not send passwords, access tokens, private keys, customer secrets, personal data unrelated to software delivery, or unredacted production logs unless the relevant workspace owner has reviewed the risk and the product explicitly supports the use case.

## 3. Purposes and processing

Data is used to:
- authenticate users and enforce workspace membership/roles;
- connect authorized GitHub App installations and ingest relevant repository/workflow events;
- display workflow history and produce evidence-backed deterministic diagnostics;
- support workspace collaboration and auditability;
- calculate historical delivery-risk and troubleshooting signals;
- send notifications only when the relevant channel is configured and the alert is eligible.

The default diagnostic path is deterministic and does not require a paid AI inference API. Optional model/provider adapters must remain disabled unless their cost, quota, data handling and transfer terms have been reviewed and approved.

## 4. Service providers and data locations

The repository documents these service dependencies:
- **Supabase:** authentication, PostgreSQL database, Edge Functions and Realtime.
- **Vercel:** frontend hosting/deployment.
- **GitHub:** source repositories, GitHub App installation and Actions/webhook event source.
- **Optional email provider:** Resend integration for verified email delivery.
- **Browser push services:** browser vendor push infrastructure when Web Push is configured.

Provider terms, data-processing agreements, subprocessors, region/location, retention, and cross-border transfer details must be checked against the actual accounts and plans before public launch. This repository does not establish those contractual facts.

## 5. Sharing and access

Workspace data is intended to be available only to authenticated workspace members with the required role. PostgreSQL RLS, server-side membership checks and private Realtime authorization form the security boundary. GitHub installation credentials and provider/scheduler secrets must remain server-side and must never be placed in frontend `VITE_` variables or committed to Git.

The product does not sell user data or use customer workflow content for advertising. Do not interpret this statement as a substitute for reviewing each provider's own processing terms.

## 6. Retention and deletion — unresolved launch requirements

**The service does not yet publish a verified, complete retention schedule.** Workflow runs, webhook event history, diagnostic records, messages and audit/alert history may persist in the database according to current application behavior. No fixed deletion interval is promised by this draft.

Before public launch, the operator must:
1. approve retention periods by data category (including failed/unmatched webhook history and logs);
2. implement and test user/account deletion and workspace-owner transfer/closure behavior;
3. define treatment of backups, Auth records, Storage objects, push subscriptions, provider records and audit/legal holds;
4. document a verified user request channel and response process;
5. verify deletion and restore behavior on a disposable environment.

Until these are complete, do not promise self-service account deletion, complete erasure, a specific retention period, or immediate deletion from backups.

## 7. Security controls and limitations

Controls documented in the current codebase include Supabase Auth, workspace-scoped authorization/RLS, signed GitHub webhook validation, idempotency/deduplication, rate limiting, bounded log processing/redaction, private Realtime channels and server-side secret storage.

Known limitations requiring operator action or acceptance:
- Supabase Free currently does not provide the configured leaked-password protection feature.
- Background Web Push remains inactive until VAPID secrets are configured and a real delivery test passes.
- Scheduler Cron remains dormant until the existing scheduler secret is added to Supabase Vault.
- Production signup/recovery, GitHub callback, role isolation and authenticated Realtime acceptance remain outstanding.
- Backup/restore is not yet proven end-to-end.

## 8. User choices and requests

Users should be able to request access, correction or deletion through a published contact route. **That route and the operational request workflow must be supplied and tested by the service operator before this notice is published.** Notification preferences should remain opt-in; browser notification permission is controlled by the browser.

## 9. Children and sensitive information

This is a developer operations product, not a service designed for children or for processing special-category/sensitive personal data. Users should not upload or paste such information into workflow logs, messages or support requests.

## 10. Changes and contact

The operator must add the responsible legal entity, jurisdiction, effective date, privacy contact and complaint/escalation route before publication. Material changes to providers, processing purposes or retention must trigger a review and an updated effective date.

---

## Publication gate

This draft is **not ready to be linked as the public Privacy Policy** until the unresolved items above are closed and the service owner/legal reviewer approves it. A documentation file alone does not implement consent, retention enforcement, deletion or user rights handling.
