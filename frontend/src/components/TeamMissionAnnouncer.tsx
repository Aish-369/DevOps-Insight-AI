import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./TeamMissionAnnouncer.css";

type MissionEventType =
  | "workflow_started"
  | "workflow_succeeded"
  | "workflow_failed"
  | "deployment_started"
  | "deployment_succeeded"
  | "deployment_failed"
  | "member_pushed"
  | "pr_opened"
  | "pr_merged";

type MissionEvent = {
  event_id: string;
  team_id: string;
  event_type: MissionEventType;
  workflow_name?: string | null;
  run_number?: number;
  run_id?: number;
  run_attempt?: number;
  branch?: string | null;
  url?: string | null;
  actor_login?: string | null;
  occurred_at?: string;
  title?: string | null;
};

type MissionNotice = {
  id: string;
  title: string;
  message: string;
  tone: "info" | "success" | "danger";
  url: string | null;
};

const VOICE_STORAGE_KEY = "devops-insight-mission-voice-enabled";
const NOTICE_LIMIT = 3;

function isMissionEvent(value: unknown): value is MissionEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<MissionEvent>;
  return typeof event.event_id === "string"
    && typeof event.team_id === "string"
    && typeof event.event_type === "string"
    && [
      "workflow_started",
      "workflow_succeeded",
      "workflow_failed",
      "deployment_started",
      "deployment_succeeded",
      "deployment_failed",
      "member_pushed",
      "pr_opened",
      "pr_merged",
    ].includes(event.event_type);
}

function describeMission(event: MissionEvent): MissionNotice {
  const subject = event.workflow_name || "Workflow";
  const branch = event.branch ? ` on ${event.branch}` : "";
  const actor = event.actor_login || "A teammate";
  const activityTitle = event.title?.trim() || "new repository updates";

  switch (event.event_type) {
    case "member_pushed":
      return {
        id: event.event_id,
        title: "Code pushed",
        message: `${actor}: ${activityTitle}.`,
        tone: "info",
        url: event.url ?? null,
      };
    case "pr_opened":
      return {
        id: event.event_id,
        title: "Pull request opened",
        message: `${actor} opened a pull request: ${activityTitle}.`,
        tone: "info",
        url: event.url ?? null,
      };
    case "pr_merged":
      return {
        id: event.event_id,
        title: "Pull request merged",
        message: `${actor} merged a pull request: ${activityTitle}.`,
        tone: "success",
        url: event.url ?? null,
      };
    case "workflow_started":
      return {
        id: event.event_id,
        title: "Mission started",
        message: `${subject} has started${branch}.`,
        tone: "info",
        url: event.url ?? null,
      };
    case "workflow_succeeded":
      return {
        id: event.event_id,
        title: "Mission accomplished!",
        message: `${subject} completed successfully${branch}. Great work, team!`,
        tone: "success",
        url: event.url ?? null,
      };
    case "workflow_failed":
      return {
        id: event.event_id,
        title: "Failure detected",
        message: `${subject} failed${branch}. Let's inspect the evidence.`,
        tone: "danger",
        url: event.url ?? null,
      };
    case "deployment_started":
      return {
        id: event.event_id,
        title: "Deployment started",
        message: `${subject} is deploying${branch}. Stand by, team.`,
        tone: "info",
        url: event.url ?? null,
      };
    case "deployment_succeeded":
      return {
        id: event.event_id,
        title: "We're live!",
        message: `${subject} deployment succeeded${branch}. Mission accomplished!`,
        tone: "success",
        url: event.url ?? null,
      };
    case "deployment_failed":
      return {
        id: event.event_id,
        title: "Deployment blocked",
        message: `${subject} deployment failed${branch}. Team, let's investigate.`,
        tone: "danger",
        url: event.url ?? null,
      };
  }
}

function announceWithVoice(event: MissionEvent) {
  if (["member_pushed", "pr_opened", "pr_merged"].includes(event.event_type)) return;
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;

  const subject = event.workflow_name || "The workflow";
  const message = event.event_type === "workflow_started"
    ? `Heads up, team. ${subject} just started. Let's do this.`
    : event.event_type === "workflow_succeeded"
      ? `Mission accomplished. ${subject} completed successfully. Great work, team.`
      : event.event_type === "workflow_failed"
        ? `Attention team. ${subject} failed. Let's inspect the evidence and hit back harder.`
        : event.event_type === "deployment_started"
          ? `Deployment initiated. ${subject} is going live. Stand by.`
          : event.event_type === "deployment_succeeded"
            ? `We're live. ${subject} deployment succeeded. Excellent work, team.`
            : `Warning team. ${subject} deployment failed. Let's investigate.`;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  utterance.rate = 0.96;
  utterance.pitch = 0.94;
  utterance.volume = 0.85;
  window.speechSynthesis.speak(utterance);
}

