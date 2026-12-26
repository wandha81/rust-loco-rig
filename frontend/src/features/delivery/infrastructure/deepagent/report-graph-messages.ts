/**
 * Report-graph message sanitization (extracted from `report-graph.ts`):
 * tool-message shaping so child outputs can never smuggle raw dumps,
 * approvals, or cross-run payloads into the coordinator transcript.
 */
import "server-only";
import "server-only";
import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { Command, isCommand } from "@langchain/langgraph";
import {parseDelegationFindings} from "@/features/delegation/server/contract-actions";
import { type DeepAgentRunBinding } from "@/features/delegation/server/deepagent-actions";

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

export function sameRunBinding(left: DeepAgentRunBinding, right: DeepAgentRunBinding): boolean {
  return left.runId === right.runId
    && left.threadId === right.threadId
    && left.projectId === right.projectId
    && left.principalUserId === right.principalUserId
    && left.principalAgentId === right.principalAgentId
    && left.ctoAgentId === right.ctoAgentId
    && left.agentId === right.agentId
    && left.parentRunId === right.parentRunId
    && left.asyncTaskId === right.asyncTaskId;
}

export function textOf(message: AIMessage): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content.flatMap((block) => {
    const record = asRecord(block);
    return record?.type === "text" && typeof record.text === "string" ? [record.text] : [];
  }).join("\n");
}

export function safeToolMessage(message: ToolMessage, expectedCallId: string): ToolMessage {
  if (message.tool_call_id !== expectedCallId || message.name !== "task" || message.status === "error" || typeof message.content !== "string") {
    return new ToolMessage({
      content: FINDINGS_REFUSED,
      tool_call_id: expectedCallId,
      name: "task",
      status: "error",
    });
  }
  if (Buffer.byteLength(message.content, "utf8") > 65_536) {
    return new ToolMessage({ content: FINDINGS_REFUSED, tool_call_id: expectedCallId, name: "task", status: "error" });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(message.content) as unknown;
  } catch {
    return new ToolMessage({ content: FINDINGS_REFUSED, tool_call_id: expectedCallId, name: "task", status: "error" });
  }
  const parsed = parseDelegationFindings(raw);
  if (!parsed.ok) {
    return new ToolMessage({ content: FINDINGS_REFUSED, tool_call_id: expectedCallId, name: "task", status: "error" });
  }
  return new ToolMessage({
    content: JSON.stringify({ status: "completed", ...parsed.value, truncated: parsed.truncated }),
    tool_call_id: expectedCallId,
    name: "task",
    status: "success",
  });
}

export function refusalCommand(callId: string): Command {
  return new Command({
    update: {
      messages: [new ToolMessage({
        content: FINDINGS_REFUSED,
        tool_call_id: callId,
        name: "task",
        status: "error",
      })],
    },
  });
}

/** Keep only a validated task result in the parent state; no raw child messages cross back. */

export function sanitizeTaskOutput(output: ToolMessage | Command, callId: string): ToolMessage | Command {
  if (ToolMessage.isInstance(output)) return safeToolMessage(output, callId);
  if (!isCommand(output)) throw new Error("The DeepAgents task middleware returned an unsupported result.");
  const update = asRecord(output.update);
  const messages = update && Array.isArray(update.messages) ? update.messages : null;
  if (!messages || messages.length !== 1 || !ToolMessage.isInstance(messages[0])) return refusalCommand(callId);
  const sanitized = safeToolMessage(messages[0], callId);
  // The locked DeepAgents task tool emits only a messages update. Rebuild that bounded shape
  // instead of forwarding child graph state, task metadata, or arbitrary extra channels.
  return new Command({ update: { messages: [sanitized] } });
}

export function successfulTaskOutput(output: ToolMessage | Command): boolean {
  if (ToolMessage.isInstance(output)) return output.status === "success";
  if (!isCommand(output)) return false;
  const update = asRecord(output.update);
  const messages = update && Array.isArray(update.messages) ? update.messages : null;
  return Boolean(messages?.length === 1
    && ToolMessage.isInstance(messages[0])
    && messages[0].status === "success");
}

export const FINDINGS_REFUSED = JSON.stringify({
  status: "findings_refused",
  findings: [],
  risks: [],
  evidence: [],
});
