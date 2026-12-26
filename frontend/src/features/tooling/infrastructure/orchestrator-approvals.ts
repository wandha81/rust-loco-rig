/**
 * Tool approval decisions (extracted from `orchestrator.ts`): pending
 * revalidation and the per-request decision lock/transition flow.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { canonicalJson, sha256Hex, TOOL_TERMINAL_STATUSES, type ToolErrorCategory, type RegisteredToolEntry, type ToolRequestStatus, type ToolSource } from "@/ai/tools/contracts";
import { decideToolApproval, type ApprovalDecisionPort, type ApprovalVerdict } from "../application/approval-decision";
import { TOOL_APPROVAL_MAX_TTL_MS, validateToolApprovalInput, resolveActiveToolApprover, commitApprovalTransition, type AuthenticatedToolApprover, type ResolvedToolApprover, type ToolApprovalDecisionInput } from "./tool-approval-store";
import { getTool, TOOLS } from "@/ai/tools/registry";
import { decide, isKnownToolSource, type ToolPrincipal } from "@/ai/tools/policy";
import { getToolRequest, getToolRequestByIdempotencyKey, insertToolRequest, toToolExecutionOutcome, transitionToolRequest, type ToolExecutionOutcomeDTO, type ToolExecutionRequestRow } from "./persistence/tool-requests";
import { executeRunningRequest, principalName, validateRequestedTool } from "./orchestrator-execution";
import type { PendingRevalidation, ToolServiceResult } from "./orchestrator-types";
import { toolHarnessEnabled } from "@/platform/config/tool-flags";

export const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const approvalDecisionTails = new Map<string, Promise<void>>();

export async function revalidatePendingToolRequest(
  row: ToolExecutionRequestRow,
): Promise<PendingRevalidation> {
  if (row.status !== "awaiting_approval") {
    return { ok: false, error: `Request already resolved — current state: ${row.status}`, denied: false };
  }
  const validated = validateRequestedTool(row.toolName, row.toolVersion, row.argumentsJson);
  if (!validated.ok) return { ok: false, error: validated.error, denied: true };
  if (validated.argumentsHash !== row.argumentsHash) {
    return { ok: false, error: "Stored tool arguments no longer match their request hash.", denied: true };
  }
  const principal: ToolPrincipal = { agentId: row.principalAgentId, source: row.principalSource };
  const policy = decide(validated.tool, principal, validated.args);
  if (!policy.allowed || !policy.requiresApproval) {
    return { ok: false, error: policy.reason || "Current tool policy no longer allows this request.", denied: true };
  }
  return { ok: true, tool: validated.tool, args: validated.args, argumentsHash: validated.argumentsHash, principal };
}

async function withApprovalDecisionLock<T>(requestId: string, action: () => Promise<T>): Promise<T> {
  const previous = approvalDecisionTails.get(requestId);
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  approvalDecisionTails.set(requestId, current);
  if (previous) await previous;
  try {
    return await action();
  } finally {
    release();
    if (approvalDecisionTails.get(requestId) === current) approvalDecisionTails.delete(requestId);
  }
}

type ApprovalStarted = { approved: ToolExecutionRequestRow; running: ToolExecutionRequestRow };

/** Persistence, registry and policy adapter for the approval use case (N4.1 slice 5). */
const approvalPort: ApprovalDecisionPort<
  ToolExecutionRequestRow,
  ResolvedToolApprover,
  AuthenticatedToolApprover,
  ToolSource,
  ApprovalStarted,
  ToolServiceResult
