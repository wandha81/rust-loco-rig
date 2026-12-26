import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { agents, authUsers, deepagentRunBindings, projectMembers, projects } from "@/platform/db/schema/index";
import { isRank, rankLevel } from "@/shared/rank";;

/** 256-bit, URL-safe opaque ids. Neither id is supplied by a browser. */
export const DEEPAGENT_RUN_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const newOpaqueId = (): string => randomBytes(32).toString("base64url");

export type DeepAgentRunBinding = typeof deepagentRunBindings.$inferSelect;

/** Identity values are taken from a server-validated session, never from action arguments. */
export interface DeepAgentRunPrincipal {
  userId: number;
  agentId: number;
}

/**
 * Resolve exactly one live, non-owner project CTO. An archived project, retired CTO,
 * missing membership, or ambiguous CTO set all fail closed.
 */
export async function resolveActiveProjectCto(projectId: number): Promise<{
  id: number;
  name: string;
  title: string;
  rank: string;
  modelId: number | null;
} | null> {
  if (!Number.isSafeInteger(projectId) || projectId <= 0) return null;
  const rows = await db
    .select({
      id: agents.id,
      name: agents.name,
      title: agents.title,
      rank: agents.rank,
      modelId: agents.modelId,
    })
    .from(projectMembers)
    .innerJoin(projects, eq(projectMembers.projectId, projects.id))
    .innerJoin(agents, eq(projectMembers.agentId, agents.id))
    .where(and(
      eq(projectMembers.projectId, projectId),
      isNull(projects.archivedAt),
      eq(agents.rank, "cto"),
      eq(agents.isRetired, false),
      eq(agents.isOwner, false),
    ))
    .orderBy(agents.id)
    .limit(2);
  return rows.length === 1 ? rows[0] : null;
}

async function principalStillOwnsOperatorSession(principal: DeepAgentRunPrincipal): Promise<boolean> {
  if (!principal
    || !Number.isSafeInteger(principal.userId) || principal.userId <= 0
    || !Number.isSafeInteger(principal.agentId) || principal.agentId <= 0) return false;
  const [row] = await db
    .select({
      userId: authUsers.id,
      agentId: authUsers.agentId,
      isActive: authUsers.isActive,
      isOperator: authUsers.isOperator,
      rank: agents.rank,
      isOwner: agents.isOwner,
      isRetired: agents.isRetired,
    })
    .from(authUsers)
    .innerJoin(agents, eq(authUsers.agentId, agents.id))
    .where(and(eq(authUsers.id, principal.userId), eq(agents.id, principal.agentId)))
    .limit(1);
  return Boolean(row
    && row.userId === principal.userId
    && row.agentId === principal.agentId
    && row.isActive
    && row.isOperator
    && row.rank === "ceo"
    && row.isOwner
    && !row.isRetired);
}

/**
 * Create an owner binding after rechecking the session principal and the active project CTO.
 * This helper accepts no run id or thread id; both identifiers are generated server-side.
 * Callers must first require a real authenticated session (demo mode is never accepted).
 */
export async function createDeepAgentRunBinding(input: {
  projectId: number;
  principal: DeepAgentRunPrincipal;
  /** Optional server-resolved CTO id; a mismatch refuses before allocating any run id. */
  expectedCtoAgentId?: number;
}): Promise<DeepAgentRunBinding | null> {
  if (!input || !Number.isSafeInteger(input.projectId) || input.projectId <= 0) return null;
  if (!(await principalStillOwnsOperatorSession(input.principal))) return null;
  const cto = await resolveActiveProjectCto(input.projectId);
  if (!cto || (input.expectedCtoAgentId !== undefined && cto.id !== input.expectedCtoAgentId)) return null;

  // Retry only a vanishingly unlikely opaque-id collision. Any database error other than a
  // conflict propagates to the caller; no caller-selected identifier is ever retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [binding] = await db
      .insert(deepagentRunBindings)
      .values({
        runId: newOpaqueId(),
        threadId: newOpaqueId(),
        projectId: input.projectId,
        principalUserId: input.principal.userId,
        principalAgentId: input.principal.agentId,
        ctoAgentId: cto.id,
      })
      .onConflictDoNothing()
      .returning();
    if (binding) return binding;
  }
  throw new Error("Could not allocate an opaque DeepAgents run binding.");
}

