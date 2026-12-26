import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/platform/db/client";
import { withProcessWriteLock } from "@/platform/db/process-lock";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import {
  agentAsyncTaskEvents,
  agentAsyncTasks,
  agents,
  authUsers,
  deepagentRunBindings,
  projectMembers,
  projects,
} from "@/platform/db/schema/index";
import { isSdlcPhaseKey, type PhaseFacts, type SdlcPhaseKey } from "@/shared/sdlc";
import type { DeepAgentRunPrincipal } from "./deepagent/run-bindings";
import { authorizeDeepAgentRunBinding } from "./deepagent/run-bindings";
import { deepagentDurableReportsEnabled } from "@/platform/config/delegation-flags";
import {asyncTasksEnabled} from "@/features/delivery/server/harness-actions";
import {AsyncTx} from "@/features/delivery/server/harness-actions";
import {asyncControlIsResumed, claimTask, completeTask} from "@/features/delivery/server/harness-actions";
import {runBoundedReconcile} from "@/features/delivery/server/harness-actions";
import {emitAsyncAuditEvent} from "@/features/delivery/server/harness-actions";
import { generateDeepAgentPhaseReview } from "./deepagent-reports";

const DEADLINE_MS = 15 * 60_000;
const MAX_PARENT_PAYLOAD_BYTES = 8_192;
const parentResultSchema = z.object({
  review: z.object({
    kind: z.literal("review"),
    summary: z.string().min(1).max(240),
    body: z.string().min(1).max(2_000),
    source: z.literal("model"),
    sourceLabel: z.string().min(1).max(160),
  }).strict().nullable(),
  authorId: z.number().int().positive().nullable(),
}).strict();

export type DurableReportAdmission =
  | { ok: true; taskId: string; runId: string; deduplicated: boolean }
  | { ok: false; code: "disabled" | "validation" | "not_authorized" | "conflict" | "paused" };

function opaqueId(): string { return randomBytes(32).toString("base64url"); }
function boundedFacts(facts: PhaseFacts): boolean {
  if (!facts || typeof facts !== "object" || !Array.isArray(facts.tasks) || facts.tasks.length > 100) return false;
  return Buffer.byteLength(JSON.stringify(facts), "utf8") <= MAX_PARENT_PAYLOAD_BYTES;
}

