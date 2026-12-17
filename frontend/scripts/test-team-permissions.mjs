import assert from "node:assert/strict";
import {
  canManageTeamMember,
  canManageWorkspaceIntegrations,
  isValidEmailAddress,
  isValidTeamInvitationEmail,
} from "../src/lib/teamPermissions.js";

for (const email of [
  "person@example.com",
  "  PERSON+tag@example.co.in  ",
  "a.b-c_d@example.dev",
  "support@example.com",
  "first.last+ci@sub.example.co.uk",
]) {
  assert.equal(isValidTeamInvitationEmail(email), true, email);
  assert.equal(isValidEmailAddress(email), true, email);
}

for (const email of [
  "",
  "not-an-email",
  "missing-at.example.com",
  "person@",
  "person@example",
  "person@@example.com",
  "person name@example.com",
  "person@example.com".padEnd(255, "x"),
  "person@exampleXcom",
]) {
  assert.equal(isValidTeamInvitationEmail(email), false, email);
  assert.equal(isValidEmailAddress(email), false, email);
}

const roles = ["Owner", "Admin", "Member"];
for (const actor of roles) {
  for (const target of roles) {
    const expected =
      actor === "Owner"
        ? target !== "Owner"
        : actor === "Admin"
          ? target === "Member"
          : false;
    assert.equal(canManageTeamMember(actor, target), expected, `${actor} -> ${target}`);
  }
}
assert.equal(canManageTeamMember("Owner", "Member", true), false);
assert.equal(canManageTeamMember("Admin", "Member", true), false);

assert.equal(canManageWorkspaceIntegrations("owner"), true);
assert.equal(canManageWorkspaceIntegrations("admin"), true);
assert.equal(canManageWorkspaceIntegrations("member"), false);
assert.equal(canManageWorkspaceIntegrations("unknown"), false);

console.log("Email validation and team RBAC matrix passed.");
