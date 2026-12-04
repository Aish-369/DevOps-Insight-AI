export const TEAM_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidTeamInvitationEmail(value) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && TEAM_EMAIL_PATTERN.test(email);
}

export function canManageTeamMember(actorRole, targetRole, isSelf = false) {
  if (isSelf || targetRole === "Owner") return false;
  if (actorRole === "Owner") return true;
  return actorRole === "Admin" && targetRole === "Member";
}