/** Durable, idempotent admission; this does no provider work and returns without waiting. */
export async function admitDurablePhaseReview(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  facts: PhaseFacts;
  principal: DeepAgentRunPrincipal;
  authorId: number | null;
  defaultUserAgent?: string;
}): Promise<DurableReportAdmission> {
  if (!deepagentDurableReportsEnabled() || !asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!input || !Number.isSafeInteger(input.projectId) || input.projectId <= 0 || !isSdlcPhaseKey(input.phase)
    || !input.principal || !Number.isSafeInteger(input.principal.userId) || input.principal.userId <= 0
    || !Number.isSafeInteger(input.principal.agentId) || input.principal.agentId <= 0
    || (input.authorId !== null && (!Number.isSafeInteger(input.authorId) || input.authorId <= 0))
    || !boundedFacts(input.facts)) return { ok: false, code: "validation" };

  const payload = JSON.stringify({
    version: 1,
    projectId: input.projectId,
    phase: input.phase,
    facts: input.facts,
    principal: input.principal,
    authorId: input.authorId,
    defaultUserAgent: typeof input.defaultUserAgent === "string" ? input.defaultUserAgent.slice(0, 200) : "",
  });
  if (Buffer.byteLength(payload, "utf8") > MAX_PARENT_PAYLOAD_BYTES) return { ok: false, code: "validation" };
  const bodyHash = createHash("sha256").update(payload).digest("hex");
  const parentKey = `deepagent-report:${input.projectId}:${input.phase}:${input.principal.userId}:${input.principal.agentId}`;
  const launchKey = `body:${bodyHash}`;

  return withSqliteBusyRetry(() => withProcessWriteLock(() => db.transaction(async (tx): Promise<DurableReportAdmission> => {
    if (!(await asyncControlIsResumed(tx))) return { ok: false, code: "paused" };
    const [operator] = await tx.select({ id: authUsers.id })
      .from(authUsers).innerJoin(agents, eq(authUsers.agentId, agents.id))
      .where(and(eq(authUsers.id, input.principal.userId), eq(agents.id, input.principal.agentId),
        eq(authUsers.isActive, true), eq(authUsers.isOperator, true), eq(agents.rank, "ceo"),
        eq(agents.isOwner, true), eq(agents.isRetired, false))).limit(1);
    if (!operator) return { ok: false, code: "not_authorized" };
    const ctos = await tx.select({ id: agents.id, rank: agents.rank, modelId: agents.modelId })
      .from(projectMembers).innerJoin(projects, eq(projectMembers.projectId, projects.id))
      .innerJoin(agents, eq(projectMembers.agentId, agents.id))
      .where(and(eq(projectMembers.projectId, input.projectId), isNull(projects.archivedAt),
        eq(agents.rank, "cto"), eq(agents.isRetired, false), eq(agents.isOwner, false)))
      .orderBy(asc(agents.id)).limit(2);
    if (ctos.length !== 1) return { ok: false, code: "not_authorized" };
    const cto = ctos[0];
    if (cto.modelId === null) return { ok: false, code: "not_authorized" };

    const [existing] = await tx.select().from(agentAsyncTasks).where(and(
      eq(agentAsyncTasks.parentKey, parentKey), eq(agentAsyncTasks.launchKey, launchKey),
    )).limit(1);
    if (existing) {
      if (existing.kind !== "deepagent_parent" || existing.bodyHash !== bodyHash
        || existing.projectId !== input.projectId || existing.parentAgentId !== cto.id) return { ok: false, code: "conflict" };
      const [binding] = await tx.select().from(deepagentRunBindings).where(eq(deepagentRunBindings.asyncTaskId, existing.id)).limit(1);
      return binding ? { ok: true, taskId: existing.id, runId: binding.runId, deduplicated: true } : { ok: false, code: "conflict" };
    }

    const [project] = await tx.select({ id: projects.id }).from(projects)
      .where(and(eq(projects.id, input.projectId), isNull(projects.archivedAt))).limit(1);
    if (!project) return { ok: false, code: "not_authorized" };
    const taskId = randomBytes(24).toString("base64url");
    const runId = opaqueId();
    const threadId = opaqueId();
    const nowRow = await tx.get<{ value: number }>(
      // Use SQLite's clock so task deadlines and leases share the ledger's time base.
      sql`select cast((julianday('now') - 2440587.5) * 86400000 as integer) as value`,
    );
    const at = nowRow?.value;
    if (!Number.isSafeInteger(at)) return { ok: false, code: "conflict" };
    await tx.insert(agentAsyncTasks).values({
      id: taskId, kind: "deepagent_parent", parentKey, launchKey, idempotencyKey: launchKey, bodyHash,
      projectId: input.projectId, parentAgentId: cto.id, childAgentId: cto.id, status: "queued",
      version: 0, attempt: 0, maxAttempts: 1, deadlineAt: at! + DEADLINE_MS, resumeStatus: "none",
      createdAt: at!, updatedAt: at!, runId, threadId, payloadJson: payload,
    });
    await tx.insert(deepagentRunBindings).values({
      runId, threadId, projectId: input.projectId, principalUserId: input.principal.userId,
      principalAgentId: input.principal.agentId, ctoAgentId: cto.id, agentId: null,
      parentRunId: null, asyncTaskId: taskId,
    });
    await tx.insert(agentAsyncTaskEvents).values({
      taskId, sequence: 0, event: "sdlc.async.created", detail: "deepagent_parent", createdAt: at!,
    });
    return { ok: true, taskId, runId, deduplicated: false };
  }, { behavior: "immediate" })));
}

interface DurablePayload {
  version: 1;
  projectId: number;
  phase: SdlcPhaseKey;
  facts: PhaseFacts;
  principal: DeepAgentRunPrincipal;
  authorId: number | null;
  defaultUserAgent: string;
}

function parsePayload(value: string | null): DurablePayload | null {
  if (!value || Buffer.byteLength(value) > MAX_PARENT_PAYLOAD_BYTES) return null;
  try {
    const raw = JSON.parse(value) as Partial<DurablePayload>;
    if (raw.version !== 1 || !Number.isSafeInteger(raw.projectId) || !isSdlcPhaseKey(raw.phase)
      || !raw.principal || !Number.isSafeInteger(raw.principal.userId) || !Number.isSafeInteger(raw.principal.agentId)
      || !boundedFacts(raw.facts as PhaseFacts)
      || (raw.authorId !== null && !Number.isSafeInteger(raw.authorId))) return null;
    return raw as DurablePayload;
  } catch { return null; }
}

async function persistParentReceipt(_tx: AsyncTx, row: typeof agentAsyncTasks.$inferSelect): Promise<{ applied: boolean }> {
  if (row.kind !== "deepagent_parent" || row.projectId === null) return { applied: false };
  if (row.resultJson === null && ["failed", "cancelled", "timed_out", "dead_letter"].includes(row.status)) return { applied: true };
  const payload = parsePayload(row.payloadJson);
  if (!payload) return { applied: false };
  let decoded: unknown;
  try { decoded = JSON.parse(row.resultJson ?? "null") as unknown; }
  catch { return { applied: false }; }
  const parsed = parentResultSchema.safeParse(decoded);
  if (!parsed.success) return { applied: false };
  // The validated result remains a task-ledger receipt. Only the existing human-owned
  // staff action may publish/write project_reports; worker reconciliation is bookkeeping only.
  return { applied: true };
}

