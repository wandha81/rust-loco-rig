/**
 * Tool submission planning (N4.1 slice 3): the pure decisions a submission makes once the
 * envelope is valid and the policy has been evaluated. No database, no framework, no `ai/` import.
 * The infrastructure orchestrator performs the reads and writes; these functions only decide.
 */

/** The initial status of a newly recorded request, from the policy decision and the caller kind. */
export type InitialRequestStatus = "denied" | "awaiting_approval" | "received";

export function initialRequestStatus(policy: { allowed: boolean; requiresApproval: boolean }, direct: boolean): InitialRequestStatus {
  if (!policy.allowed) return "denied";
  return policy.requiresApproval && !direct ? "awaiting_approval" : "received";
}

/** The stored request as a replay sees it: only the fields the replay decision reads. */
export interface StoredRequestView {
  readonly requestId: string;
  readonly status: string;
  readonly hasResult: boolean;
  readonly errorDetail: string | null;
}

/**
 * What an idempotent replay answers. `mismatch` means the key was reused for a different request;
 * `in-flight` is a request that has not finished; `closed` is a finished request that did not succeed.
 */
export type ReplayVerdict =
  | { readonly kind: "mismatch" }
  | { readonly kind: "succeeded"; readonly requestId: string }
  | { readonly kind: "awaiting_approval"; readonly requestId: string }
  | { readonly kind: "in-flight"; readonly requestId: string; readonly status: "received" | "approved" | "running" }
  | { readonly kind: "closed"; readonly requestId: string; readonly error: string; readonly statusCode: 409 | 410 };

export function replayVerdict(row: StoredRequestView, matches: boolean): ReplayVerdict {
  if (!matches) return { kind: "mismatch" };
  if (row.status === "succeeded") return { kind: "succeeded", requestId: row.requestId };
  if (row.status === "awaiting_approval") return { kind: "awaiting_approval", requestId: row.requestId };
  if (row.status === "received" || row.status === "approved" || row.status === "running") {
    return { kind: "in-flight", requestId: row.requestId, status: row.status };
  }
  return {
    kind: "closed",
    requestId: row.requestId,
    error: row.errorDetail ?? `This request is already ${row.status}.`,
    statusCode: row.status === "expired" ? 410 : 409,
  };
}
