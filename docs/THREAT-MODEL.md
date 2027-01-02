# Security threat model

**Status:** initial engineering threat model; must be reviewed when architecture, providers or data flows change.  
**Last reviewed:** 2027-01-02  
**Scope:** DevOps Insight AI web frontend, Supabase Auth/PostgreSQL/Edge Functions/Realtime, GitHub App/webhooks, Vercel hosting and optional email/Web Push.

## 1. System purpose and security objectives

The product ingests GitHub Actions activity and makes workflow evidence available to workspace users. Primary objectives:

1. Prevent cross-workspace disclosure or modification.
2. Ensure only authenticated, authorized users can access workspace functions.
3. Authenticate GitHub webhook events and prevent replay/duplicate side effects.
4. Keep GitHub App, Supabase service-role, email, scheduler and VAPID private credentials server-side.
5. Preserve integrity and provenance of workflow evidence and diagnostic results.
6. Prevent notification abuse, duplicate sends and disclosure to unverified destinations.
7. Make failures observable without logging secrets or exposing sensitive data.

## 2. Assets

| Asset | Security impact if compromised |
|---|---|
| Supabase Auth identities and sessions | Account takeover and unauthorized workspace access |
| Workspace membership and role records | Privilege escalation and tenant boundary failure |
| GitHub App private key, installation tokens and webhook secret | Unauthorized repository access or forged events |
| Workflow logs, job metadata and diagnostic evidence | Secret leakage, source disclosure, misleading diagnosis |
| Team/incident messages and audit records | Confidentiality and integrity loss |
| Alert destinations, queue and provider credentials | Spam, data leakage, duplicate/unauthorized notifications |
| Web Push endpoints and VAPID private key | Unauthorized browser notifications and endpoint abuse |
| Database backups, migrations and operational logs | Broad data exposure or prolonged outage |

## 3. Trust boundaries and data flows

1. **Browser → Vercel frontend:** untrusted client input; browser state and client validation are not authorization boundaries.
2. **Browser → Supabase Auth:** identity/session establishment. Redirects must remain same-origin/allow-listed.
3. **Browser → Edge Functions/PostgREST/Realtime:** authenticated requests; every operation must independently validate identity, workspace membership and role.
4. **GitHub → webhook Edge Function:** internet-facing untrusted request; verify HMAC signature against raw body, constrain payloads, validate delivery ID and installation/workspace ownership.
5. **Edge Functions → GitHub API:** privileged outbound calls using server-only credentials; scope installation and repository access to the intended workspace.
6. **Edge Functions → PostgreSQL:** trusted server execution still requires least privilege, explicit workspace scoping, parameterized SQL/RPC and safe function grants.
7. **Database → Realtime → browser:** private topic authorization must deny anonymous users and non-members, including cross-workspace identifiers.
8. **Alert queue → email/push providers:** external side effects; require verified destination, eligibility, idempotency and safe handling of ambiguous provider outcomes.
9. **Build/deploy pipeline → Vercel/Supabase:** CI credentials and deployment permissions are high-value assets; PR workflows must not expose secrets to untrusted code.

## 4. Threats and required controls

