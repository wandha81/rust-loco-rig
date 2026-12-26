import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, lte, or } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { deepagentContinuations } from "@/platform/db/schema/index";

/**
 * Durable continuation outbox queue (extracted from `continuations.ts`):
 * lease/retry clamps, idempotent enqueue, and stale-claim reclaim. The
 * processor (`processContinuationById`) stays in `continuations.ts`.
 */

export const MAX_CONTINUATION_RETRIES = 3;
export const DEFAULT_CONTINUATION_LEASE_MS = 30_000;
const MIN_LEASE_MS = 1_000;
const MAX_LEASE_MS = 240_000;

export const TERMINAL_TOOL_STATUSES = new Set([
  "succeeded",
  "failed",
  "rejected",
  "denied",
  "timed_out",
  "expired",
]);

export function clampLeaseMs(leaseMs?: number): number {
  if (typeof leaseMs !== "number" || !Number.isFinite(leaseMs)) return DEFAULT_CONTINUATION_LEASE_MS;
  return Math.min(MAX_LEASE_MS, Math.max(MIN_LEASE_MS, Math.trunc(leaseMs)));
}

export function clampMaxRetries(maxRetries?: number): number {
  if (typeof maxRetries !== "number" || !Number.isFinite(maxRetries)) return MAX_CONTINUATION_RETRIES;
  return Math.min(5, Math.max(1, Math.trunc(maxRetries)));
}

export interface EnqueueContinuationInput {
  threadId: string;
  runId: string;
  sessionId: string;
  agentId: number;
  toolRequestId: string;
  principalId: string;
  toolName: string;
  argumentHash: string;
  idempotencyKey?: string;
  status?: "queued" | "awaiting_approval";
  maxRetries?: number;
}

/**
 * Durably enqueues (or idempotently returns the existing ID of) a continuation outbox record.
 * Uses `idempotencyKey` (defaulting to `approval:${toolRequestId}`) as the stable identity.
 */
export async function enqueueContinuation(input: EnqueueContinuationInput): Promise<string> {
  const id = randomUUID();
  const idempotencyKey = input.idempotencyKey ?? `approval:${input.toolRequestId}`;
  const status = input.status ?? "queued";
  const maxRetries = clampMaxRetries(input.maxRetries);
  const nowMs = Date.now();

  const inserted = await db
    .insert(deepagentContinuations)
    .values({
      id,
      threadId: input.threadId,
      runId: input.runId,
      sessionId: input.sessionId,
      agentId: input.agentId,
      toolRequestId: input.toolRequestId,
      principalId: input.principalId,
      toolName: input.toolName,
      argumentHash: input.argumentHash,
      status,
      idempotencyKey,
      maxRetries,
      dispatchedAt: status === "queued" ? nowMs : null,
    })
    .onConflictDoNothing({ target: deepagentContinuations.idempotencyKey })
    .returning({ id: deepagentContinuations.id });

  if (inserted[0]) return inserted[0].id;

  const [existing] = await db
    .select({ id: deepagentContinuations.id })
    .from(deepagentContinuations)
    .where(eq(deepagentContinuations.idempotencyKey, idempotencyKey))
    .limit(1);

  return existing ? existing.id : id;
}

/**
 * Reclaims `running` continuations whose lease has expired (`claimExpiresAt <= nowMs`).
 * Returns them to `queued` with incremented `retryCount`, or escalates to `dead_letter`
 * once `maxRetries` is exhausted.
 */
export async function reclaimStaleContinuations(opts?: {
  nowMs?: number;
  limit?: number;
}): Promise<{ reclaimed: number; deadLettered: number }> {
  const nowMs = typeof opts?.nowMs === "number" && Number.isSafeInteger(opts.nowMs) ? opts.nowMs : Date.now();
  const limit = typeof opts?.limit === "number" && Number.isFinite(opts.limit) ? Math.min(64, Math.max(1, Math.trunc(opts.limit))) : 32;

  const stale = await db
    .select()
    .from(deepagentContinuations)
    .where(
      and(
        eq(deepagentContinuations.status, "running"),
        lte(deepagentContinuations.claimExpiresAt, nowMs),
      ),
    )
    .limit(limit);

  let reclaimed = 0;
  let deadLettered = 0;

  for (const row of stale) {
    const nextRetry = row.retryCount + 1;
    const exhausted = nextRetry >= row.maxRetries;
    const updated = await db
      .update(deepagentContinuations)
      .set({
        status: exhausted ? "dead_letter" : "queued",
        retryCount: nextRetry,
        workerId: null,
        leaseToken: null,
        claimExpiresAt: null,
        errorDetail: exhausted ? "exhausted_stale_lease" : "reclaimed_stale_lease",
      })
      .where(
        and(
          eq(deepagentContinuations.id, row.id),
          eq(deepagentContinuations.status, "running"),
          row.leaseToken ? eq(deepagentContinuations.leaseToken, row.leaseToken) : lte(deepagentContinuations.claimExpiresAt, nowMs),
        ),
      )
      .returning({ id: deepagentContinuations.id });

    if (updated.length > 0) {
      if (exhausted) deadLettered += 1;
      else reclaimed += 1;
    }
  }

  return { reclaimed, deadLettered };
}

