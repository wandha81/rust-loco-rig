import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { normalizeUserAgent, validateUserAgent } from "@/platform/ai/request-shaping";
import { defineAction } from "@/platform/actions/define-action";
import { saveRequestOptions, updateMasterPrompt, type DefaultsRepository } from "../application/defaults";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.server.defaults");
const prompt = z.string().trim().transform(value => value.slice(0, 1600)).pipe(z.string().min(20));
const userAgent = z.transform((input: { defaultUserAgent: string }, ctx) => {
  const value = input?.defaultUserAgent;
  const error = validateUserAgent(value);
  if (!error) return normalizeUserAgent(value ?? "");
  ctx.addIssue({ code: "custom", message: error });
  return z.NEVER;
});

export function defaultsHandlers(access: typeof staffAccess, repo: DefaultsRepository) {
  return {
    updateMasterPrompt: defineAction({
      access, input: prompt, invalid: "Write at least 20 characters so the shared instructions are useful.",
      run: value => updateMasterPrompt(value, repo), revalidate: [["/agents"]],
      unexpected(err) {
        log.error("updatemasterprompt_failed", { error: err });
        return { ok: false, error: "The master prompt could not be saved. Please try again." };
      },
    }),
    saveRequestOptions: defineAction({
      access, input: userAgent,
      invalid({ issues }) {
        const error = issues[0].message;
        return { ok: false, error, fields: { defaultUserAgent: error } };
      },
      run: value => saveRequestOptions(value, repo), revalidate: [["/", "layout"], ["/agents"]],
      unexpected(err) {
        log.error("saverequestoptions_action_failed", { error: err });
        return { ok: false, error: "The request settings could not be saved. Please try again." };
      },
    }),
  };
}
