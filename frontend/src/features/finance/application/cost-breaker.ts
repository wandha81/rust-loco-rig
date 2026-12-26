import type { ActionResult } from "@/shared/result";

export type BreakerResume = { ok: true; resumed: boolean } | { ok: false; code: string };

export interface CostBreakerDeps {
  /** Records the human decision and flips the existing 3C control. */
  record(input: { actor: string; reason: string }): Promise<BreakerResume>;
}

export const RESUME_REASON_REFUSAL = "A reason is required to resume background work.";

/**
 * Background work is resumed only by a recorded human decision: the reason and the session
 * actor are appended to the audit trail before the control changes. The actor is supplied by
 * the caller from the authenticated session, never from the request body.
 */
export async function resumeCostBreaker(
  actor: string,
  reason: string,
  deps: CostBreakerDeps,
): Promise<ActionResult<{ resumed: boolean }>> {
  const result = await deps.record({ actor, reason });
  if (!result.ok) return { ok: false, error: RESUME_REASON_REFUSAL };
  return { ok: true, data: { resumed: result.resumed } };
}
