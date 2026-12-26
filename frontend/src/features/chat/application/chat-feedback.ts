import type { ActionResult } from "@/shared/result";

export interface FeedbackPorts {
  /** `auth_users.is_operator` resolved against a fresh workspace. */
  operator(): Promise<{ operator: unknown | null; state: string }>;
  operatorError(state: string, purpose: string): string;
  /** Marks every row older than the fixed window; returns how many it hid. */
  archive(): Promise<number>;
}

/** The purpose the operator-error wording carries; it is part of the published refusal. */
export const FEEDBACK_PURPOSE = "archive chat feedback";

/**
 * Hides chat feedback older than the fixed 180-day window. Validation events are neither audit
 * rows nor AI-call telemetry: archiving only sets `archivedAt`, never edits a vote or deletes a
 * row, and the caller has already refused demo mode.
 */
export async function archiveFeedback(ports: FeedbackPorts): Promise<ActionResult<{ hidden: number }>> {
  const resolved = await ports.operator();
  if (!resolved.operator) {
    return { ok: false, error: ports.operatorError(resolved.state, FEEDBACK_PURPOSE) };
  }
  const hidden = await ports.archive();
  return { ok: true, data: { hidden } };
}
