import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { DIRECTIVE_MAX, cleanSteerText, steerRejection } from "@/features/chat";;
import { defineAction } from "@/platform/actions/define-action";
import { RANKS } from "@/shared/rank";
import { saveAgentRank, saveBotDirective, type DirectiveRepository, type RankRepository } from "../application/management";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.server.management");
const unknownBot = "Unknown bot.";
const id = z.number({ error: unknownBot }).refine(Number.isInteger, unknownBot);
const rank = z.enum(RANKS, { error: "Choose a level from the company hierarchy." });
const directive = z.preprocess(cleanSteerText, z.string().superRefine((text, ctx) => {
  const rejection = steerRejection(text, DIRECTIVE_MAX);
  if (rejection) ctx.addIssue({ code: "custom", message: rejection });
}));

export function managementHandlers(access: typeof staffAccess, repo: RankRepository & DirectiveRepository) {
  return {
    saveAgentRank: defineAction({
      access, input: z.object({ id, rank }),
      invalid: error => ({ ok: false, error: error.issues[0].message }),
      run: input => saveAgentRank(input.id, input.rank, repo),
      revalidate: [["/agents"], ["/organization"], ["/", "layout"]],
      unexpected(err) {
        log.error("saveagentrank_failed", { error: err });
        return { ok: false, error: "The hierarchy level could not be saved. Please try again." };
      },
    }),
    saveBotDirective: defineAction({
      access, input: z.object({ agentId: id, directive }),
      invalid({ issues }) {
        const { path, message } = issues[0];
        return path[0] === "directive"
          ? { ok: false, error: message, fields: { directive: message } }
          : { ok: false, error: message };
      },
      run: input => saveBotDirective(input.agentId, input.directive, repo),
      revalidate: [["/agents"]],
      unexpected(err) {
        log.error("savebotdirective_failed", { error: err });
        return { ok: false, error: "The directive could not be saved. Please try again." };
      },
    }),
  };
}
