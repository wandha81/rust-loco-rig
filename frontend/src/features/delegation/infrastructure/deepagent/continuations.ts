import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, lte, or } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, chatMessages, deepagentContinuations } from "@/platform/db/schema/index";
import { canonicalJson, sha256Hex } from "@/ai/tools/contracts";
import { getToolRequest } from "@/features/tooling/server/persistence-actions";
import { decide, type ToolPrincipal } from "@/ai/tools/policy";
import { getTool } from "@/ai/tools/registry";
import { maybeOffloadToolOutput } from "./offload";
import { resumeDurableChatGraph } from "./graph";
import { clampLeaseMs, TERMINAL_TOOL_STATUSES } from "./continuation-queue";

export interface ProcessContinuationResult {
  ok: boolean;
  status: "completed" | "dead_letter" | "noop" | "rejected" | "fenced";
  reason?: string;
}

export interface ProcessContinuationOptions {
  nowMs?: number;
  leaseMs?: number;
  expectedThreadId?: string;
  /** Test seam to inject a custom graph resume or simulate a crash after delivery. */
  resumeGraph?: typeof resumeDurableChatGraph;
  afterDeliveryHook?: () => Promise<void> | void;
}

async function failClosedDeadLetter(
  continuationId: string,
  leaseToken: string,
  reason: string,
): Promise<ProcessContinuationResult> {
  await db
    .update(deepagentContinuations)
    .set({
      status: "dead_letter",
      workerId: null,
      leaseToken: null,
      claimExpiresAt: null,
      errorDetail: reason,
    })
    .where(
      and(
        eq(deepagentContinuations.id, continuationId),
        eq(deepagentContinuations.status, "running"),
        eq(deepagentContinuations.leaseToken, leaseToken),
      ),
    );
  return { ok: false, status: "rejected", reason };
}

