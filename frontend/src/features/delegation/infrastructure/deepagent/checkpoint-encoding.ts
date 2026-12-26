import "server-only";
import { writesSortKey } from "@langchain/langgraph-checkpoint";
import type { DeepAgentRunBinding } from "./run-bindings";

/**
 * Checkpoint row encoding helpers shared by the LibSQL saver and the
 * owner-bound wrapper (extracted from `checkpoint-saver.ts`).
 */

export const MAX_CHECKPOINT_BYTES = 1024 * 1024; // 1 MiB

export function compareWriteRows(
  a: { taskId: string; idx: number },
  b: { taskId: string; idx: number },
): number {
  const ka = writesSortKey("", a.taskId, a.idx);
  const kb = writesSortKey("", b.taskId, b.idx);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    const va = ka[i] ?? "";
    const vb = kb[i] ?? "";
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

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

export function encodeTyped(type: string, bytes: Uint8Array): string {
  return JSON.stringify({ type, data: Buffer.from(bytes).toString("base64") });
}

export function decodeTyped(raw: string): { type: string; bytes: Uint8Array } {
  const parsed = JSON.parse(raw) as { type: string; data: string };
  return { type: parsed.type, bytes: new Uint8Array(Buffer.from(parsed.data, "base64")) };
}