/** Allocate a child-specific checkpoint binding under an already authorized CTO run. */
export async function createDeepAgentChildRunBinding(input: {
  parentRunId: string;
  principal: DeepAgentRunPrincipal;
  agentId: number;
  asyncTaskId: string;
}): Promise<DeepAgentRunBinding | null> {
  if (!input || !DEEPAGENT_RUN_ID_PATTERN.test(input.parentRunId)
    || !Number.isSafeInteger(input.agentId) || input.agentId <= 0
    || typeof input.asyncTaskId !== "string" || !/^[A-Za-z0-9._:-]{1,160}$/.test(input.asyncTaskId)) return null;
  const parent = await authorizeDeepAgentRunBinding({ runId: input.parentRunId, principal: input.principal });
  if (!parent || parent.parentRunId !== null || parent.agentId !== null) return null;
  const [member] = await db.select({ id: agents.id, rank: agents.rank, isRetired: agents.isRetired, isOwner: agents.isOwner })
    .from(projectMembers)
    .innerJoin(projects, eq(projectMembers.projectId, projects.id))
    .innerJoin(agents, eq(projectMembers.agentId, agents.id))
    .where(and(eq(projectMembers.projectId, parent.projectId), eq(agents.id, input.agentId), isNull(projects.archivedAt)))
    .limit(1);
  if (!member || member.isRetired || member.isOwner || !isRank(member.rank)
    || rankLevel(member.rank) <= rankLevel("cto")) return null;
  const [binding] = await db.insert(deepagentRunBindings).values({
    runId: newOpaqueId(), threadId: newOpaqueId(), projectId: parent.projectId,
    principalUserId: parent.principalUserId, principalAgentId: parent.principalAgentId,
    ctoAgentId: parent.ctoAgentId, agentId: input.agentId, parentRunId: parent.runId,
    asyncTaskId: input.asyncTaskId,
  }).onConflictDoNothing().returning();
  return binding ?? null;
}

/**
 * Reauthorize an opaque run id for the current real session. The client never supplies a
 * thread id. Ownership, active project membership, the exact same active CTO, and (for a
 * child run) its subordinate active member binding are checked before checkpoint access.
 */
export async function authorizeDeepAgentRunBinding(input: {
  runId: string;
  principal: DeepAgentRunPrincipal;
}): Promise<DeepAgentRunBinding | null> {
  if (!input || typeof input.runId !== "string" || !DEEPAGENT_RUN_ID_PATTERN.test(input.runId)) return null;
  if (!(await principalStillOwnsOperatorSession(input.principal))) return null;
  const [binding] = await db
    .select()
    .from(deepagentRunBindings)
    .where(eq(deepagentRunBindings.runId, input.runId))
    .limit(1);
  if (!binding
    || binding.principalUserId !== input.principal.userId
    || binding.principalAgentId !== input.principal.agentId) return null;

  const cto = await resolveActiveProjectCto(binding.projectId);
  if (!cto || cto.id !== binding.ctoAgentId) return null;
  if (binding.parentRunId !== null) {
    if (binding.agentId === null || binding.agentId === binding.ctoAgentId) return null;
    const [parentBinding] = await db.select().from(deepagentRunBindings)
      .where(eq(deepagentRunBindings.runId, binding.parentRunId)).limit(1);
    if (!parentBinding || parentBinding.parentRunId !== null || parentBinding.projectId !== binding.projectId
      || parentBinding.ctoAgentId !== binding.ctoAgentId
      || parentBinding.principalUserId !== binding.principalUserId
      || parentBinding.principalAgentId !== binding.principalAgentId) return null;
    const [child] = await db.select({ id: agents.id, rank: agents.rank, isRetired: agents.isRetired, isOwner: agents.isOwner })
      .from(projectMembers)
      .innerJoin(projects, eq(projectMembers.projectId, projects.id))
      .innerJoin(agents, eq(projectMembers.agentId, agents.id))
      .where(and(eq(projectMembers.projectId, binding.projectId), eq(agents.id, binding.agentId), isNull(projects.archivedAt)))
      .limit(1);
    if (!child || child.isRetired || child.isOwner || !isRank(child.rank) || rankLevel(child.rank) <= rankLevel("cto")) return null;
  } else if (binding.agentId !== null && binding.agentId !== binding.ctoAgentId) {
    return null;
  }
  return binding;
}
