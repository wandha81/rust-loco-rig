import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { deepAgentMeetingsEnabled, meetingHitlExpiryHours } from "../../../src/features/meetings/domain/meeting.ts";
import { skillsDisclosureEnabled } from "../../../src/features/knowledge/domain/skill.ts";
import { toolApproverEmails } from "../../../src/shared/approval-approvers.ts";
import { normalizeVerificationPolicy } from "../../../src/features/retrieval/domain/verification-policy.ts";

/** CR §11 — domain/shared functions read only the env they are injected with, never process.env. */
const KEYS = ["DEEPAGENT_CORE_ENABLED", "DEEPAGENT_MEETINGS_ENABLED", "MEETING_HITL_EXPIRY_HOURS", "SDLC_SKILLS_DISCLOSURE_ENABLED", "TOOL_APPROVER_EMAILS", "RASQ_BASE_URL"];
let saved;
beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) process.env[k] = "ambient-value-must-be-ignored";
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

test("injected meeting flags win over the ambient environment", () => {
  assert.equal(deepAgentMeetingsEnabled({ DEEPAGENT_CORE_ENABLED: "true", DEEPAGENT_MEETINGS_ENABLED: "true" }), true);
  assert.equal(deepAgentMeetingsEnabled({}), false);
  assert.equal(meetingHitlExpiryHours({ MEETING_HITL_EXPIRY_HOURS: "6" }), 6);
  assert.equal(meetingHitlExpiryHours({}), 24);
});

test("injected skill disclosure flag is exact-literal and ignores the ambient environment", () => {
  assert.equal(skillsDisclosureEnabled({ SDLC_SKILLS_DISCLOSURE_ENABLED: "true" }), true);
  assert.equal(skillsDisclosureEnabled({ SDLC_SKILLS_DISCLOSURE_ENABLED: "1" }), false);
  assert.equal(skillsDisclosureEnabled({}), false);
});

test("injected approver list is parsed from the injected value only", () => {
  assert.deepEqual(toolApproverEmails({ TOOL_APPROVER_EMAILS: "a@example.com, b@example.com" }), ["a@example.com", "b@example.com"]);
  assert.deepEqual(toolApproverEmails({}), []);
});

test("injected verification policy ignores the ambient environment", () => {
  const policy = normalizeVerificationPolicy({ RASQ_BASE_URL: " https://rasq.example " });
  assert.equal(policy.baseUrl, "https://rasq.example");
  assert.equal(normalizeVerificationPolicy({}).baseUrl, null);
});
