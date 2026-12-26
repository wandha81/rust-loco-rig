"use server";

import { z } from "zod";
import { sessionOnly } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import { resumeCostBreaker } from "../application/cost-breaker";
import { promoteCostPosting } from "../application/cost-promotion";
import { costBreakerRepository } from "../infrastructure/cost";
import { costPromotionDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.finance.server.cost-actions");
// Both writes keep their original session-only gates: demo has no human principal, so a
// simulated lens or an unauthenticated demo can never flip the breaker or write the ledger.
const resumeInput = z.transform((raw: { reason?: unknown }) => ({ reason: (raw?.reason ?? "") as string }));
const promotionInput = z.transform((raw: { postingKey?: unknown }) => ({ postingKey: (raw?.postingKey ?? "") as string }));

const resume = defineAction({
  access: sessionOnly("An authenticated staff session is required to resume background work."),
  input: resumeInput,
  invalid: "A reason is required to resume background work.",
  run: ({ reason }, access) => resumeCostBreaker(access.session.username ?? "staff", reason, costBreakerRepository),
  revalidate: [["/audit"]],
  unexpected(error) {
    log.error("resumecostbreakeraction_failed", { error: error });
    return { ok: false, error: "Background work could not be resumed." };
  },
});

const promote = defineAction({
  access: sessionOnly("An authenticated staff session is required to promote a cost posting."),
  input: promotionInput,
  invalid: "That cost posting does not exist.",
  run: ({ postingKey }) => promoteCostPosting({ postingKey }, costPromotionDeps),
  revalidate: [["/finance"], ["/audit"]],
  unexpected(error) {
    log.error("promotecostpostingaction_failed", { error: error });
    return { ok: false, error: "The cost posting could not be promoted." };
  },
});

/** Resume background work by a recorded human decision. No UI surface. */
export async function resumeCostBreakerAction(input: { reason: string }): Promise<ActionResult<{ resumed: boolean }>> {
  return resume(input);
}

/** Promote one agent cost posting into the project ledger. No UI surface. */
export async function promoteCostPostingAction(input: { postingKey: string }): Promise<ActionResult<{ financeEntryId: number }>> {
  return promote(input);
}
