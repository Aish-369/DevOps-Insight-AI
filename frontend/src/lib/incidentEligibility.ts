/**
 * Keep incident-chat entry points and route authorization on one rule.
 * Only completed workflows with an explicit failure conclusion are incidents.
 */
export function isIncidentChatEligible(
  status: string | null,
  conclusion: string | null,
): boolean {
  return status === "completed" && conclusion === "failure";
}
