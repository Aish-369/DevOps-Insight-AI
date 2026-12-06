export const TEAM_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailAddress(value) {
  const email = value.trim();
  return email.length <= 254 && TEAM_EMAIL_PATTERN.test(email);
}

export function isValidTeamInvitationEmail(value) {
  return isValidEmailAddress(value);
}

export function canManageTeamMember(actorRole, targetRole, isSelf = false) {
  if (isSelf || targetRole === "Owner") return false;
  if (actorRole === "Owner") return true;
  return actorRole === "Admin" && targetRole === "Member";
}


export function canManageWorkspace(role) {
  const normalizedRole = typeof role === "string" ? role.toLowerCase() : "";
  return normalizedRole === "owner" || normalizedRole === "admin";
}