| Threat | Attack path / impact | Required controls and verification |
|---|---|---|
| Spoofed webhook | Attacker submits fabricated workflow events | Verify HMAC over raw request body; reject missing/invalid signature; test tampering and replay |
| Webhook replay | Repeated delivery creates duplicate records/alerts | Unique delivery IDs, idempotent processing, bounded replay policy; test concurrent duplicate deliveries |
| Cross-tenant access | User changes team/workspace/run IDs in API calls | RLS plus server-side membership/role checks on every operation; test Owner/Admin/Member and outsider |
| Role escalation | Member submits admin/owner action directly | Server-derived role, protected owner invariants, deny-by-default RPC grants; API-level negative tests |
| Session/redirect abuse | Malicious callback or open redirect | PKCE, verified user, allow-listed same-origin return paths; reject protocol-relative and external URLs |
| Credential leakage | Secrets appear in Vite variables, logs, diagnostics or Git | Secret scanning, server-only env, redaction tests, least-privilege rotation and incident procedure |
| Log prompt injection | Attacker places instructions or fake secrets in workflow output | Treat logs as untrusted evidence, bounded input, redaction, deterministic rules, no automatic command execution |
| Stored/reflected XSS | Malicious repository names, branch names, messages or log excerpts rendered in UI | Context-safe React rendering, avoid unsafe HTML sinks, validate URLs, CSP; test hostile payloads |
| CSRF / request abuse | Browser session is induced to perform state-changing actions | Review cookie/session model, CORS, origin checks where appropriate, rate limits and sensitive-action re-authentication |
| API resource exhaustion | Repeated analysis, sync or chat requests | Shared server-side rate limits, payload/time bounds, pagination, concurrency controls; verify fail-closed limiter behavior |
| Notification abuse | Attacker manipulates destination or queue | Verified email destination, workspace authorization, atomic claims/idempotency, dispatch approval and audit |
| Push subscription abuse | Attacker injects/removes another user's endpoint | Authenticated lifecycle endpoint, ownership checks, RLS denial of direct table access, endpoint validation |
| Supply-chain compromise | Malicious dependency or CI action | Lockfiles, dependency audit, pinned actions where practical, least-privilege workflow permissions, review dependency diffs |
| Backup compromise / recovery failure | Export leaks data or restore silently loses critical resources | Encrypted exports, restricted access, documented RPO/RTO, disposable restore drill, separate Auth/Storage/functions/secrets recovery |
| Insider/operator error | Broad role, production SQL, replay or dispatch causes harm | Least privilege, two-person review for high-impact changes, explicit approval, audit trail, tested rollback |

## 5. Existing evidence (repository/readiness register)

The repository documents and tests:
- PostgreSQL RLS, workspace role checks and deny-by-default internal tables.
- Auth JWT → PostgREST → Edge Function integration tests in a disposable Supabase stack.
- Private Realtime authorization and disposable-stack WebSocket tests.
- Signed webhook handling, delivery idempotency and scheduler authorization tests.
- Rate limiting, bounded diagnostic processing, redaction and deterministic evidence tests.
- Alert queue idempotency/atomic claims and Web Push cryptographic protocol tests.
- Frontend auth redirect/session and browser regression tests.

These are implementation/CI evidence, not proof that all production user journeys are accepted.

## 6. Known residual risks / acceptance blockers

- Fresh production signup, login, password recovery and GitHub App installation callback are not yet verified end-to-end.
- Live production Owner/Admin/Member and cross-workspace isolation acceptance requires approved disposable identities/workspace; do not alter real customer roles to manufacture evidence.
- Live authenticated production Realtime join/send and outsider-denial acceptance remains open.
- Supabase Vault lacks `alert_scheduler_secret`; the Cron wrapper safely no-ops until the operator adds the existing secret.
- VAPID secrets are not configured; background Web Push delivery is inactive.
- Backup export and disposable restore drill are not complete; Supabase Free manual database dumps do not alone recover Auth, Storage, functions, secrets or provider configuration.
- Leaked Password Protection is unavailable on the current Free plan.
- The current privacy draft has no approved retention schedule, account deletion workflow or published privacy contact.
- CSP/security response headers and production browser security-header verification require a separate deployment-aware review; do not assume headers from source configuration until verified on the live origin.

## 7. Security testing matrix

| Boundary | Positive test | Negative test |
|---|---|---|
| Auth | Valid user session reaches own workspace | Anonymous/expired session denied |
| Workspace | Member reads authorized records | Other workspace ID denied |
| Roles | Owner/Admin permitted actions work | Member cannot administer; Owner cannot be demoted/removed |
| Webhooks | Valid signed event accepted once | Invalid signature, replay and malformed body rejected |
| Realtime | Member joins own private topic | Anonymous, non-member and cross-tenant join denied |
| Diagnostics | Real completed workflow log yields traceable evidence | Oversized/untrusted input cannot cause execution or fabricated certainty |
| Notifications | Eligible verified recipient receives approved alert | Unverified destination, duplicate and unauthorized dispatch denied |
| Recovery | Encrypted export restores to disposable target | Missing Auth/Storage/functions/secrets is detected and documented |

## 8. Change control

Any change to RLS, role semantics, GitHub installation ownership, webhook signature validation, alert dispatch, push credentials, auth redirect rules or backup procedures requires:
- source review and focused negative tests;
- disposable integration tests where possible;
- migration/rollback review;
- CI evidence;
- explicit operator approval before production mutation.

Never run a production migration, restore, alert dispatch, webhook replay, secret rotation or role change merely to make a test pass.
