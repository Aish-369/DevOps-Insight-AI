export type MissionMood = "hype" | "focus" | "chill";

export const MISSION_MOODS: Record<MissionMood, { label: string; phrases: string[] }> = {
  hype: {
    label: "Hype",
    phrases: [
      "Man on a mission. Let's ship it.",
      "If a bug hits you, hit back harder.",
      "One bug at a time. We move.",
      "Damn, that's a challenge—not a stop sign.",
    ],
  },
  focus: {
    label: "Focus",
    phrases: [
      "Hmm... let's inspect the evidence first.",
      "Small steps. Clean fixes.",
      "Logs don't lie. Let's listen.",
      "Stay curious. Fix with proof.",
    ],
  },
  chill: {
    label: "Chill",
    phrases: [
      "Oof. Deep breath. We've got this.",
      "Coffee first. Root cause next.",
      "No panic—just debugging.",
      "Shit happens. Great engineers investigate.",
    ],
  },
};

export function getWorkflowMissionCopy(
  status: string | null,
  conclusion: string | null,
): string {
  if (status !== "completed") {
    if (status === "in_progress" || status === "queued") {
      return "Mission in motion. Keep an eye on the signal.";
    }
    return "Hmm... waiting for the next move.";
  }
  switch (conclusion) {
    case "success":
      return "Clean run. Keep that momentum.";
    case "failure":
      return "Oof. A bug landed. Time to hit back harder.";
    case "cancelled":
      return "Mission paused. Was that intentional?";
    case "timed_out":
      return "Time ran out. Let's find what held things up.";
    case "action_required":
      return "Your move. A decision is waiting.";
    default:
      return "Every run leaves a clue. Keep investigating.";
  }
}
