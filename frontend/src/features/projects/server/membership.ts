import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { assignProjectMember, removeProjectMember, type MembershipDeps } from "../application/membership";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.membership");
const integer = z.number().refine(Number.isInteger);
const member = z.object({ projectId: integer, agentId: integer });

export function membershipHandlers(access: typeof staffAccess, deps: MembershipDeps) {
  return {
    assign: defineAction({
      access,
      input: member,
      invalid: "Unknown project or bot.",
      run: ({ projectId, agentId }) => assignProjectMember(projectId, agentId, deps),
      revalidate: ({ changed }) => changed ? [["/dashboard"]] : [],
      present: ({ load }) => ({ load }),
      unexpected(error) {
        log.error("assignprojectmember_failed", { error: error });
        return { ok: false, error: "The staffing change could not be saved. Please try again." };
      },
    }),
    remove: defineAction({
      access,
      input: member,
      invalid: "Unknown project or bot.",
      run: ({ projectId, agentId }) => removeProjectMember(projectId, agentId, deps),
      revalidate: ({ changed }) => changed ? [["/dashboard"]] : [],
      present: () => null,
      unexpected(error) {
        log.error("removeprojectmember_failed", { error: error });
        return { ok: false, error: "The staffing change could not be saved. Please try again." };
      },
    }),
  };
}
