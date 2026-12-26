/**
 * Single native tool-call execution for the chat loop (extracted from
 * `chat-loop.ts`): MCP submission through the shared orchestrator plus
 * the provider-payload shaping around it.
 */
import "server-only";
import { isKnownToolSource, type ToolPrincipal } from "@/ai/tools/policy";
import { listTools } from "@/ai/tools/registry";
import { type JsonSchema, type RegisteredToolEntry } from "@/ai/tools/contracts";
import { registerPendingApprovalChat } from "@/features/approvals/server/store-actions";
import { connectInProcessMcpClient, type InProcessMcpClient } from "@/features/tooling/server/mcp-actions";
import {
  MAX_PROVIDER_ROUNDS,
  MAX_TOOL_CALLS_PER_TURN,
  MAX_TOOL_RESULT_BYTES,
  budgetExceededNotice,
  pendingApprovalNotice,
  toolHarnessFlags,
} from "../domain/loop-contract";
import type { ToolLoopOutcome } from "@/features/tooling";

export function resultContent(payload: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(payload);
  } catch {
    text = JSON.stringify({ error: "The tool result could not be serialised." });
  }
  if (typeof text !== "string") text = JSON.stringify({ error: "The tool returned no JSON result." });
  if (Buffer.byteLength(text, "utf8") <= MAX_TOOL_RESULT_BYTES) return text;
  return JSON.stringify({ truncated: true, note: `Result exceeded ${MAX_TOOL_RESULT_BYTES} bytes and was cut.` });
}

function mcpResponsePayload(response: Awaited<ReturnType<InProcessMcpClient["client"]["callTool"]>>): Record<string, unknown> {
  const structured = response.structuredContent;
  if (structured !== null && typeof structured === "object" && !Array.isArray(structured)) {
    return structured as Record<string, unknown>;
  }
  const contentBlocks = Array.isArray(response.content) ? response.content : [];
  const textBlock = contentBlocks
    .map((item) => item !== null && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : {})
    .find((item) => item.type === "text");
  const text = textBlock?.text;
  if (typeof text === "string") {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // The fixed fallback below never forwards arbitrary MCP prose as a successful result.
    }
  }
  return { status: "error", error: "The MCP tool returned an invalid result." };
}

/** Submit one native provider call through the bot's MCP client and the shared orchestrator. */

export async function runOneCall(input: {
  call: { callId: string; name: string; arguments: unknown };
  principal: ToolPrincipal;
  mcp: InProcessMcpClient;
  sessionId: string;
  outcomes: ToolLoopOutcome[];
}): Promise<{ payload: unknown; isError: boolean }> {
  const { call, principal, mcp, sessionId, outcomes } = input;
  const tool = listTools().find((entry) => entry.name === call.name);
  if (!tool) {
    outcomes.push({ name: call.name, status: "denied", error: "That tool is not registered." });
    return { payload: { status: "error", error: "That tool is not registered." }, isError: true };
  }
  if (!isKnownToolSource(principal.source)) {
    return { payload: { status: "error", error: "The caller source is not valid." }, isError: true };
  }
  if (call.arguments === null || typeof call.arguments !== "object" || Array.isArray(call.arguments)) {
    outcomes.push({ name: call.name, status: "failed", error: "Invalid argument: expected a JSON object." });
    return { payload: { status: "error", error: "Invalid argument: expected a JSON object." }, isError: true };
  }
  // Grants only control advertisement. The shared orchestrator decides whether a mutation waits
  // for human approval; this loop never issues or replays a local confirmation token.

  let response: Awaited<ReturnType<InProcessMcpClient["client"]["callTool"]>>;
  try {
    response = await mcp.client.callTool({
      name: call.name,
      arguments: call.arguments as Record<string, unknown>,
    });
  } catch {
    outcomes.push({ name: call.name, status: "failed", error: "The MCP tool request could not be completed." });
    return { payload: { status: "error", error: "The MCP tool request could not be completed." }, isError: true };
  }

  const payload = mcpResponsePayload(response);
  const status = typeof payload.status === "string" ? payload.status : "error";
  const requestId = typeof payload.requestId === "string" ? payload.requestId : undefined;
  if (status === "awaiting_approval") {
    if (requestId && principal.agentId !== null) {
      await registerPendingApprovalChat({ requestId, sessionId, agentId: principal.agentId }).catch(() => null);
    }
    outcomes.push({
      name: call.name,
      status: "awaiting_approval",
      ...(requestId ? { requestId } : {}),
      approvalEmailSent: payload.approvalEmailSent === true,
      approvalTelegramSent: payload.approvalTelegramSent === true,
    });
    return {
      payload: {
        status: "pending_approval",
        ...(requestId ? { requestId } : {}),
        summary: "awaiting operator approval — nothing has run",
      },
      isError: false,
    };
  }

  if (status === "succeeded") {
    outcomes.push({ name: call.name, status: "succeeded", ...(requestId ? { requestId } : {}) });
    return { payload: { status: "succeeded", result: payload.result ?? null }, isError: false };
  }

  const error = typeof payload.error === "string" ? payload.error.slice(0, 300) : `The tool did not finish (${status}).`;
  outcomes.push({
    name: call.name,
    status: status === "denied" ? "denied" : "failed",
    ...(requestId ? { requestId } : {}),
    error,
  });
  return { payload: { status: "error", error }, isError: response.isError === true || status !== "succeeded" };
}

export type { ToolLoopOutcome, RegisteredToolEntry };
