import { useEffect, useState } from "react";
import { BellRing, BellOff } from "lucide-react";
import { supabase } from "../lib/supabase";

type Props = { teamId: string; disabled?: boolean };

function decodeApplicationServerKey(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export default function WebPushSettings({ teamId, disabled = false }: Props) {
  const supported = typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const [subscriptionState, setSubscriptionState] = useState<{
    teamId: string;
    subscribed: boolean;
  } | null>(null);
  const subscribed = subscriptionState?.teamId === teamId &&
    subscriptionState.subscribed;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!supported || !teamId) return () => {
      active = false;
    };

    void supabase.functions.invoke("manage-web-push", {
      body: { action: "status", team_id: teamId },
    }).then(({ data, error: invokeError }) => {
      if (!active) return;
      if (invokeError) {
        setError("Could not load background notification status.");
        return;
      }
      setSubscriptionState({
        teamId,
        subscribed: data?.subscribed === true,
      });
    });
    return () => {
      active = false;
    };
  }, [teamId, supported]);

  async function enable() {
    if (disabled || busy || !supported || !teamId) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") {
        throw new Error(
          permission === "denied"
            ? "Notifications are blocked in browser settings. Allow them there, then try again."
            : "Notification permission was not granted.",
        );
      }

      const { data: config, error: configError } = await supabase.functions
        .invoke("manage-web-push", {
          body: { action: "config" },
        });
      if (configError || typeof config?.public_key !== "string") {
        throw new Error(
          "Background notifications are not configured on the server yet.",
        );
      }

      const registration = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationServerKey(
            config.public_key,
          ) as BufferSource,
        });
      }

      const { error: saveError } = await supabase.functions.invoke(
        "manage-web-push",
        {
          body: {
            action: "subscribe",
            team_id: teamId,
            subscription: subscription.toJSON(),
          },
        },
      );
      if (saveError) {
        throw new Error("The browser subscription could not be saved securely.");
      }
      setSubscriptionState({ teamId, subscribed: true });
      setMessage(
        "This browser is subscribed. Eligible email alerts will also be sent as browser notifications once VAPID secrets and Edge Functions are deployed.",
      );
    } catch (enableError) {
      setError(
        enableError instanceof Error
          ? enableError.message
          : "Could not enable background notifications.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (disabled || busy || !supported || !teamId) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      const { data, error: removeError } = await supabase.functions.invoke(
        "manage-web-push",
        {
          body: {
            action: "unsubscribe",
            team_id: teamId,
            ...(subscription ? { endpoint: subscription.endpoint } : {}),
          },
        },
      );
      if (removeError) {
        throw new Error(
          "The server subscription could not be removed. The browser subscription was kept.",
        );
      }
      if (subscription && data?.keep_browser_subscription !== true) {
        await subscription.unsubscribe();
      }
      setSubscriptionState({ teamId, subscribed: false });
      setMessage(
        "Background notifications are disabled for this browser and workspace.",
      );
    } catch (disableError) {
      setError(
        disableError instanceof Error
          ? disableError.message
          : "Could not disable background notifications.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="platform-card" aria-labelledby="web-push-heading">
      <h2 id="web-push-heading">
        <BellRing size={18} /> Background notifications
      </h2>
      <p>
        Receive workspace updates when this app is closed, after browser
        permission and server push delivery are configured.
      </p>
      {!supported
        ? (
          <p className="platform-muted">
            This browser does not support secure background notifications. Use
            a supported browser over HTTPS.
          </p>
        )
        : (
          <>
            <p className="platform-muted" role="status">
              {subscribed
                ? "This browser is subscribed for this workspace."
                : "This browser is not subscribed for this workspace."}
            </p>
            <button
              type="button"
              onClick={() => void (subscribed ? disable() : enable())}
              disabled={disabled || busy || !teamId}
            >
              {subscribed ? <BellOff size={16} /> : <BellRing size={16} />}
              {busy
                ? "Please wait…"
                : subscribed
                ? "Turn off background notifications"
                : "Enable background notifications"}
            </button>
          </>
        )}
      {error && <p className="platform-error" role="alert">{error}</p>}
      {message && <p className="platform-success" role="status">{message}</p>}
    </section>
  );
}
