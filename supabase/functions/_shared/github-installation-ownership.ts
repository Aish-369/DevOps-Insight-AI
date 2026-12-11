export type InstallationOwnershipDisposition =
  | "unclaimed"
  | "same_team"
  | "different_team";

export function getInstallationOwnershipDisposition(
  existingTeamId: string | null,
  requestedTeamId: string,
): InstallationOwnershipDisposition {
  if (existingTeamId === null) return "unclaimed";
  return existingTeamId === requestedTeamId ? "same_team" : "different_team";
}