/** One explicit bounded worker claim. It never runs in an HTTP request or detached promise. */
export async function processNextDurablePhaseReview(workerId = "node-worker"): Promise<{
  claimed: boolean; completed: boolean; taskId?: string; code?: string;
}> {
  if (!deepagentDurableReportsEnabled() || !asyncTasksEnabled()) return { claimed: false, completed: false, code: "disabled" };
  if (typeof workerId !== "string" || !/^[A-Za-z0-9._:-]{1,80}$/.test(workerId)) return { claimed: false, completed: false, code: "validation" };
  const [candidate] = await db.select({ id: agentAsyncTasks.id }).from(agentAsyncTasks)
    .where(and(eq(agentAsyncTasks.kind, "deepagent_parent"), eq(agentAsyncTasks.status, "queued")))
    .orderBy(asc(agentAsyncTasks.createdAt)).limit(1);
  if (!candidate) return { claimed: false, completed: false };
  const claimed = await claimTask(candidate.id, { leaseMs: 240_000 });
  if (!claimed.ok) return { claimed: false, completed: false, taskId: candidate.id, code: claimed.code };
  const [row] = await db.select().from(agentAsyncTasks).where(eq(agentAsyncTasks.id, candidate.id)).limit(1);
  if (!row || row.kind !== "deepagent_parent") return { claimed: true, completed: false, taskId: candidate.id, code: "not_found" };
  const payload = parsePayload(row.payloadJson);
  const [binding] = await db.select().from(deepagentRunBindings).where(eq(deepagentRunBindings.asyncTaskId, row.id)).limit(1);
  if (!payload || !binding || binding.runId !== row.runId || binding.threadId !== row.threadId
    || !(await authorizeDeepAgentRunBinding({ runId: binding.runId, principal: payload?.principal }))) {
    const failed = await completeTask(row.id, claimed.token, claimed.attempt, "failed", JSON.stringify({ review: null, authorId: null }));
    if (failed.ok) await reconcileDurablePhaseReviews();
    return { claimed: true, completed: false, taskId: row.id, code: payload ? "not_authorized" : "invalid_payload" };
  }
  let review: DurablePayload["facts"] extends never ? never : unknown = null;
  try {
    const result = await generateDeepAgentPhaseReview({
      projectId: payload.projectId,
      phase: payload.phase,
      facts: payload.facts,
      principal: payload.principal,
      defaultUserAgent: payload.defaultUserAgent,
      durable: { taskId: row.id, claimToken: claimed.token, attempt: claimed.attempt, binding },
    });
    review = result.review;
  } catch (error) {
    emitAsyncAuditEvent("sdlc.async.executor_failure", { taskId: row.id, errorCode: error instanceof Error ? error.name : "unknown" });
  }
  const resultJson = JSON.stringify({ review, authorId: payload.authorId });
  const completion = await completeTask(row.id, claimed.token, claimed.attempt, review ? "succeeded" : "failed", resultJson);
  if (!completion.ok) return { claimed: true, completed: false, taskId: row.id, code: completion.code };
  await reconcileDurablePhaseReviews();
  return { claimed: true, completed: Boolean(review), taskId: row.id, ...(review ? {} : { code: "review_unavailable" }) };
}

/** Reconcile stale claims and consume terminal parent receipts at most once. */
export async function reconcileDurablePhaseReviews(): Promise<{
  timedOut: number; reclaimed: number; deadLettered: number; cancelled: number; resumed: number;
} | null> {
  if (!deepagentDurableReportsEnabled() || !asyncTasksEnabled()) return null;
  return runBoundedReconcile({
    onResume: persistParentReceipt, resumeKinds: ["deepagent_parent"],
    isRetrySafe: () => false, limit: 32, budgetMs: 30_000,
  });
  // The receipt CAS makes concurrent workers safe; a separate query is limited to this run kind.
}

/** Explicit server-side diagnostic read; no thread id or client identity is accepted. */
export async function getDurablePhaseReviewStatus(taskId: string, principal: DeepAgentRunPrincipal): Promise<{
  status: string; errorCode: string | null; runId: string | null;
} | null> {
  if (!deepagentDurableReportsEnabled() || !asyncTasksEnabled()) return null;
  if (typeof taskId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(taskId)) return null;
  const [row] = await db.select().from(agentAsyncTasks).where(eq(agentAsyncTasks.id, taskId)).limit(1);
  if (!row || row.kind !== "deepagent_parent" || !row.runId) return null;
  const [binding] = await db.select().from(deepagentRunBindings).where(eq(deepagentRunBindings.runId, row.runId)).limit(1);
  if (!binding || !(await authorizeDeepAgentRunBinding({ runId: row.runId, principal }))) return null;
  return { status: row.status, errorCode: row.errorCode, runId: row.runId };
}
