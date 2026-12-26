export type GateDecision = "approved" | "rejected";

export type GateDecisionResolution =
  | { ok: true; decision: GateDecision; note: string; replay: boolean }
  | { ok: false; reason: "invalid_decision" | "conflicting_pending_decision" };

/** A durable pending decision may be replayed, but never replaced by a different choice. */
export function resolveGateDecision(input: {
  requested: unknown;
  requestedNote?: unknown;
  pending: unknown;
  pendingNote?: unknown;
}): GateDecisionResolution {
  if (input.requested !== "approved" && input.requested !== "rejected") {
    return { ok: false, reason: "invalid_decision" };
  }
  if (input.pending !== null && input.pending !== undefined) {
    if (input.pending !== "approved" && input.pending !== "rejected") {
      return { ok: false, reason: "invalid_decision" };
    }
    if (input.pending !== input.requested) return { ok: false, reason: "conflicting_pending_decision" };
    return {
      ok: true,
      decision: input.pending,
      note: typeof input.pendingNote === "string" ? input.pendingNote.slice(0, 500) : "",
      replay: true,
    };
  }
  return {
    ok: true,
    decision: input.requested,
    note: typeof input.requestedNote === "string" ? input.requestedNote.trim().slice(0, 500) : "",
    replay: false,
  };
}
