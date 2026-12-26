/**
 * Tool execution core (extracted from `orchestrator.ts`): validation,
 * authorization, running-request execution, and denial marking. Lower
 * layer of the orchestrator DAG — approvals and submission build on it.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { canonicalJson, sha256Hex, TOOL_TERMINAL_STATUSES, type ToolErrorCategory, type RegisteredToolEntry, type ToolRequestStatus, type ToolSource } from "@/ai/tools/contracts";
import { boundToolServices } from "./service-bindings";
import { getTool, TOOLS } from "@/ai/tools/registry";
import { resolveToolspaceRoot } from "./workspace-root";
import { decide, isKnownToolSource, type ToolPrincipal } from "@/ai/tools/policy";
import { ToolExecutionError, safeExecutionFailure } from "../domain/errors";
import { getToolRequestByIdempotencyKey, insertToolRequest, toToolExecutionOutcome, transitionToolRequest, type ToolExecutionOutcomeDTO, type ToolExecutionRequestRow } from "./persistence/tool-requests";
import type { ToolServiceResult } from "./orchestrator-types";
import { resultRejection, terminalOutcome } from "../application/execution-rules";
import { runWithDeadline } from "../application/execution-deadline";

export async function principalName(agentId: number | null): Promise<string | null> {
  if (agentId === null) return "System";
  const [agent] = await db
    .select({ name: s.agents.name, isRetired: s.agents.isRetired })
    .from(s.agents)
    .where(eq(s.agents.id, agentId))
    .limit(1);
  if (!agent || agent.isRetired) return null;
  return agent.name.trim().slice(0, 120) || "Agent";
}

export function toolContext(request: ToolExecutionRequestRow, principal: ToolPrincipal, signal: AbortSignal) {
  return {
    principal,
    requestId: request.requestId,
    correlationId: request.requestId,
    toolRoot: resolveToolspaceRoot(),
    signal,
    services: boundToolServices,
  };
}

const runtimeTimers = {
  set: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export async function runTool(
  request: ToolExecutionRequestRow,
  toolName: string,
  toolVersion: number,
  args: unknown,
  principal: ToolPrincipal,
): Promise<{ result?: unknown; failure?: { category: ToolErrorCategory; detail: string } }> {
  const tool = getTool(toolName, toolVersion);
  if (!tool) return { failure: { category: "denied", detail: "Tool version not found." } };
  // Re-check authorization immediately before execution: participation or rank may have changed
  // while the request was waiting for a human.
  const verdict = await authorizeOrRefuse(tool, args, principal);
  if (!verdict.ok) return { failure: { category: "denied", detail: verdict.reason } };
  try {
    const value = await runWithDeadline(
      (signal) => tool.execute(args, toolContext(request, principal, signal)),
      {
        timeoutMs: tool.timeoutMs,
        timers: runtimeTimers,
        onTimeout: () => new ToolExecutionError("timeout", "The tool exceeded its execution time limit."),
      },
    );
    // Serialization stays inside this error boundary: a cyclic value throws here and becomes "internal".
    const serialized = JSON.stringify(value) as string | undefined;
    const rejection = resultRejection(serialized, typeof serialized === "string" ? Buffer.byteLength(serialized, "utf8") : 0, tool.maxResultBytes);
    if (rejection) return { failure: rejection };
    return { result: JSON.parse(serialized as string) as unknown };
  } catch (error) {
    return { failure: safeExecutionFailure(error) };
  }
}

export async function executeRunningRequest(
  request: ToolExecutionRequestRow,
  toolName: string,
  toolVersion: number,
  args: unknown,
  principal: ToolPrincipal,
  actorId: number | null,
  actorNameSnapshot: string,
): Promise<ToolServiceResult> {
  const execution = await runTool(request, toolName, toolVersion, args, principal);
  const now = new Date();
  if (execution.failure) {
    const failed = await transitionToolRequest({
      requestId: request.requestId,
      expectedStatus: "running",
      toStatus: "failed",
      argumentsHash: request.argumentsHash,
      actorId,
      actorNameSnapshot,
      summary: `${toolName} failed (${execution.failure.category}).`,
      now,
      resultJson: null,
      errorCategory: execution.failure.category,
      errorDetail: execution.failure.detail,
      completedAt: now,
    });
    if (!failed) return { ok: false, error: "The request changed while the tool was running.", requestId: request.requestId, statusCode: 409 };
    const outcome = terminalOutcome(execution.failure);
    return { ok: false, error: execution.failure.detail, requestId: request.requestId, statusCode: outcome.kind === "failed" ? outcome.statusCode : 400 };
  }
  const succeeded = await transitionToolRequest({
    requestId: request.requestId,
    expectedStatus: "running",
    toStatus: "succeeded",
    argumentsHash: request.argumentsHash,
    actorId,
    actorNameSnapshot,
    summary: `${toolName} completed successfully.`,
    now,
    resultJson: execution.result,
    errorCategory: null,
    errorDetail: null,
    completedAt: now,
  });
  if (!succeeded) return { ok: false, error: "The request changed while the tool was running.", requestId: request.requestId, statusCode: 409 };
  return { ok: true, data: { requestId: succeeded.requestId, status: succeeded.status, result: execution.result } };
}

/**
 * Resolve a registered tool and re-validate its arguments on the server.
 *
 * `parseInput` is authoritative even when a provider already accepted the advertised schema, and
 * it is re-run at approval time so a stored payload cannot drift from the request's hash.
 */

