# Background Web Push Operations

This implementation uses the browser Push API, a same-origin Service Worker, Supabase Edge Functions and the RFC 8291 aes128gcm payload format with VAPID authentication. It does not use a paid push provider; browser vendors' push services are used by the standard Web Push protocol.

## Required Supabase Edge Function secrets

Set these in Supabase Dashboard → Project Settings → Edge Functions → Secrets:

- VAPID_PUBLIC_KEY: URL-safe Base64 P-256 public key (65 decoded bytes).
- VAPID_PRIVATE_KEY: URL-safe Base64 P-256 private scalar (32 decoded bytes). Keep this private; never commit it or paste it into chat.
- VAPID_SUBJECT: a contact URI such as mailto:ops@example.com or the application's HTTPS origin.

Generate a VAPID key pair locally using the free web-push CLI:

```bash
npx --yes web-push generate-vapid-keys
```

Copy the public and private values directly into Supabase secret settings. Do not put the private key in Vite variables, frontend source, GitHub, screenshots or logs. The frontend obtains only the public key from the authenticated manage-web-push Edge Function.

After configuring secrets, redeploy manage-web-push and dispatch-alerts so their runtimes receive the values. The app does not enable background push until all VAPID values are present.

## User lifecycle

1. A signed-in workspace member opens Settings → Alerts.
2. They explicitly enable background notifications and grant browser permission.
3. The app registers /sw.js, creates a PushSubscription and sends it to manage-web-push.
4. The Edge Function validates workspace membership and key material, then stores the endpoint and encryption keys in web_push_subscriptions.
5. Disabling notifications removes the server-side subscription and unsubscribes the browser endpoint.

The subscription table has RLS enabled and denies direct access to anon/authenticated roles. Only the Edge Function's service-role client can read or mutate it. The browser never receives the VAPID private key.

## Delivery and failure handling

- dispatch-alerts attempts a push notification after the primary email provider accepts the alert. Push is best-effort and cannot turn a successful email into a failed/retried email delivery.
- A push provider 404/410 response removes that expired endpoint.
- Other provider failures are logged without subscription secrets, payload bodies or endpoint URLs.
- Push messages contain a short workflow summary and an internal app route, not raw workflow logs or secrets.
- Browser permission denial must be corrected in browser site settings by the user.
- Push availability depends on a supported browser, HTTPS, permission, configured VAPID secrets and an active Edge Function deployment.

## Acceptance checklist

- [ ] Configure the three VAPID secrets in Supabase.
- [ ] Deploy the new manage-web-push function and updated dispatch-alerts function.
- [ ] Apply migration 20261227120000_add_team_web_push_subscriptions.sql to the intended Supabase project after reviewing the migration.
- [ ] Sign in with a disposable workspace member and subscribe one test browser.
- [ ] Confirm the subscription row is scoped to the correct team/user without exposing endpoint or key values in logs.
- [ ] Deliver one explicitly approved test alert to a controlled test destination and verify a push appears with the browser closed.
- [ ] Verify unsubscribe removes the row and that a 404/410 endpoint is cleaned up.
- [ ] Verify non-member and cross-workspace attempts are denied.

No production migration, function deployment, VAPID secret update or customer alert delivery is performed by this source change alone.