> = {
  loadRequest: (requestId) => getToolRequest(requestId),
  resolveApprover: (claim) => resolveActiveToolApprover(claim),
  isRequesterActive: async (request) => (await principalName(request.principalAgentId).catch(() => null)) !== null,
  commitDecision: (decision, { request, command, approver, now }) =>
    commitApprovalTransition({
      request,
      decision,
      toStatus: decision,
      tokenHash: command.tokenHash,
      argumentsHashAtDecision: command.argumentsHashAtDecision,
      approver,
      channelEvidence: command.channelEvidence,
      expiresAt: command.expiresAt,
      now,
    }).catch(() => null),
  recordDenial: async (request, approver, reason) => {
    const now = new Date();
    const row = await transitionToolRequest({
      requestId: request.requestId,
      expectedStatus: "awaiting_approval",
      toStatus: "denied",
      argumentsHash: request.argumentsHash,
      actorId: approver.id,
      actorNameSnapshot: approver.name,
      summary: `${request.toolName} approval denied.`,
      now,
      resultJson: null,
      errorCategory: "denied",
      errorDetail: reason,
      completedAt: now,
    });
    if (row) return { recorded: true };
    const current = await getToolRequest(request.requestId);
    return { recorded: false, currentStatus: current?.status ?? null };
  },
  isTokenUsed: async (tokenHash) => {
    const used = await db
      .select({ id: s.toolApprovals.id })
      .from(s.toolApprovals)
      .where(eq(s.toolApprovals.tokenHash, tokenHash.toLowerCase()))
      .limit(1);
    return used.length > 0;
  },
  revalidate: (request) => {
    // Registry, hash and current policy are re-read from the stored row (N4.1 slice 5 adapter).
    const tool = getTool(request.toolName, request.toolVersion);
    if (!tool) return Promise.resolve({ ok: false, reason: "Tool version not found; approval was denied." });
    let args: unknown;
    try {
      args = tool.parseInput(request.argumentsJson);
    } catch {
      return Promise.resolve({ ok: false, reason: "Stored tool arguments could not be revalidated." });
    }
    if (sha256Hex(canonicalJson(args)) !== request.argumentsHash) {
      return Promise.resolve({ ok: false, reason: "Stored tool arguments no longer match their request hash." });
    }
    const principal: ToolPrincipal = { agentId: request.principalAgentId, source: request.principalSource };
    const policy = decide(tool, principal, args);
    if (!policy.allowed || !policy.requiresApproval) {
      return Promise.resolve({ ok: false, reason: policy.reason || "Current tool policy no longer allows this approval." });
    }
    return Promise.resolve({ ok: true, args });
  },
  startRunning: async (approved, approver) => {
    const running = await transitionToolRequest({
      requestId: approved.requestId,
      expectedStatus: "approved",
      toStatus: "running",
      argumentsHash: approved.argumentsHash,
      actorId: approver.id,
      actorNameSnapshot: approver.name,
      summary: `${approved.toolName} execution started after approval.`,
      now: new Date(),
    });
    return running ? { approved, running } : null;
  },
  execute: ({ approved, running }, args, approver) => {
    const principal: ToolPrincipal = { agentId: approved.principalAgentId, source: approved.principalSource };
    return executeRunningRequest(running, approved.toolName, approved.toolVersion, args, principal, approver.id, approver.name);
  },
  currentStatus: (requestId) => getToolRequest(requestId).then((row) => row?.status ?? null, () => null),
};

/** Maps each use-case verdict to the existing messages and status codes (unchanged contract). */
function approvalVerdictResult(verdict: ApprovalVerdict<ToolServiceResult>): ToolServiceResult {
  switch (verdict.kind) {
    case "not-found":
      return { ok: false, error: "Tool request not found.", statusCode: 404 };
    case "not-awaiting":
      return { ok: false, error: `Request already resolved — current state: ${verdict.status}`, requestId: verdict.requestId, statusCode: 409 };
    case "approver-refused":
      return { ok: false, error: "Only the active workspace owner-operator may approve tool requests.", requestId: verdict.requestId, statusCode: 403 };
    case "self-approval-refused":
      return { ok: false, error: "A requester cannot approve its own tool request.", requestId: verdict.requestId, statusCode: 403 };
    case "expired":
      return { ok: false, error: "Approval expired.", requestId: verdict.requestId, statusCode: 410 };
    case "transition-failed":
      if (verdict.currentStatus !== null && verdict.currentStatus !== "awaiting_approval") {
        return { ok: false, error: `Request already resolved — current state: ${verdict.currentStatus}`, requestId: verdict.requestId, statusCode: 409 };
      }
      return { ok: false, error: "Approval could not be recorded safely. Please retry.", requestId: verdict.requestId, statusCode: 409 };
    case "ttl-exceeded":
      return { ok: false, error: "Approval expiry exceeds the 24-hour limit.", requestId: verdict.requestId, statusCode: 400 };
    case "denied":
      if (verdict.conflictStatus !== null) {
        return { ok: false, error: `Request already resolved — current state: ${verdict.conflictStatus}`, requestId: verdict.requestId, statusCode: 409 };
      }
      return { ok: false, error: verdict.reason, requestId: verdict.requestId, statusCode: 403 };
    case "token-reused":
      return { ok: false, error: "Approval token has already been used.", requestId: verdict.requestId, statusCode: 409 };
    case "rejected":
      return { ok: true, data: { requestId: verdict.requestId, status: verdict.status as ToolRequestStatus } };
    case "start-failed":
      return { ok: false, error: "The approved request could not be started.", requestId: verdict.requestId, statusCode: 409 };
    case "executed":
      return verdict.result;
  }
}

async function submitApprovalDecisionLocked(input: ToolApprovalDecisionInput): Promise<ToolServiceResult> {
  const inputError = validateToolApprovalInput(input);
  if (inputError) return { ok: false, error: inputError, statusCode: 400 };
  const verdict = await decideToolApproval(approvalPort, input, {
    now: () => new Date(),
    maxTtlMs: TOOL_APPROVAL_MAX_TTL_MS,
  });
  return approvalVerdictResult(verdict);
}

/** Process-local serialization complements the persistent compare-and-set for same-request races. */

export async function submitApprovalDecision(input: ToolApprovalDecisionInput): Promise<ToolServiceResult> {
  if (!toolHarnessEnabled()) return { ok: false, error: "Tool harness disabled." };
  if (!input || typeof input.requestId !== "string" || !REQUEST_ID_PATTERN.test(input.requestId)) {
    return { ok: false, error: "Request id is invalid.", statusCode: 400 };
  }
  return withApprovalDecisionLock(input.requestId, () => submitApprovalDecisionLocked(input));
}

/** The service trusts the supplied principal claim; authenticate and resolve it before calling. */
