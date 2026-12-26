/**
 * Async task admission (extracted from `tasks.ts`): single-task and
 * durable-graph run admission with binding validation.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { sanitizeAsyncDetail, type AsyncErrorCode } from "./audit";
import { asyncTasksEnabled } from "./flags";
import { BUSY_RETRIES, isResumed, isRetryableSqliteError, now, positiveInt, validBindings, validId, withTx } from "./async-kernel";
import { ASYNC_DEADLINE_DEFAULT_MS, ASYNC_DEADLINE_MAX_MS, ASYNC_DEADLINE_MIN_MS, ASYNC_MAX_ATTEMPTS_DEFAULT } from "./async-kernel";
import { agentAsyncTasks as tasks, agentAsyncTaskEvents as events } from "@/platform/db/schema/index";

export interface AsyncAdmissionInput {
  parentKey: string;
  launchKey: string;
  idempotencyKey: string;
  bodyHash: string;
  projectId: number;
  parentAgentId: number;
  childAgentId: number;
  deadlineMs?: number;
  maxAttempts?: number;
  externalTaskId?: string | null;
}

export type AsyncAdmissionResult =
  | { ok: true; taskId: string; deduplicated: boolean }
  | { ok: false; code: AsyncErrorCode };

export async function admitTask(input: AsyncAdmissionInput, opts?: { nowMs?: number }): Promise<AsyncAdmissionResult> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (
    !input
    || !validId(input.parentKey)
    || !validId(input.launchKey)
    || !validId(input.idempotencyKey)
    || !validId(input.bodyHash)
    || input.bodyHash.length > 128
    || !positiveInt(input.projectId)
    || !positiveInt(input.parentAgentId)
    || !positiveInt(input.childAgentId)
    || (input.externalTaskId !== undefined && input.externalTaskId !== null && !validId(input.externalTaskId))
    || (input.deadlineMs !== undefined && !Number.isFinite(input.deadlineMs))
    || (input.maxAttempts !== undefined && !Number.isFinite(input.maxAttempts))
    || (opts?.nowMs !== undefined && !positiveInt(opts.nowMs))
  ) {
    return { ok: false, code: "validation" };
  }

  const deadlineMs = input.deadlineMs === undefined
    ? ASYNC_DEADLINE_DEFAULT_MS
    : Math.min(ASYNC_DEADLINE_MAX_MS, Math.max(ASYNC_DEADLINE_MIN_MS, Math.trunc(input.deadlineMs)));
  const maxAttempts = input.maxAttempts === undefined
    ? ASYNC_MAX_ATTEMPTS_DEFAULT
    : Math.min(ASYNC_MAX_ATTEMPTS_DEFAULT, Math.max(1, Math.trunc(input.maxAttempts)));
  const externalTaskId = input.externalTaskId ?? null;

  for (let attempt = 0; attempt <= BUSY_RETRIES; attempt++) {
    try {
      return await withTx(async (tx): Promise<AsyncAdmissionResult> => {
        if (!await isResumed(tx)) return { ok: false, code: "paused" };
        if (!await validBindings(tx, input)) return { ok: false, code: "not_authorized" };

        const keyClauses = [
          and(eq(tasks.parentKey, input.parentKey), eq(tasks.launchKey, input.launchKey)),
          and(eq(tasks.parentKey, input.parentKey), eq(tasks.idempotencyKey, input.idempotencyKey)),
        ];
        if (externalTaskId !== null) keyClauses.push(eq(tasks.externalTaskId, externalTaskId));
        const matches = await tx.select().from(tasks).where(or(...keyClauses));
        if (matches.length > 1) return { ok: false, code: "conflict" };
        if (matches.length === 1) {
          const existing = matches[0];
          const same = existing.kind === "task"
            && existing.bodyHash === input.bodyHash
            && existing.projectId === input.projectId
            && existing.parentAgentId === input.parentAgentId
            && existing.childAgentId === input.childAgentId;
          return same ? { ok: true, taskId: existing.id, deduplicated: true } : { ok: false, code: "conflict" };
        }

        const at = opts?.nowMs ?? await now(tx);
        const taskId = randomUUID();
        await tx.insert(tasks).values({
          id: taskId,
          kind: "task",
          parentKey: input.parentKey,
          launchKey: input.launchKey,
          idempotencyKey: input.idempotencyKey,
          bodyHash: input.bodyHash,
          projectId: input.projectId,
          parentAgentId: input.parentAgentId,
          childAgentId: input.childAgentId,
          externalTaskId,
          status: "queued",
          version: 0,
          attempt: 0,
          maxAttempts,
          deadlineAt: at + deadlineMs,
          resumeStatus: "none",
          createdAt: at,
          updatedAt: at,
        });
        await tx.insert(events).values({
          taskId,
          sequence: 0,
          event: "sdlc.async.created",
          detail: "",
          createdAt: at,
        });
        return { ok: true, taskId, deduplicated: false };
      });
    } catch (error) {
      if (attempt < BUSY_RETRIES && isRetryableSqliteError(error)) {
        await new Promise((resolve) => setTimeout(resolve, 5 + attempt * 5));
        continue;
      }
      throw error;
    }
  }
  return { ok: false, code: "conflict" };
}

export interface DurableGraphChildAdmission {
  childAgentId: number;
  runId: string;
  threadId: string;
  payloadJson: string;
}

export interface DurableGraphAdmissionInput {
  parentKey: string;
  launchKey: string;
  bodyHash: string;
  projectId: number;
  ctoAgentId: number;
  parentRunId: string;
  parentThreadId: string;
  parentPayloadJson: string;
  children: readonly DurableGraphChildAdmission[];
  deadlineMs?: number;
}

/**
 * Atomically admits one durable graph run and its complete, server-resolved child set into the
 * existing async ledger. Parent + child payloads, stable keys, bindings and initial events commit
 * together; one bad binding or duplicate body hash admits nothing. This is an internal control-
 * plane seam, not an executor or public API.
 */

