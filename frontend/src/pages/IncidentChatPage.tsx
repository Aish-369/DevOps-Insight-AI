import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ExternalLink, MessageCircle, Send, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import MissionModePicker from "../components/MissionModePicker";
import { isIncidentChatEligible } from "../lib/incidentEligibility";
import "./IncidentChatPage.css";

type IncidentRun = {
  github_run_id: number;
  team_id: string;
  github_repo_id: number;
  workflow_name: string;
  run_number: number;
  head_branch: string | null;
  status: string | null;
  conclusion: string | null;
  html_url: string | null;
};

type IncidentMessage = {
  id: string;
  team_id: string;
  github_run_id: number;
  sender_id: string;
  body: string;
  created_at: string;
};

const MESSAGE_LIMIT = 4000;
const HISTORY_LIMIT = 100;

function mergeMessage(current: IncidentMessage[], incoming: IncidentMessage) {
  if (current.some((message) => message.id === incoming.id)) return current;
  return [...current, incoming].sort(
    (left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime(),
  );
}

function formatMessageTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export default function IncidentChatPage() {
  const { teamId = "", runId: runIdParam = "" } = useParams();
  const runId = Number(runIdParam);
  const validRunId = Number.isSafeInteger(runId) && runId > 0;

  const [userId, setUserId] = useState("");
  const [teamName, setTeamName] = useState("Workspace");
  const [run, setRun] = useState<IncidentRun | null>(null);
  const [repositoryName, setRepositoryName] = useState("");
  const [messages, setMessages] = useState<IncidentMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [realtimeStatus, setRealtimeStatus] = useState("CONNECTING");

  const loadMessages = useCallback(async () => {
    if (!teamId || !validRunId) return;
    const { data, error: messagesError } = await supabase
      .from("incident_messages")
      .select("id,team_id,github_run_id,sender_id,body,created_at")
      .eq("team_id", teamId)
      .eq("github_run_id", runId)
      .order("created_at", { ascending: true })
      .limit(HISTORY_LIMIT);

    if (messagesError) throw messagesError;
    setMessages((data ?? []) as IncidentMessage[]);
  }, [teamId, runId, validRunId]);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function initialize() {
      setLoading(true);
      setError("");

      try {
        if (!teamId || !validRunId) {
          throw new Error("This incident link is invalid.");
        }

        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) {
          throw new Error("Please sign in again to open incident chat.");
        }
        if (!active) return;
        setUserId(authData.user.id);

        const { data: runRow, error: runError } = await supabase
          .from("workflow_runs")
          .select("github_run_id,team_id,github_repo_id,workflow_name,run_number,head_branch,status,conclusion,html_url")
          .eq("team_id", teamId)
          .eq("github_run_id", runId)
          .maybeSingle();

        if (runError) throw runError;
        if (!runRow) {
          throw new Error("Incident not found, or you do not have access to this workspace.");
        }
        if (!isIncidentChatEligible(runRow.status, runRow.conclusion)) {
          throw new Error("Chat is available only for completed failed workflow runs.");
        }
        if (!active) return;
        setRun(runRow as IncidentRun);

        const [{ data: teamRow, error: teamError }, { data: repositoryRow, error: repositoryError }] = await Promise.all([
          supabase.from("teams").select("name").eq("id", teamId).maybeSingle(),
          supabase.from("team_repositories").select("full_name")
            .eq("team_id", teamId).eq("github_repo_id", runRow.github_repo_id).maybeSingle(),
        ]);
        if (teamError) throw teamError;
        if (repositoryError) throw repositoryError;
        if (!active) return;
        setTeamName(teamRow?.name ?? "Workspace");
        setRepositoryName(repositoryRow?.full_name ?? "Repository " + runRow.github_repo_id);

        channel = supabase
          .channel("incident-chat-" + teamId + "-" + runId, { config: { private: true } })
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "incident_messages",
              filter: "team_id=eq." + teamId,
            },
            (payload) => {
              const incoming = payload.new as IncidentMessage;
              if (
                active &&
                incoming.team_id === teamId &&
                Number(incoming.github_run_id) === runId
              ) {
                setMessages((current) => mergeMessage(current, incoming));
              }
            },
          )
          .subscribe((status) => {
            if (!active) return;
            setRealtimeStatus(status);
            if (status === "SUBSCRIBED") {
              void loadMessages().catch((loadError: unknown) => {
                if (active) {
                  setError(loadError instanceof Error ? loadError.message : "Unable to load chat history.");
                }
              });
            }
          });
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Unable to open incident chat.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void initialize();

    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [teamId, runId, validRunId, loadMessages]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || body.length > MESSAGE_LIMIT || sending || !run || !userId) return;

    setSending(true);
    setError("");
    try {
      const { data, error: insertError } = await supabase
        .from("incident_messages")
        .insert({
          team_id: teamId,
          github_run_id: runId,
          sender_id: userId,
          body,
        })
        .select("id,team_id,github_run_id,sender_id,body,created_at")
        .single();

      if (insertError) throw insertError;
      setMessages((current) => mergeMessage(current, data as IncidentMessage));
      setDraft("");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Message could not be sent.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="platform-page platform-wide incident-chat-page">
      <header className="platform-header">
        <div>
          <p className="platform-eyebrow">DEVOPS INSIGHT AI / INCIDENT RESPONSE</p>
          <h1>Incident chat</h1>
          <p>Discuss the failure with your workspace team, right beside its workflow context.</p>
        </div>
        <Link to="/workflow-runs"><ArrowLeft size={16} /> Back to workflow runs</Link>
      </header>

      {loading ? (
        <section className="platform-card"><p role="status">Opening secure incident chat…</p></section>
      ) : error && !run ? (
        <section className="platform-card">
          <p className="platform-error" role="alert">{error}</p>
          <Link className="incident-back-link" to="/workflow-runs">Return to workflow runs</Link>
        </section>
      ) : run ? (
        <>
          <section className="platform-card incident-context">
            <div>
              <span className="platform-status platform-status-failure">Workflow failed</span>
              <h2>{run.workflow_name}</h2>
              <p>{repositoryName} · #{run.run_number} · {run.head_branch ?? "unknown branch"}</p>
              <small>{teamName}</small>
            </div>
            <div className="incident-context-actions">
              {run.html_url && (
                <a href={run.html_url} target="_blank" rel="noreferrer">
                  Open GitHub run <ExternalLink size={14} />
                </a>
              )}
              <span className="incident-secure-note"><ShieldCheck size={14} /> Workspace members only</span>
            </div>
          </section>

          <section className="platform-card incident-chat-card" aria-label="Incident team conversation">
            <div className="incident-chat-heading">
              <div>
                <h2><MessageCircle size={19} /> Team discussion</h2>
                <p>Messages are saved with this failed workflow.</p>
              </div>
              <span className={"incident-connection " + (realtimeStatus === "SUBSCRIBED" ? "connected" : "")}>
                <span aria-hidden="true" />
                {realtimeStatus === "SUBSCRIBED" ? "Live" : "Reconnecting"}
              </span>
            </div>

            <div className="incident-message-list" aria-live="polite" aria-relevant="additions">
              {messages.length === 0 ? (
                <div className="incident-empty">
                  <MessageCircle size={26} />
                  <strong>Start the incident discussion</strong>
                  <p>Share evidence, ask for help, or coordinate the next fix.</p>
                </div>
              ) : messages.map((message) => {
                const ownMessage = message.sender_id === userId;
                return (
                  <article className={"incident-message " + (ownMessage ? "own" : "")} key={message.id}>
                    <div className="incident-message-meta">
                      <strong>{ownMessage ? "You" : "Teammate " + message.sender_id.slice(0, 8)}</strong>
                      <time dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>
                    </div>
                    <p>{message.body}</p>
                  </article>
                );
              })}
            </div>

            {error && <p className="platform-error" role="alert">{error}</p>}
            <form className="incident-composer" onSubmit={sendMessage}>
              <MissionModePicker
                onSelect={(phrase) => setDraft((current) => current ? current + " " + phrase : phrase)}
                disabled={sending}
              />
              <label className="sr-only" htmlFor="incident-message">Write a message</label>
              <textarea
                id="incident-message"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={MESSAGE_LIMIT}
                rows={3}
                placeholder="Write a message about this failure…"
                disabled={sending}
              />
              <div className="incident-composer-footer">
                <span>{draft.length}/{MESSAGE_LIMIT}</span>
                <button type="submit" disabled={sending || !draft.trim() || draft.length > MESSAGE_LIMIT}>
                  <Send size={15} /> {sending ? "Sending…" : "Send message"}
                </button>
              </div>
            </form>
          </section>
        </>
      ) : null}
    </main>
  );
}
