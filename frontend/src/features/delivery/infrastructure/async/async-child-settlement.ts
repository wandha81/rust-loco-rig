/**
 * Durable child settlement (extracted from `tasks.ts`): claim/complete/
 * fail for durable-graph child tasks and unused-child settling.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { asyncTasksEnabled } from "./flags";
import { getTask, now, transition, validBindings, validId, withTx } from "./async-kernel";
import type { AsyncTaskRow } from "./async-kernel";
import { agentAsyncTasks as tasks } from "@/platform/db/schema/index";

export async function claimDurableChildTask(input: {
  taskId: string;
  parentTaskId: string;
  parentToken: string;
  parentAttempt: number;
  assignmentHash: string;
}): Promise<{ ok: true; token: string; task: AsyncTaskRow; replayResult: string | null } | { ok: false; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!input || !validId(input.taskId) || !validId(input.parentTaskId) || !validId(input.parentToken)
    || !validId(input.assignmentHash) || input.assignmentHash.length > 128
    || !Number.isSafeInteger(input.parentAttempt) || input.parentAttempt < 1) return { ok: false, code: "validation" };
  return withTx(async (tx) => {
    const at = await now(tx);
    const parent = await getTask(tx, input.parentTaskId);
    const child = await getTask(tx, input.taskId);
    if (!parent || parent.kind !== "deepagent_parent" || parent.status !== "running"
      || parent.claimToken !== input.parentToken || parent.attempt !== input.parentAttempt
      || parent.claimExpiresAt === null || parent.claimExpiresAt <= at) return { ok: false, code: "stale" };
    if (!child || child.kind !== "deepagent_child" || child.parentTaskId !== parent.id) return { ok: false, code: "not_found" };
    if (child.status === "succeeded" && child.resultJson !== null) {
      if (child.bodyHash !== input.assignmentHash) return { ok: false, code: "conflict" };
      return { ok: true, token: "replay", task: child, replayResult: child.resultJson };
    }
    if (child.status !== "queued") return { ok: false, code: "not_claimable" };
    if (!await validBindings(tx, child)) return { ok: false, code: "not_authorized" };
    const token = randomUUID();
    const won = await transition(tx, child, {
      status: "running", attempt: 1, bodyHash: input.assignmentHash, claimToken: token,
      claimExpiresAt: Math.min(parent.claimExpiresAt, child.deadlineAt),
    }, "claimed", at);
    if (!won) return { ok: false, code: "conflict" };
    const refreshed = await getTask(tx, child.id);
    return refreshed ? { ok: true, token, task: refreshed, replayResult: null } : { ok: false, code: "not_found" };
  });
}

/** Persist bounded child findings before returning them to the CTO graph. */

export async function completeDurableChildTask(input: {
  taskId: string;
  parentTaskId: string;
  parentToken: string;
  parentAttempt: number;
  childToken: string;
  resultJson: string;
}): Promise<{ ok: boolean; code: string }> {
  if (!asyncTasksEnabled()) return { ok: false, code: "disabled" };
  if (!input || !validId(input.taskId) || !validId(input.parentTaskId) || !validId(input.parentToken)
    || !validId(input.childToken) || !Number.isSafeInteger(input.parentAttempt) || input.parentAttempt < 1
    || typeof input.resultJson !== "string" || Buffer.byteLength(input.resultJson) > 16_384) return { ok: false, code: "validation" };
  return withTx(async (tx) => {
    const at = await now(tx);
    const parent = await getTask(tx, input.parentTaskId);
    const child = await getTask(tx, input.taskId);
    if (!parent || !child || parent.status !== "running" || parent.claimToken !== input.parentToken
      || parent.attempt !== input.parentAttempt || parent.claimExpiresAt === null || parent.claimExpiresAt <= at
      || child.parentTaskId !== parent.id) return { ok: false, code: "stale" };
    if (child.status === "succeeded" && child.resultJson === input.resultJson) return { ok: true, code: "replayed" };
    if (child.kind !== "deepagent_child" || child.status !== "running" || child.claimToken !== input.childToken
      || child.claimExpiresAt === null || child.claimExpiresAt <= at) return { ok: false, code: "stale" };
    const won = await transition(tx, child, {
      status: "succeeded", resultJson: input.resultJson, claimToken: null, claimExpiresAt: null,
    }, "succeeded", at);
    return { ok: won, code: won ? "succeeded" : "conflict" };
  });
}

/** A child failure is terminal and separately recorded; parent fan-in may proceed with survivors. */

export async function failDurableChildTask(input: {
  taskId: string;
  parentTaskId: string;
  parentToken: string;
  parentAttempt: number;
  childToken: string;
  errorCode: "executor_failure" | "deadline" | "not_authorized";
}): Promise<boolean> {
  if (!asyncTasksEnabled()) return false;
  return withTx(async (tx) => {
    const at = await now(tx);
    const parent = await getTask(tx, input.parentTaskId);
    const child = await getTask(tx, input.taskId);
    if (!parent || !child || parent.status !== "running" || parent.claimToken !== input.parentToken
      || parent.attempt !== input.parentAttempt || child.kind !== "deepagent_child"
      || child.status !== "running" || child.claimToken !== input.childToken) return false;
    return transition(tx, child, {
      status: input.errorCode === "deadline" ? "timed_out" : "failed",
      errorCode: input.errorCode, claimToken: null, claimExpiresAt: null,
    }, input.errorCode, at);
  });
}

/** Settle pre-admitted but never selected child tasks after the CTO graph reaches a terminal result. */

export async function settleUnusedDurableChildTasks(parentTaskId: string, parentToken: string, parentAttempt: number): Promise<number> {
  if (!asyncTasksEnabled() || !validId(parentTaskId) || !validId(parentToken) || !Number.isSafeInteger(parentAttempt) || parentAttempt < 1) return 0;
  return withTx(async (tx) => {
    const at = await now(tx);
    const parent = await getTask(tx, parentTaskId);
    if (!parent || parent.status !== "running" || parent.claimToken !== parentToken || parent.attempt !== parentAttempt) return 0;
    const rows = await tx.select().from(tasks).where(and(eq(tasks.parentTaskId, parentTaskId), eq(tasks.kind, "deepagent_child"), eq(tasks.status, "queued")));
    let count = 0;
    for (const row of rows) {
      if (await transition(tx, row, { status: "cancelled", errorCode: "cancelled" }, "cancelled_unselected", at)) count++;
    }
    return count;
  });
}

/** Cancel never asserts that an unabortable external effect has stopped. */
