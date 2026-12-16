export function isIncidentChatEligible(status: string | null, conclusion: string | null): boolean {
  return status === "completed" && conclusion === "failure";
}
