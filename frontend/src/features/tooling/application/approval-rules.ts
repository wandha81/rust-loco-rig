/**
 * Tool approval rules (N4.1 slice 3): the pure checks a human decision must pass, extracted from
 * `infrastructure/orchestrator-approvals.ts`. Time and limits are injected so nothing here reads a
 * clock or a constant from infrastructure. No database, no framework, no `ai/` import.
 */

export type ApprovalTiming = "ok" | "expired" | "ttl-exceeded";

/**
 * Expiry first, then the maximum lifetime, measured from `nowMs`. An approval whose expiry is at or
 * before now is expired; one that lives longer than `maxTtlMs` is refused as too long.
 */
export function approvalTiming(expiresAtMs: number, nowMs: number, maxTtlMs: number): ApprovalTiming {
  if (expiresAtMs <= nowMs) return "expired";
  if (expiresAtMs - nowMs > maxTtlMs) return "ttl-exceeded";
  return "ok";
}

/**
 * The owner-operator may approve its own bot's request (otherwise the sole operator deadlocks);
 * any other approver is refused when it is the requester.
 */
export function isSelfApprovalRefused(input: { requesterAgentId: number | null; approverId: number; approverIsOwner: boolean }): boolean {
  return input.requesterAgentId !== null && input.requesterAgentId === input.approverId && !input.approverIsOwner;
}

/** The decision must name the exact arguments hash that was stored, compared case-insensitively. */
export function argumentsHashMatches(storedHash: string, decidedHash: string): boolean {
  return storedHash === decidedHash.toLowerCase();
}
