import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { saveProjectPolicy, setProjectRole, type StaffingPolicyRepository, type ViewPreference } from "../application/preferences";
import { isActingRole, validateMaxProjectsPerStaff, type ActingRole } from "../domain/project-policy";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.preferences");
const view = z.custom<ActingRole>(isActingRole);
const limit = z.transform((input: { maxProjectsPerStaff: number }, ctx) => {
  const result = validateMaxProjectsPerStaff(input?.maxProjectsPerStaff);
  if (result.value !== undefined) return result.value;
  ctx.addIssue({ code: "custom", message: result.error });
  return z.NEVER;
});

export function preferencesHandlers(access: typeof staffAccess, preference: ViewPreference, policy: StaffingPolicyRepository) {
  return {
    setProjectRole: defineAction({
      access, input: view, invalid: "Choose the CTO view or the IT Management view.",
      run: role => setProjectRole(role, preference), revalidate: [["/dashboard"]],
      unexpected(err) {
        log.error("setprojectrole_failed", { error: err });
        return { ok: false, error: "The view could not be saved. Please try again." };
      },
    }),
    saveProjectPolicy: defineAction({
      access, input: limit,
      invalid({ issues }) {
        const error = issues[0].message;
        return { ok: false, error, fields: { maxProjectsPerStaff: error } };
      },
      run: value => saveProjectPolicy(value, policy), revalidate: [["/agents"], ["/dashboard"]],
      unexpected(err) {
        log.error("saveprojectpolicy_failed", { error: err });
        return { ok: false, error: "The project policy could not be saved. Please try again." };
      },
    }),
  };
}
