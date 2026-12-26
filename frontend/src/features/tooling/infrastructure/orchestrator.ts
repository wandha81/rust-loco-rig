import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/platform/db/client";
import { TOOL_TERMINAL_STATUSES, type ToolRequestStatus } from "@/ai/tools/contracts";
import { decide, isKnownToolSource } from "@/ai/tools/policy";
import { getToolRequest, getToolRequestByIdempotencyKey, insertToolRequest, toToolExecutionOutcome, transitionToolRequest, type ToolExecutionOutcomeDTO, type ToolExecutionRequestRow } from "./persistence/tool-requests";

import { authorizeOrRefuse, executeRunningRequest, principalName, runTool, validateRequestedTool } from "./orchestrator-execution";
import { REQUEST_ID_PATTERN } from "./orchestrator-approvals";
import type { AuthorizedToolPrincipal, SubmitToolRequestInput, ToolServiceResult } from "./orchestrator-types";
import { toolHarnessEnabled } from "@/platform/config/tool-flags";
import { storedRequestMatches, validateSubmissionEnvelope } from "../application/submission-rules";
import { initialRequestStatus, replayVerdict } from "../application/submission-plan";
export type { AuthorizedToolPrincipal, PendingRevalidation, SubmitToolRequestInput, ToolServiceResult } from "./orchestrator-types";
export { validateRequestedTool } from "./orchestrator-execution";
export { revalidatePendingToolRequest, submitApprovalDecision } from "./orchestrator-approvals";

const POLICY_VERSION = 1;

/**
 * Server-asserted request data. The harness service does not authenticate callers or
 * decide who may claim a principal/source; only pass identity from a trusted ingress.
 */
export async function submitDirectToolRequest(input: Omit<SubmitToolRequestInput, "direct">): Promise<ToolServiceResult> {
  return submitToolRequest({ ...input, direct: true });
}

/** Must be resolved by a trusted server boundary, never copied from client input. */

/** Maps the application replay verdict to the public result shape. Wording and codes are the contract. */
function replayResult(row: ToolExecutionRequestRow, matches: boolean): ToolServiceResult {
  const verdict = replayVerdict(
    { requestId: row.requestId, status: row.status, hasResult: row.resultJson !== null, errorDetail: row.errorDetail },
    matches,
  );
  switch (verdict.kind) {
    case "mismatch":
      return { ok: false, error: "Idempotency key is already used for a different request.", statusCode: 409 };
    case "succeeded":
      return { ok: true, data: { requestId: row.requestId, status: row.status, ...(row.resultJson !== null ? { result: row.resultJson } : {}) } };
    case "awaiting_approval":
      // Replayed from a previous turn (same tool, same arguments): the caller keeps the existing
      // request and must not deliver a second approval notice for it.
      return { ok: true, data: { requestId: row.requestId, status: row.status, requiresApproval: true } };
    case "in-flight":
      return { ok: true, data: { requestId: row.requestId, status: row.status } };
    case "closed":
      return { ok: false, error: verdict.error, requestId: row.requestId, statusCode: verdict.statusCode };
  }
}

