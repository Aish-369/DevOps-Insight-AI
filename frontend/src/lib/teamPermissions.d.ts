export type TeamRole = "Owner" | "Admin" | "Member";

export function isValidTeamInvitationEmail(value: string): boolean;

export function canManageTeamMember(
  actorRole: TeamRole,
  targetRole: TeamRole,
  isSelf?: boolean,
): boolean;
