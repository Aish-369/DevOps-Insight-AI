# Production integration configuration

This document lists the external configuration required by the GitHub App and alert-channel flows. These values belong in Supabase Edge Function secrets; never commit their values to the repository or expose them in the browser.

## GitHub App installation

Configure the GitHub App owned by the organization/account with:

- **Setup URL:** `https://dev-ops-insight-ai.vercel.app/integrations/github/callback`
- **Callback query parameters:** GitHub must return `installation_id`, `setup_action`, and the original `state` value to that URL.
- **Webhook URL:** the deployed Supabase `github-webhook` function URL.
- **Repository permissions:** at minimum the permissions documented for the current webhook and repository-sync implementation. Do not broaden permissions without reviewing the code's needs.

Configure these Supabase Edge Function secrets:

- `GITHUB_APP_ID`
- `GITHUB_APP_SLUG` (the app's URL slug, not its display name)
- `GITHUB_APP_PRIVATE_KEY` (the complete PEM private key; preserve newlines)

The browser must start installation from the canonical production origin, `https://dev-ops-insight-ai.vercel.app`, so the one-time state and authenticated session return to the same origin.

After GitHub redirects back, verify that `github_installations` contains the installation for the intended workspace and that repository sync creates the expected `team_repositories` rows. A successful response from `create-github-installation-link` only means the installation URL was generated; it does not mean the app is connected.

## Alert destinations

The verification function fails closed with HTTP 503 when its verification secret is missing. Configure:

- `ALERT_VERIFICATION_PEPPER`: a randomly generated high-entropy secret (at least 32 random bytes, encoded as hex or base64). Keep it stable; rotating it invalidates hashes for pending verification codes.
- For email: `RESEND_API_KEY` and `EMAIL_FROM`.
- For Telegram: `TELEGRAM_BOT_TOKEN`.

Only configure the provider used by the workspace. Do not put provider credentials in Vercel client-side environment variables or frontend code.

After configuration, test the flow end to end:
1. Add a destination from Alert settings.
2. Confirm the verification message arrives.
3. Enter the six-digit code before its ten-minute expiry.
4. Confirm the channel has a non-null `verified_at`.
5. Save alert rules and generate a real failed workflow run before expecting a notification.
6. Confirm the resulting `alerts_sent` record reaches `sent`; do not treat a successful settings-page load as proof that delivery works.

## Safe operational verification

Use read-only checks first. Do not replay historical webhook deliveries, mutate production rows, rotate secrets, or deploy changed Edge Functions as part of diagnosis without explicit authorization.