export async function submitToolRequest(input: SubmitToolRequestInput): Promise<ToolServiceResult> {
  if (!toolHarnessEnabled()) return { ok: false, error: "Tool harness disabled." };
  const envelopeError = validateSubmissionEnvelope(input, isKnownToolSource);
  if (envelopeError) return { ok: false, error: envelopeError, statusCode: 400 };

  const validated = validateRequestedTool(input.toolName, input.toolVersion, input.arguments);
  if (!validated.ok) return { ok: false, error: validated.error, statusCode: validated.statusCode };
  const { tool, args } = validated;
  const { argumentsHash } = validated;
  const existing = await getToolRequestByIdempotencyKey(input.idempotencyKey).catch(() => null);
  if (existing) return replayResult(existing, storedRequestMatches(existing, input, argumentsHash));

  const principalNameSnapshot = await principalName(input.principal.agentId).catch(() => null);
  if (principalNameSnapshot === null) return { ok: false, error: "The requesting bot is not active.", statusCode: 403 };
  const decision = decide(tool, input.principal, args);
  // Authorization is checked twice: here, so a request that could never succeed never occupies the
  // human queue, and again inside `runTool` immediately before execution. A refusal writes no
  // request row and no event — there is no request id to attach, and no human saw it.
  if (decision.allowed && tool.authorize) {
    const verdict = await authorizeOrRefuse(tool, args, input.principal);
    if (!verdict.ok) return { ok: false, error: verdict.reason, statusCode: 403 };
  }
  const now = new Date();
  const waitsForApproval = decision.requiresApproval && !input.direct;
  const initialStatus: ToolRequestStatus = initialRequestStatus(decision, input.direct === true);
  let request: ToolExecutionRequestRow;
  try {
    request = await insertToolRequest({
      requestId: randomUUID(),
      toolName: tool.name,
      toolVersion: tool.version,
      argumentsJson: args as Record<string, unknown>,
      argumentsHash,
      principalAgentId: input.principal.agentId,
      principalNameSnapshot,
      principalSource: input.principal.source,
      source: input.source,
      idempotencyKey: input.idempotencyKey,
      status: initialStatus,
      policyVersion: POLICY_VERSION,
      ...(decision.allowed ? {} : { errorCategory: "denied" as const, errorDetail: decision.reason }),
      createdAt: now,
      updatedAt: now,
      ...(!decision.allowed ? { completedAt: now } : {}),
    });
  } catch {
    const raced = await getToolRequestByIdempotencyKey(input.idempotencyKey).catch(() => null);
    if (raced) return replayResult(raced, storedRequestMatches(raced, input, argumentsHash));
    return { ok: false, error: "The tool request could not be recorded." };
  }

  if (!decision.allowed) return { ok: false, error: decision.reason, requestId: request.requestId, statusCode: 403 };
  if (waitsForApproval) {
    return { ok: true, data: { requestId: request.requestId, status: "awaiting_approval", requiresApproval: true } };
  }

  const running = await transitionToolRequest({
    requestId: request.requestId,
    expectedStatus: "received",
    toStatus: "running",
    argumentsHash,
    actorId: input.principal.agentId,
    actorNameSnapshot: principalNameSnapshot,
    summary: input.direct
      ? `${tool.name} started directly from the CEO tools console — no approval was requested.`
      : `${tool.name} started.`,
    now: new Date(),
  });
  if (!running) return { ok: false, error: "The tool request could not be started.", requestId: request.requestId, statusCode: 409 };
  request = running;
  return executeRunningRequest(request, tool.name, tool.version, args, input.principal, input.principal.agentId, principalNameSnapshot);
}

/** True when an idempotency key is already taken (by any request, including a finished one). */
export async function idempotencyKeyTaken(key: string): Promise<boolean> {
  return (await getToolRequestByIdempotencyKey(key).catch(() => null)) !== null;
}

export async function getExecutionOutcome(input: {
  requestId: string;
  authorizedPrincipal: AuthorizedToolPrincipal;
}): Promise<ToolExecutionOutcomeDTO | null> {
  if (!toolHarnessEnabled()) return null;
  if (!input || typeof input.requestId !== "string" || !REQUEST_ID_PATTERN.test(input.requestId)) return null;
  const agentId = input.authorizedPrincipal?.agentId;
  if (agentId !== null && (!Number.isSafeInteger(agentId) || agentId < 1)) return null;
  const row = await getToolRequest(input.requestId);
  if (!row || row.principalAgentId !== agentId) return null;
  return toToolExecutionOutcome(row);
}

export function isTerminalToolRequestStatus(status: ToolRequestStatus): boolean {
  return (TOOL_TERMINAL_STATUSES as readonly string[]).includes(status);
}