export async function processContinuationById(
  continuationId: string,
  workerId: string,
  expectedPrincipalId?: string,
  opts?: ProcessContinuationOptions,
): Promise<ProcessContinuationResult> {
  const nowMs = typeof opts?.nowMs === "number" && Number.isSafeInteger(opts.nowMs) ? opts.nowMs : Date.now();
  const leaseMs = clampLeaseMs(opts?.leaseMs);
  const leaseToken = randomUUID();
  const claimExpiresAt = nowMs + leaseMs;

  // First check if the row is a stale running claim that has already exhausted retries.
  const [existing] = await db
    .select()
    .from(deepagentContinuations)
    .where(eq(deepagentContinuations.id, continuationId))
    .limit(1);

  if (!existing) {
    return { ok: true, status: "noop", reason: "not_found" };
  }

  if (existing.status === "completed" || existing.status === "dead_letter" || existing.status === "awaiting_approval") {
    return { ok: true, status: "noop", reason: "already_claimed_or_completed" };
  }

  const isStaleRunning = existing.status === "running"
    && existing.claimExpiresAt !== null
    && existing.claimExpiresAt <= nowMs;

  if (existing.status === "running" && !isStaleRunning) {
    return { ok: true, status: "noop", reason: "already_claimed_or_completed" };
  }

  if (isStaleRunning && existing.retryCount + 1 >= existing.maxRetries) {
    const escalated = await db
      .update(deepagentContinuations)
      .set({
        status: "dead_letter",
        retryCount: existing.retryCount + 1,
        workerId: null,
        leaseToken: null,
        claimExpiresAt: null,
        errorDetail: "exhausted_stale_lease",
      })
      .where(
        and(
          eq(deepagentContinuations.id, continuationId),
          eq(deepagentContinuations.status, "running"),
          lte(deepagentContinuations.claimExpiresAt, nowMs),
        ),
      )
      .returning({ id: deepagentContinuations.id });

    return escalated.length > 0
      ? { ok: false, status: "dead_letter", reason: "exhausted_stale_lease" }
      : { ok: true, status: "noop", reason: "already_claimed_or_completed" };
  }

  // Atomic CAS claim: either queued -> running, or expired running -> running (reclaim).
  const nextRetryCount = isStaleRunning ? existing.retryCount + 1 : existing.retryCount;
  const claimed = await db
    .update(deepagentContinuations)
    .set({
      status: "running",
      workerId,
      leaseToken,
      claimExpiresAt,
      claimedAt: new Date(nowMs),
      retryCount: nextRetryCount,
    })
    .where(
      and(
        eq(deepagentContinuations.id, continuationId),
        or(
          eq(deepagentContinuations.status, "queued"),
          and(
            eq(deepagentContinuations.status, "running"),
            lte(deepagentContinuations.claimExpiresAt, nowMs),
          ),
        ),
      ),
    )
    .returning();

  const row = claimed[0];
  if (!row) {
    return { ok: true, status: "noop", reason: "already_claimed_or_completed" };
  }

  // --- Fail-closed revalidation before resuming ---
  if (!row.threadId || row.threadId.trim().length === 0) {
    return failClosedDeadLetter(continuationId, leaseToken, "thread_invalid");
  }
  if (opts?.expectedThreadId && row.threadId !== opts.expectedThreadId) {
    return failClosedDeadLetter(continuationId, leaseToken, "thread_mismatch");
  }
  if (expectedPrincipalId && row.principalId !== expectedPrincipalId) {
    return failClosedDeadLetter(continuationId, leaseToken, "principal_mismatch");
  }

  const toolReq = await getToolRequest(row.toolRequestId).catch(() => null);
  if (!toolReq) {
    return failClosedDeadLetter(continuationId, leaseToken, "tool_request_not_found");
  }

  if (toolReq.principalAgentId !== null && String(toolReq.principalAgentId) !== row.principalId) {
    return failClosedDeadLetter(continuationId, leaseToken, "principal_mismatch");
  }

  // Verify principal agent still exists and is active.
  if (toolReq.principalAgentId !== null) {
    const [agentRow] = await db
      .select({ id: agents.id, isRetired: agents.isRetired })
      .from(agents)
      .where(eq(agents.id, toolReq.principalAgentId))
      .limit(1);
    if (!agentRow || agentRow.isRetired) {
      return failClosedDeadLetter(continuationId, leaseToken, "principal_revoked");
    }
  }

  if (toolReq.toolName !== row.toolName) {
    return failClosedDeadLetter(continuationId, leaseToken, "tool_name_mismatch");
  }

  if (toolReq.status === "expired") {
    return failClosedDeadLetter(continuationId, leaseToken, "approval_expired");
  }

  // If the tool request is approved/running and hasn't reached a terminal outcome yet,
  // release the claim back to queued without consuming a retry.
  if (!TERMINAL_TOOL_STATUSES.has(toolReq.status)) {
    await db
      .update(deepagentContinuations)
      .set({
        status: "queued",
        workerId: null,
        leaseToken: null,
        claimExpiresAt: null,
      })
      .where(
        and(
          eq(deepagentContinuations.id, continuationId),
          eq(deepagentContinuations.status, "running"),
          eq(deepagentContinuations.leaseToken, leaseToken),
        ),
      );
    return { ok: true, status: "noop", reason: "tool_request_not_terminal" };
  }

  // Revalidate tool registration, canonical argument hash, and current policy.
  const tool = getTool(toolReq.toolName, toolReq.toolVersion);
  if (!tool) {
    return failClosedDeadLetter(continuationId, leaseToken, "tool_not_found");
  }

  let parsedArgs: unknown;
  try {
    parsedArgs = tool.parseInput(toolReq.argumentsJson);
    const recomputedHash = sha256Hex(canonicalJson(parsedArgs));
    if (
      recomputedHash !== toolReq.argumentsHash.toLowerCase()
      || recomputedHash !== row.argumentHash.toLowerCase()
    ) {
      return failClosedDeadLetter(continuationId, leaseToken, "argument_hash_mismatch");
    }
  } catch {
    return failClosedDeadLetter(continuationId, leaseToken, "argument_hash_mismatch");
  }

  const principal: ToolPrincipal = {
    agentId: toolReq.principalAgentId,
    source: toolReq.principalSource,
  };
  const policy = decide(tool, principal, parsedArgs);
  if (!policy.allowed) {
    return failClosedDeadLetter(continuationId, leaseToken, "policy_revoked");
  }

  // --- Resume conversation ONLY using recorded approval outcome (never re-execute tool) ---
  try {
    const rawResult =
      toolReq.status === "succeeded" && toolReq.resultJson != null
        ? typeof toolReq.resultJson === "string"
          ? toolReq.resultJson
          : JSON.stringify(toolReq.resultJson)
        : `Tool finished with status ${toolReq.status}${toolReq.errorDetail ? `: ${toolReq.errorDetail}` : ""}`;

    const offloaded = await maybeOffloadToolOutput({
      sessionId: row.sessionId,
      principalId: row.principalId,
      content: rawResult,
    });

    const resumeFn = opts?.resumeGraph ?? resumeDurableChatGraph;
    const resumedState = await resumeFn({
      threadId: row.threadId,
      resume: {
        requestId: row.toolRequestId,
        status: toolReq.status,
        resultText: offloaded.text,
      },
    });

    const replyContent = resumedState.assistantReply || offloaded.text;

    // Idempotent delivery: unique index on chat_messages.continuation_id prevents duplicate
    // conversation effects even if a worker crashes after delivery and before completion marking.
    await db
      .insert(chatMessages)
      .values({
        sessionId: row.sessionId,
        agentId: row.agentId,
        role: "assistant",
        content: replyContent,
        source: "local",
        sourceLabel: "DeepAgent durable resume",
        continuationId: row.id,
      })
      .onConflictDoNothing({ target: chatMessages.continuationId });

    if (opts?.afterDeliveryHook) {
      await opts.afterDeliveryHook();
    }

    // Fenced completion: only the active lease holder may mark completed.
    const completed = await db
      .update(deepagentContinuations)
      .set({
        status: "completed",
        deliveredAt: nowMs,
        completedAt: new Date(nowMs),
        workerId: null,
        leaseToken: null,
        claimExpiresAt: null,
        errorDetail: null,
      })
      .where(
        and(
          eq(deepagentContinuations.id, continuationId),
          eq(deepagentContinuations.status, "running"),
          eq(deepagentContinuations.leaseToken, leaseToken),
        ),
      )
      .returning({ id: deepagentContinuations.id });

    if (!completed.length) {
      return { ok: false, status: "fenced", reason: "stale_lease" };
    }

    return { ok: true, status: "completed" };
  } catch (err) {
    const nextRetry = row.retryCount + 1;
    const nextStatus = nextRetry >= row.maxRetries ? "dead_letter" : "queued";
    const updated = await db
      .update(deepagentContinuations)
      .set({
        status: nextStatus,
        retryCount: nextRetry,
        workerId: null,
        leaseToken: null,
        claimExpiresAt: null,
        errorDetail: err instanceof Error ? err.message.slice(0, 500) : "unknown_error",
      })
      .where(
        and(
          eq(deepagentContinuations.id, continuationId),
          eq(deepagentContinuations.status, "running"),
          eq(deepagentContinuations.leaseToken, leaseToken),
        ),
      )
      .returning({ id: deepagentContinuations.id });

    if (!updated.length) {
      return { ok: false, status: "fenced", reason: "stale_lease" };
    }

    return { ok: false, status: nextStatus === "dead_letter" ? "dead_letter" : "noop" };
  }
}