export default function TeamMissionAnnouncer() {
  const [notices, setNotices] = useState<MissionNotice[]>([]);
  const [voiceEnabled, setVoiceEnabled] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem(VOICE_STORAGE_KEY) === "true",
  );
  const seenEvents = useRef(new Set<string>());
  const voiceEnabledRef = useRef(voiceEnabled);
  const [authenticated, setAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    let connectionVersion = 0;
    const channels: ReturnType<typeof supabase.channel>[] = [];

    async function connect() {
      const version = ++connectionVersion;
      channels.splice(0).forEach((channel) => void supabase.removeChannel(channel));
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (!active || version !== connectionVersion) return;
        if (authError || !authData.user) {
          setAuthenticated(false);
          return;
        }
        setAuthenticated(true);

        await supabase.realtime.setAuth();
        const { data: memberships, error: membershipError } = await supabase
          .from("team_members")
          .select("team_id")
          .eq("user_id", authData.user.id);

        if (membershipError) throw membershipError;
        if (!active || version !== connectionVersion) return;

        const teamIds = [...new Set((memberships ?? []).map((row) => row.team_id))];
        for (const teamId of teamIds) {
          const channel = supabase
            .channel(`team-mission-${teamId}`, {
              config: { private: true, broadcast: { self: false } },
            })
            .on("broadcast", { event: "team_mission" }, ({ payload }) => {
              if (!active || !isMissionEvent(payload) || payload.team_id !== teamId) return;
              if (seenEvents.current.has(payload.event_id)) return;
              seenEvents.current.add(payload.event_id);
              if (seenEvents.current.size > 500) {
                const oldest = seenEvents.current.values().next().value;
                if (oldest) seenEvents.current.delete(oldest);
              }

              const notice = describeMission(payload);
              setNotices((current) => [...current, notice].slice(-NOTICE_LIMIT));
              if (voiceEnabledRef.current && document.visibilityState === "visible") {
                announceWithVoice(payload);
              }
              window.setTimeout(() => {
                if (active) setNotices((current) => current.filter((item) => item.id !== notice.id));
              }, 8500);
            })
            .subscribe();

          channels.push(channel);
        }
      } catch (error) {
        console.error("Team mission announcer could not connect:", error);
      }
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      if (!session) {
        connectionVersion += 1;
        channels.splice(0).forEach((channel) => void supabase.removeChannel(channel));
        setAuthenticated(false);
        setNotices([]);
        return;
      }
      window.setTimeout(() => { void connect(); }, 0);
    });

    void connect();
    return () => {
      active = false;
      connectionVersion += 1;
      authListener.subscription.unsubscribe();
      channels.forEach((channel) => void supabase.removeChannel(channel));
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function toggleVoice() {
    setVoiceEnabled((enabled) => {
      const next = !enabled;
      voiceEnabledRef.current = next;
      window.localStorage.setItem(VOICE_STORAGE_KEY, String(next));
      if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
      return next;
    });
  }

  function dismissNotice(id: string) {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }

  return (
    <>
      <aside className="mission-announcer" aria-label="Team mission announcements" aria-live="polite">
        {notices.map((notice) => (
          <article className={`mission-announcement ${notice.tone}`} key={notice.id}>
            <div className="mission-announcement-mark">
              {notice.tone === "danger" ? "!" : notice.tone === "success" ? "✓" : "↗"}
            </div>
            <div className="mission-announcement-copy">
              <p className="mission-announcement-eyebrow">DEVOPS INSIGHT AI · TEAM MISSION</p>
              <h3>{notice.title}</h3>
              <p>{notice.message}</p>
              {notice.url && (
                <a href={notice.url} target="_blank" rel="noreferrer">Open workflow <span aria-hidden="true">↗</span></a>
              )}
            </div>
            <button type="button" className="mission-announcement-dismiss" onClick={() => dismissNotice(notice.id)} aria-label="Dismiss announcement">
              <X size={16} />
            </button>
          </article>
        ))}
      </aside>

      {authenticated && (
        <button
        type="button"
        className={`mission-voice-toggle ${voiceEnabled ? "enabled" : ""}`}
        onClick={toggleVoice}
        aria-pressed={voiceEnabled}
        title={voiceEnabled ? "Turn mission voice off" : "Enable mission voice announcements"}
      >
        {voiceEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        <span>Mission voice {voiceEnabled ? "on" : "off"}</span>
        </button>
      )}
    </>
  );
}