export function validateRequestedTool(toolName: string, toolVersion: number, rawArguments: unknown):
  | { ok: true; tool: RegisteredToolEntry; args: unknown; argumentsHash: string }
  | { ok: false; error: string; statusCode: 400 | 403 | 404 | 409 } {
  if (isExcludedResourceRequest(toolName, rawArguments)) {
    return { ok: false, error: "Resource denied.", statusCode: 403 };
  }
  const toolByName = TOOLS.find((entry) => entry.name === toolName);
  if (!toolByName) return { ok: false, error: "Tool not found.", statusCode: 404 };
  const tool = getTool(toolName, toolVersion);
  if (!tool) return { ok: false, error: "Tool version not found.", statusCode: 409 };

  let args: unknown;
  try {
    args = tool.parseInput(rawArguments);
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("Invalid argument")
      ? error.message.slice(0, 500)
      : "Invalid argument: request could not be validated.";
    return { ok: false, error: message, statusCode: 400 };
  }
  let canonical: string;
  try {
    canonical = canonicalJson(args);
  } catch {
    return { ok: false, error: "Invalid argument: request could not be canonicalised.", statusCode: 400 };
  }
  return { ok: true, tool, args, argumentsHash: sha256Hex(canonical) };
}

/**
 * Run a tool's optional authorization predicate. It is read-only, so a failure to answer is a
 * refusal rather than an execution.
 */

export async function authorizeOrRefuse(
  tool: RegisteredToolEntry,
  args: unknown,
  principal: ToolPrincipal,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!tool.authorize) return { ok: true };
  try {
    return await tool.authorize(args, principal);
  } catch {
    return { ok: false, reason: "The requesting bot is not allowed to run this tool." };
  }
}

const DENIED_DATABASE_RESOURCES = new Set([
  "auth_users",
  "auth_sessions",
  "ai_models",
  "approval_requests",
  "remote_execution_jobs",
  "notification_log",
  "notifications",
  "audit_runs",
  "audit_archive_marks",
  "ai_calls",
  "tool_execution_requests",
  "tool_approvals",
  "tool_execution_events",
]);

function isExcludedResourceRequest(toolName: string, args: unknown): boolean {
  const parts = toolName.split(".");
  if (parts[0] === "db" && parts.length >= 3 && DENIED_DATABASE_RESOURCES.has(parts[1])) return true;
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  if (!Object.prototype.hasOwnProperty.call(args, "resource")) return false;
  const resource = (args as Record<string, unknown>).resource;
  return typeof resource === "string" && DENIED_DATABASE_RESOURCES.has(resource);
}
