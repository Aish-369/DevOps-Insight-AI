import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { getSupabaseFunctionErrorMessage } from "../lib/supabaseFunctionError";
import "./PlatformPages.css";

type CallbackResult = { status: string; message: string };

export default function GithubInstallationCallbackPage() {
  const [params] = useSearchParams();
  const requestRef = useRef<{ key: string; promise: Promise<CallbackResult> } | null>(null);
  const [status, setStatus] = useState("processing");
  const [message, setMessage] = useState("Verifying the GitHub installation…");

  const installationId = Number(params.get("installation_id"));
  const state = params.get("state") ?? "";
  const setupAction = params.get("setup_action");
  const callbackPath = window.location.pathname + window.location.search;
  const loginHref = "/login?next=" + encodeURIComponent(callbackPath);
  const requestKey = [installationId, state, setupAction ?? ""].join(":");

  useEffect(() => {
    let active = true;
    async function complete(): Promise<CallbackResult> {
      // GitHub's setup callback can arrive after the browser session has expired.
      // Preserve the one-time state in the URL and resume this exact callback after login.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        return {
          status: "auth-required",
          message: "Sign in to DevOps Insight AI to finish connecting this GitHub installation. This callback will be preserved.",
        };
      }

      if (setupAction === "request") {
        throw new Error("The GitHub installation request was sent to the organization owner. Complete approval in GitHub, then retry the connection.");
      }
      if (setupAction === "cancel") {
        throw new Error("The GitHub App installation was cancelled.");
      }
      if (!Number.isSafeInteger(installationId) || installationId <= 0 || !/^[0-9a-f]{64}$/i.test(state)) {
        throw new Error("GitHub did not return a valid installation callback. Start the connection again.");
      }

      const { data, error } = await supabase.functions.invoke("complete-github-installation", {
        body: { installation_id: installationId, state },
      });
      if (error) throw error;
      if (!data?.ok || !data.team_id) {
        throw new Error("GitHub installation could not be connected.");
      }

      const syncResult = await supabase.functions.invoke("sync-github-installation", {
        body: { team_id: data.team_id, installation_id: installationId },
      });
      if (syncResult.error) {
        return {
          status: "partial",
          message: "GitHub is connected, but repository sync did not finish. Open Integrations and retry the sync.",
        };
      }
      return {
        status: "success",
        message: "GitHub App connected and " + String(syncResult.data?.repository_count ?? 0) + " repositories synced.",
      };
    }

    // React StrictMode replays effects in development; reuse one promise per mounted callback.
    if (!requestRef.current || requestRef.current.key !== requestKey) {
      requestRef.current = { key: requestKey, promise: complete() };
    }
    void requestRef.current.promise.then((result) => {
      if (!active) return;
      setStatus(result.status);
      setMessage(result.message);
    }).catch(async (error: unknown) => {
      if (!active) return;
      setStatus("error");
      setMessage(await getSupabaseFunctionErrorMessage(error, "GitHub installation could not be completed."));
    });

    return () => {
      active = false;
    };
  }, [installationId, state, setupAction, requestKey]);

  return (
    <main className="platform-page">
      <section className="platform-card">
        <p className="platform-eyebrow">DEVOPS INSIGHT AI / GITHUB CALLBACK</p>
        <h1>{status === "success" ? "GitHub connected" : status === "processing" ? "Connecting GitHub…" : status === "auth-required" ? "Sign in to finish connecting" : "GitHub connection"}</h1>
        {status === "processing" ? <p role="status">{message}</p> : <p className={status === "success" ? "platform-success" : "platform-error"} role={status === "error" ? "alert" : "status"}>{message}</p>}
        {status === "auth-required" && <Link className="platform-primary-link" to={loginHref}>Sign in and continue</Link>}
        {status !== "processing" && status !== "auth-required" && <Link className="platform-primary-link" to="/integrations">Open integrations</Link>}
      </section>
    </main>
  );
}
