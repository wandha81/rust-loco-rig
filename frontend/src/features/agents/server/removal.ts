import "server-only";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { z } from "zod";
import { removeStaffAgent, type AgentRemovalRepository } from "../application/removal";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.server.removal");
export function removalHandler(access: typeof staffAccess, repo: AgentRemovalRepository) {
  return defineAction({
    access, input: z.number().refine(Number.isInteger), invalid: "Unknown bot.",
    run: id => removeStaffAgent(id, repo),
    revalidate: [["/", "layout"]],
    unexpected(err) {
      log.error("removeagent_failed", { error: err });
      return { ok: false, error: "The bot could not be removed." };
    },
  });
}