export async function admitDurableGraphRun(input: DurableGraphAdmissionInput): Promise<
  | { ok: true; parentTaskId: string; childTaskIds: string[]; deduplicated: boolean }
  | { ok: false; code: AsyncErrorCode }
> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  const maxPayload = 65_536;
  if (!input || !validId(input.parentKey) || !validId(input.launchKey) || !validId(input.bodyHash)
    || input.bodyHash.length > 128 || !positiveInt(input.projectId) || !positiveInt(input.ctoAgentId)
    || !validId(input.parentRunId) || !validId(input.parentThreadId)
    || typeof input.parentPayloadJson !== "string" || Buffer.byteLength(input.parentPayloadJson) > maxPayload
    || !Array.isArray(input.children) || input.children.length < 1 || input.children.length > 3
    || (input.deadlineMs !== undefined && !Number.isFinite(input.deadlineMs))) {
    return { ok: false, code: "validation" };
  }
  const seen = new Set<number>();
  for (const child of input.children) {
    if (!child || !positiveInt(child.childAgentId) || child.childAgentId === input.ctoAgentId
      || !validId(child.runId) || !validId(child.threadId)
      || typeof child.payloadJson !== "string" || Buffer.byteLength(child.payloadJson) > maxPayload
      || seen.has(child.childAgentId)) return { ok: false, code: "validation" };
    seen.add(child.childAgentId);
  }
  const deadlineMs = input.deadlineMs === undefined ? ASYNC_DEADLINE_DEFAULT_MS
    : Math.min(ASYNC_DEADLINE_MAX_MS, Math.max(ASYNC_DEADLINE_MIN_MS, Math.trunc(input.deadlineMs)));
  return withTx(async (tx) => {
    if (!await isResumed(tx)) return { ok: false, code: "paused" };
    const binding = { kind: "deepagent_parent", projectId: input.projectId, parentAgentId: input.ctoAgentId, childAgentId: input.ctoAgentId };
    if (!await validBindings(tx, binding)) return { ok: false, code: "not_authorized" };
    for (const child of input.children) {
      if (!await validBindings(tx, { projectId: input.projectId, parentAgentId: input.ctoAgentId, childAgentId: child.childAgentId })) {
        return { ok: false, code: "not_authorized" };
      }
    }
    const [existing] = await tx.select().from(tasks).where(and(
      eq(tasks.parentKey, input.parentKey), eq(tasks.launchKey, input.launchKey),
    )).limit(1);
    if (existing) {
      const same = existing.kind === "deepagent_parent" && existing.bodyHash === input.bodyHash
        && existing.projectId === input.projectId && existing.parentAgentId === input.ctoAgentId
        && existing.childAgentId === input.ctoAgentId;
      if (!same) return { ok: false, code: "conflict" };
      const childRows = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.parentTaskId, existing.id));
      if (childRows.length !== input.children.length) return { ok: false, code: "conflict" };
      return { ok: true, parentTaskId: existing.id, childTaskIds: childRows.map((row) => row.id), deduplicated: true };
    }
    const at = await now(tx);
    const deadlineAt = at + deadlineMs;
    const parentTaskId = randomUUID();
    await tx.insert(tasks).values({
      id: parentTaskId, kind: "deepagent_parent", parentKey: input.parentKey, launchKey: input.launchKey,
      idempotencyKey: input.launchKey, bodyHash: input.bodyHash, projectId: input.projectId,
      parentAgentId: input.ctoAgentId, childAgentId: input.ctoAgentId, status: "queued", version: 0,
      attempt: 0, maxAttempts: 1, deadlineAt, resumeStatus: "none", createdAt: at, updatedAt: at,
      runId: input.parentRunId, threadId: input.parentThreadId, payloadJson: input.parentPayloadJson,
    });
    await tx.insert(events).values({ taskId: parentTaskId, sequence: 0, event: "sdlc.async.created", detail: "deepagent_parent", createdAt: at });
    const childTaskIds: string[] = [];
    for (const child of input.children) {
      const id = randomUUID();
      childTaskIds.push(id);
      await tx.insert(tasks).values({
        id, kind: "deepagent_child", parentKey: parentTaskId, launchKey: `child:${child.childAgentId}`,
        idempotencyKey: `child:${child.childAgentId}`, bodyHash: input.bodyHash, projectId: input.projectId,
        parentAgentId: input.ctoAgentId, childAgentId: child.childAgentId, parentTaskId,
        status: "queued", version: 0, attempt: 0, maxAttempts: 1, deadlineAt, resumeStatus: "none",
        createdAt: at, updatedAt: at, runId: child.runId, threadId: child.threadId, payloadJson: child.payloadJson,
      });
      await tx.insert(events).values({ taskId: id, sequence: 0, event: "sdlc.async.created", detail: "deepagent_child", createdAt: at });
    }
    return { ok: true, parentTaskId, childTaskIds, deduplicated: false };
  });
}

/** Trusted server-only seam: no endpoint invokes it in this CR. Never runs a task. */
