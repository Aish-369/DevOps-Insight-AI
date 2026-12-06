export type TeamRole = "Owner" | "Admin" | "Member";

export function isValidEmailAddress(value: string): boolean;

export function isValidTeamInvitationEmail(value: string): boolean;

export function canManageTeamMember(
  actorRole: TeamRole,
  targetRole: TeamRole,
  isSelf?: boolean,
): boolean;

export function canManageWorkspace(role: string | null | undefined): boolean;

export function canManageWorkspace(role: string | null | undefined): boolean;
