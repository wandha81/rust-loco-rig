import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { deepagentContinuations } from "@/platform/db/schema/index";
import { getToolRequest } from "@/features/tooling/server/persistence-actions";
import { enqueueContinuation, processContinuationById } from "@/features/delegation/server/deepagent-actions";
import { isDeepAgentCoreEnabled } from "@/features/delegation/server/deepagent-actions";

export interface PendingApprovalChat {
  requestId: string;
  sessionId: string;
  agentId: number;
  threadId?: string;
  runId?: string;
  principalId?: string;
  toolName?: string;
  argumentHash?: string;
}

/**
 * Durably registers a pending chat approval continuation in `deepagent_continuations`
 * (`status = "awaiting_approval"`). When `commitApprovalTransition` commits the human decision,
 * the same DB transaction transitions this record to `"queued"` so a process restart cannot
 * lose the pending chat resume.
 */
export async function registerPendingApprovalChat(entry: PendingApprovalChat): Promise<string | null> {
  const row = await getToolRequest(entry.requestId).catch(() => null);
  const toolName = entry.toolName ?? row?.toolName;
  const argumentHash = entry.argumentHash ?? row?.argumentsHash;
  const principalId = entry.principalId ?? (row?.principalAgentId != null ? String(row.principalAgentId) : String(entry.agentId));
  if (!toolName || !argumentHash) return null;

  return enqueueContinuation({
    threadId: entry.threadId ?? `chat:${entry.sessionId}`,
    runId: entry.runId ?? `approval-run:${entry.requestId}`,
    sessionId: entry.sessionId,
    agentId: entry.agentId,
    toolRequestId: entry.requestId,
    principalId,
    toolName,
    argumentHash,
    idempotencyKey: `approval:${entry.requestId}`,
    status: "awaiting_approval",
  });
}

export function formatResultForChat(
  toolName: string,
  status: string,
  resultJson: unknown,
  errorDetail: string | null,
): string {
  if (status !== "succeeded" || resultJson == null) {
    return `Approved \`${toolName}\` finished with status \`${status}\`${errorDetail ? `: ${errorDetail}` : "."}`;
  }

  let parsed: Record<string, unknown> | null = null;
  if (typeof resultJson === "string") {
    try {
      parsed = JSON.parse(resultJson) as Record<string, unknown>;
    } catch {
      return `Approved \`${toolName}\` succeeded:\n\n${resultJson.slice(0, 1500)}`;
    }
  } else if (typeof resultJson === "object" && !Array.isArray(resultJson)) {
    parsed = resultJson as Record<string, unknown>;
  }

  if (parsed && typeof parsed.stdout === "string") {
    const out = parsed.stdout.trim() || "(no stdout)";
    const err = typeof parsed.stderr === "string" && parsed.stderr.trim() ? `\n\nstderr:\n${parsed.stderr.trim().slice(0, 500)}` : "";
    return `Approved \`${toolName}\` completed (exit ${parsed.exitCode ?? 0}):\n\n\`\`\`\n${out.slice(0, 2000)}\n\`\`\`${err}`;
  }

  if (parsed && typeof parsed.url === "string" && typeof parsed.artifactId === "string") {
    return `Approved \`${toolName}\` generated artifact: ${parsed.url}`;
  }

  if (parsed && typeof parsed.text === "string") {
    return `Approved \`${toolName}\` (${parsed.status ?? "ok"}):\n\n${parsed.text.slice(0, 2000)}`;
  }

  if (parsed && typeof parsed.body === "string") {
    return `Approved \`${toolName}\` (HTTP ${parsed.status ?? "ok"}):\n\n\`\`\`\n${parsed.body.slice(0, 2000)}\n\`\`\``;
  }

  return `Approved \`${toolName}\` succeeded:\n\n\`\`\`json\n${JSON.stringify(parsed, null, 2).slice(0, 2000)}\n\`\`\``;
}

/**
 * Resumes chat durably from the `deepagent_continuations` outbox for `requestId`.
 * Never relies on process-local memory and never re-executes the approved tool.
 */
export async function resumeApprovalInChat(requestId: string): Promise<boolean> {
  const [continuation] = await db
    .select()
    .from(deepagentContinuations)
    .where(eq(deepagentContinuations.toolRequestId, requestId))
    .limit(1);

  if (!continuation) return false;

  const row = await getToolRequest(requestId).catch(() => null);
  if (!row) return false;

  const result = await processContinuationById(
    continuation.id,
    "approval-chat-resume",
    continuation.principalId,
    isDeepAgentCoreEnabled()
      ? undefined
      : {
          resumeGraph: async () => ({
            sessionId: continuation.sessionId,
            agentId: continuation.agentId,
            principalId: continuation.principalId,
            userMessage: "",
            assistantReply: formatResultForChat(row.toolName, row.status, row.resultJson, row.errorDetail),
            todos: [],
            pendingApproval: null,
          }),
        },
  );

  return result.ok && result.status === "completed";
}
