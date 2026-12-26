/**
 * Human approval decision use case (N4.1 slice 5). The ordered sequence that used to live in
 * `infrastructure/orchestrator-approvals.ts`: load, approver, requester, timing, arguments hash,
 * token reuse, then approve/reject, revalidate, start and execute.
 *
 * Every read and write goes through `ApprovalDecisionPort`, so the order of side effects is the
 * order written here. The adapter in infrastructure supplies the database, the registry and the
 * policy, and maps the returned verdict to the existing HTTP-facing messages and status codes.
 * Time and limits are injected. This module imports no database, framework, or `ai/` code.
 */
import { approvalTiming, argumentsHashMatches, isSelfApprovalRefused } from "./approval-rules";

export interface ApprovalRequestView {
  requestId: string;
  status: string;
  principalAgentId: number | null;
  argumentsHash: string;
}

export interface ApprovalApprover {
  id: number;
  name: string;
  isOwner: boolean;
}

export interface ApprovalChannelEvidence<S> {
  source: S;
  channelRef?: string;
}

export interface ApprovalDecisionCommand<TClaim, S> {
  requestId: string;
  decision: "approved" | "rejected";
  authenticatedApprover: TClaim;
  tokenHash: string;
  argumentsHashAtDecision: string;
  channelEvidence: ApprovalChannelEvidence<S>;
  expiresAt: Date;
}

export type ApprovalTerminalDecision = "approved" | "rejected" | "expired";

/** Side-effecting operations, each mapping to one existing persistence or policy call. */
export interface ApprovalDecisionPort<TReq extends ApprovalRequestView, TApprover extends ApprovalApprover, TClaim, S, TStarted, TExecuted> {
  loadRequest(requestId: string): Promise<TReq | null>;
  /** Null when the claimed approver is not the single active operator. */
  resolveApprover(claim: TClaim): Promise<TApprover | null>;
  /** False when the requesting bot is retired or missing. */
  isRequesterActive(request: TReq): Promise<boolean>;
  /** Persists the human decision. Null when the compare-and-set lost or the write failed. */
  commitDecision(
    decision: ApprovalTerminalDecision,
    input: { request: TReq; command: ApprovalDecisionCommand<TClaim, S>; approver: TApprover; now: Date },
  ): Promise<TReq | null>;
  /** Records a denial. `recorded: false` carries the status that won the race. */
  recordDenial(request: TReq, approver: TApprover, reason: string): Promise<{ recorded: true } | { recorded: false; currentStatus: string | null }>;
  isTokenUsed(tokenHash: string): Promise<boolean>;
  /** Re-checks the tool, its arguments and the current policy. `ok: false` carries the denial reason. */
  revalidate(request: TReq): Promise<{ ok: true; args: unknown } | { ok: false; reason: string }>;
  startRunning(approved: TReq, approver: TApprover): Promise<TStarted | null>;
  execute(started: TStarted, args: unknown, approver: TApprover): Promise<TExecuted>;
  currentStatus(requestId: string): Promise<string | null>;
}

export type ApprovalVerdict<TExecuted> =
  | { kind: "not-found" }
  | { kind: "not-awaiting"; requestId: string; status: string }
  | { kind: "approver-refused"; requestId: string }
  | { kind: "self-approval-refused"; requestId: string }
  | { kind: "expired"; requestId: string }
  | { kind: "transition-failed"; requestId: string; currentStatus: string | null }
  | { kind: "ttl-exceeded"; requestId: string }
  | { kind: "denied"; requestId: string; reason: string; conflictStatus: string | null }
  | { kind: "token-reused"; requestId: string }
  | { kind: "rejected"; requestId: string; status: string }
  | { kind: "start-failed"; requestId: string }
  | { kind: "executed"; result: TExecuted };

export interface ApprovalDecisionDeps {
  now: () => Date;
  maxTtlMs: number;
}

export async function decideToolApproval<
  TReq extends ApprovalRequestView,
  TApprover extends ApprovalApprover,
  TClaim,
  S,
  TStarted,
  TExecuted,
>(
  port: ApprovalDecisionPort<TReq, TApprover, TClaim, S, TStarted, TExecuted>,
  command: ApprovalDecisionCommand<TClaim, S>,
  deps: ApprovalDecisionDeps,
): Promise<ApprovalVerdict<TExecuted>> {
  const { requestId } = command;
  const request = await port.loadRequest(requestId);
  if (!request) return { kind: "not-found" };
  if (request.status !== "awaiting_approval") {
    return { kind: "not-awaiting", requestId: request.requestId, status: request.status };
  }

  const approver = await port.resolveApprover(command.authenticatedApprover);
  if (!approver) return { kind: "approver-refused", requestId: request.requestId };
  // The owner-CEO may approve its own bot's request (otherwise the sole operator deadlocks);
  // any other approver is refused when it is the requester.
  if (isSelfApprovalRefused({ requesterAgentId: request.principalAgentId, approverId: approver.id, approverIsOwner: approver.isOwner })) {
    return { kind: "self-approval-refused", requestId: request.requestId };
  }
  if (!(await port.isRequesterActive(request))) {
    return denyWith(port, request, approver, "The requesting bot is no longer active.");
  }

  const now = deps.now();
  const timing = approvalTiming(command.expiresAt.getTime(), now.getTime(), deps.maxTtlMs);
  if (timing === "expired") {
    const expired = await port.commitDecision("expired", { request, command, approver, now });
    if (!expired) return { kind: "transition-failed", requestId: request.requestId, currentStatus: await port.currentStatus(request.requestId) };
    return { kind: "expired", requestId: request.requestId };
  }
  if (timing === "ttl-exceeded") return { kind: "ttl-exceeded", requestId: request.requestId };
  if (!argumentsHashMatches(request.argumentsHash, command.argumentsHashAtDecision)) {
    return denyWith(port, request, approver, "Approval does not match the stored arguments.");
  }
  if (await port.isTokenUsed(command.tokenHash)) return { kind: "token-reused", requestId: request.requestId };

  if (command.decision === "rejected") {
    const rejected = await port.commitDecision("rejected", { request, command, approver, now });
    if (!rejected) return { kind: "transition-failed", requestId: request.requestId, currentStatus: await port.currentStatus(request.requestId) };
    return { kind: "rejected", requestId: request.requestId, status: rejected.status };
  }

  const revalidated = await port.revalidate(request);
  if (!revalidated.ok) return denyWith(port, request, approver, revalidated.reason);

  const approved = await port.commitDecision("approved", { request, command, approver, now });
  if (!approved) return { kind: "transition-failed", requestId: request.requestId, currentStatus: await port.currentStatus(request.requestId) };

  const started = await port.startRunning(approved, approver);
  if (!started) return { kind: "start-failed", requestId: approved.requestId };
  return { kind: "executed", result: await port.execute(started, revalidated.args, approver) };
}

async function denyWith<TReq extends ApprovalRequestView, TApprover extends ApprovalApprover, TClaim, S, TStarted, TExecuted>(
  port: ApprovalDecisionPort<TReq, TApprover, TClaim, S, TStarted, TExecuted>,
  request: TReq,
  approver: TApprover,
  reason: string,
): Promise<ApprovalVerdict<TExecuted>> {
  const outcome = await port.recordDenial(request, approver, reason);
  if (outcome.recorded) return { kind: "denied", requestId: request.requestId, reason, conflictStatus: null };
  return { kind: "denied", requestId: request.requestId, reason, conflictStatus: outcome.currentStatus ?? "unknown" };
}
