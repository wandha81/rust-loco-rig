import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { canManageProject, normalizeProjectPolicy, projectLoadByAgent, type ProjectKind } from "../domain/project-policy";
import { priorityLabelForLevel } from "@/shared/priority";
import { RANK_META, isRank, rankLevel, type Rank } from "@/shared/rank";;
import { MANAGEMENT_STYLE_LABEL, normalizeManagementStyle } from "@/shared/management-style";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraActiveProject as requireActiveProject, actingRoleForRank, isRimoraManagementRank, requireRimoraRanks as requireRanks, type RimoraAuthorizedAgent as AuthorizedAgent } from "@/features/tooling";
import type { RimoraProjectUpdateInput, RimoraProjectArchiveInput, RimoraProjectMemberInput, StatusRequestInput } from "../domain/rimora-project-types";

const MANAGEMENT_RANKS: Pick<ReadonlySet<Rank>, "has"> = { has: isRimoraManagementRank };

async function logActivity(projectId: number, actor: AuthorizedAgent, action: string, detail: string): Promise<void> {
  await db.insert(s.projectActivity).values({
    projectId,
    actorId: actor.id,
    actorName: actor.name,
    action,
    detail: detail.slice(0, 400),
  });
}

async function loadProjectPolicy() {
  const [row] = await db
    .select({ value: s.assistantSettings.value })
    .from(s.assistantSettings)
    .where(eq(s.assistantSettings.key, "project_policy"))
    .limit(1);
  return normalizeProjectPolicy(row?.value);
}

async function loadActiveProjectsWithMembers() {
  const [projectRows, memberRows] = await Promise.all([
    db.select().from(s.projects),
    db.select().from(s.projectMembers),
  ]);
  const byProject = new Map<number, number[]>();
  for (const row of memberRows) {
    const list = byProject.get(row.projectId) ?? [];
    list.push(row.agentId);
    byProject.set(row.projectId, list);
  }
  return projectRows.map((project) => ({
    ...project,
    memberIds: byProject.get(project.id) ?? [],
    archivedAtIso: project.archivedAt?.toISOString() ?? null,
  }));
}

export async function updateRimoraProject(args: RimoraProjectUpdateInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const role = actingRoleForRank(actor.rank);
  if (!role) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may update a project.");
  const existing = await requireActiveProject(args.id);
  const nextPriority = args.patch.priorityLevel ?? existing.priorityLevel;
  const nextKind = (args.patch.kind ?? existing.kind) as ProjectKind;
  const styleOnly = Object.keys(args.patch).every((key) => key === "managementStyle");
  if (!styleOnly) {
    const ruleCurrent = canManageProject(role, { priorityLevel: existing.priorityLevel, kind: existing.kind as ProjectKind });
    if (!ruleCurrent.ok) throw new ToolExecutionError("denied", ruleCurrent.error ?? "Your rank cannot update this project.");
    const ruleNext = canManageProject(role, { priorityLevel: nextPriority, kind: nextKind });
    if (!ruleNext.ok) throw new ToolExecutionError("denied", ruleNext.error ?? "Your rank cannot set that priority or kind.");
  }
  const nextStart = args.patch.startDate ?? existing.startDate;
  const nextDue = args.patch.dueDate ?? existing.dueDate;
  if (nextDue < nextStart) throw new ToolExecutionError("validation", "The due date cannot be before the start date.");
  if (Object.hasOwn(args.patch, "leadId") && args.patch.leadId !== null && args.patch.leadId !== undefined) {
    const [lead] = await db.select({ id: s.agents.id, tier: s.agents.tier, isRetired: s.agents.isRetired })
      .from(s.agents).where(eq(s.agents.id, args.patch.leadId)).limit(1);
    if (!lead || lead.isRetired || lead.tier === "concierge" || lead.tier === "security") {
      throw new ToolExecutionError("validation", "Choose an active, staffable lead bot.");
    }
  }

  const values: Partial<typeof s.projects.$inferInsert> = {};
  if (args.patch.name !== undefined) values.name = args.patch.name;
  if (args.patch.summary !== undefined) values.summary = args.patch.summary;
  if (args.patch.priorityLevel !== undefined) {
    values.priorityLevel = args.patch.priorityLevel;
    values.priority = priorityLabelForLevel(args.patch.priorityLevel);
  }
  if (args.patch.kind !== undefined) values.kind = args.patch.kind;
  if (args.patch.startDate !== undefined) values.startDate = args.patch.startDate;
  if (args.patch.dueDate !== undefined) values.dueDate = args.patch.dueDate;
  if (args.patch.standupMin !== undefined) values.standupMin = args.patch.standupMin;
  if (Object.hasOwn(args.patch, "leadId")) values.leadId = args.patch.leadId ?? null;
  if (args.patch.managementStyle !== undefined) values.managementStyle = args.patch.managementStyle;

  const [updated] = await db.update(s.projects).set(values).where(eq(s.projects.id, args.id)).returning();
  if (!updated) throw new ToolExecutionError("not_found", "That project no longer exists.");
  const style = normalizeManagementStyle(updated.managementStyle);
  const detail = args.patch.managementStyle && styleOnly
    ? `${updated.name} now runs under ${MANAGEMENT_STYLE_LABEL[style]} — ${MANAGEMENT_STYLE_META[style].stages.length} stages over the same seven SDLC phases.`
    : `${updated.name} updated (${Object.keys(args.patch).join(", ")}).`;
  await logActivity(updated.id, actor, styleOnly ? "style" : "updated", detail);
  return { id: updated.id, code: updated.code, name: updated.name, managementStyle: style };
}

export async function archiveRimoraProject(args: RimoraProjectArchiveInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const role = actingRoleForRank(actor.rank);
  if (!role) throw new ToolExecutionError("denied", "Only CTO, CEO, or IT Management may archive or restore a project.");
  const allProjects = await loadActiveProjectsWithMembers();
  const project = allProjects.find((entry) => entry.id === args.id);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  const rule = canManageProject(role, { priorityLevel: project.priorityLevel, kind: project.kind as ProjectKind });
  if (!rule.ok) throw new ToolExecutionError("denied", rule.error ?? "Your rank cannot archive or restore this project.");
  if (args.restore && !project.archivedAt) throw new ToolExecutionError("conflict", "That project is already active.");
  if (!args.restore && project.archivedAt) throw new ToolExecutionError("conflict", "That project is already archived.");

  if (args.restore) {
    const policy = await loadProjectPolicy();
    const load = projectLoadByAgent(allProjects.map((p) => ({ leadId: p.leadId, memberIds: p.memberIds, archivedAt: p.archivedAtIso })));
    const people = [...new Set([project.leadId, ...project.memberIds].filter((id): id is number => id !== null))];
    const overloaded = people.find((personId) => (load.get(personId) ?? 0) >= policy.maxProjectsPerStaff);
    if (overloaded !== undefined) {
      throw new ToolExecutionError("validation", `Bot #${overloaded} already carries the maximum of ${policy.maxProjectsPerStaff} active projects.`);
    }
  }

  await db.update(s.projects).set({ archivedAt: args.restore ? null : new Date() }).where(eq(s.projects.id, args.id));
  await logActivity(
    args.id,
    actor,
    args.restore ? "restored" : "archived",
    args.restore
      ? `${project.name} returned to the active portfolio.`
      : `${project.name} was removed from the board and archived with its full history.`,
  );
  return { id: args.id, archived: !args.restore };
}

export async function assignRimoraProjectMember(args: RimoraProjectMemberInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only IT Management or executive leadership may assign project members.");
  const allProjects = await loadActiveProjectsWithMembers();
  const project = allProjects.find((p) => p.id === args.projectId);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  if (project.archivedAt) throw new ToolExecutionError("denied", "Restore the project before staffing it.");
  const [target] = await db
    .select({ id: s.agents.id, name: s.agents.name, tier: s.agents.tier, isRetired: s.agents.isRetired })
    .from(s.agents).where(eq(s.agents.id, args.agentId)).limit(1);
  if (!target || target.isRetired || target.tier === "concierge" || target.tier === "security") {
    throw new ToolExecutionError("validation", "That bot cannot be staffed on a project.");
  }
  const load = projectLoadByAgent(allProjects.map((p) => ({ leadId: p.leadId, memberIds: p.memberIds, archivedAt: p.archivedAtIso })));
  const current = load.get(args.agentId) ?? 0;
  if (project.memberIds.includes(args.agentId) || project.leadId === args.agentId) {
    return { projectId: args.projectId, agentId: args.agentId, load: current };
  }
  const policy = await loadProjectPolicy();
  if (current >= policy.maxProjectsPerStaff) {
    throw new ToolExecutionError("validation", `${target.name} already carries ${current} projects (limit ${policy.maxProjectsPerStaff}).`);
  }
  await db.insert(s.projectMembers).values({ projectId: args.projectId, agentId: args.agentId }).onConflictDoNothing();
  await logActivity(args.projectId, actor, "member_added", `${target.name} joined ${project.name} as staff.`);
  return { projectId: args.projectId, agentId: args.agentId, load: current + 1 };
}

export async function removeRimoraProjectMember(args: RimoraProjectMemberInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  requireRanks(actor, MANAGEMENT_RANKS, "Only IT Management or executive leadership may change project staff.");
  const project = await requireActiveProject(args.projectId);
  if (project.leadId === args.agentId) {
    throw new ToolExecutionError("validation", "Change the project lead before removing them from the team.");
  }
  const [existing] = await db
    .select({ agentId: s.projectMembers.agentId })
    .from(s.projectMembers)
    .where(and(eq(s.projectMembers.projectId, args.projectId), eq(s.projectMembers.agentId, args.agentId)))
    .limit(1);
  if (!existing) return { projectId: args.projectId, agentId: args.agentId, removed: false };
  await db.delete(s.projectMembers).where(and(eq(s.projectMembers.projectId, args.projectId), eq(s.projectMembers.agentId, args.agentId)));
  const [target] = await db.select({ name: s.agents.name }).from(s.agents).where(eq(s.agents.id, args.agentId)).limit(1);
  await logActivity(args.projectId, actor, "member_removed", `${target?.name ?? `Bot #${args.agentId}`} left ${project.name}.`);
  return { projectId: args.projectId, agentId: args.agentId, removed: true };
}

export async function requestRimoraProjectStatus(args: StatusRequestInput, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  if (args.action === "create") {
    if (actor.rank !== "cto" && actor.rank !== "ceo") {
      throw new ToolExecutionError("denied", "Only the CTO or CEO may file a project status request.");
    }
    await requireActiveProject(args.projectId);
    const [target] = await db
      .select({ id: s.agents.id, name: s.agents.name, rank: s.agents.rank, tier: s.agents.tier, isRetired: s.agents.isRetired })
      .from(s.agents).where(eq(s.agents.id, args.targetId)).limit(1);
    if (!target || target.isRetired || target.id === actor.id || !isRank(target.rank) || rankLevel(target.rank) > RANK_META.manager.level) {
      throw new ToolExecutionError("validation", "Choose an active Manager, GM, VP, or Director to own the status update.");
    }
    const [row] = await db.insert(s.projectStatusRequests).values({
      projectId: args.projectId,
      requestedById: actor.id,
      requestedByName: actor.name,
      targetId: target.id,
      targetName: target.name,
      note: args.note,
      status: "open",
    }).returning();
    await logActivity(args.projectId, actor, "status_request", `Asked ${target.name} to refresh the SDLC status${args.note ? `: ${args.note}` : "."}`);
    return { id: row.id, projectId: row.projectId, status: row.status };
  }

  requireRanks(actor, MANAGEMENT_RANKS, "Only IT Management may resolve a status request.");
  const [row] = await db.select().from(s.projectStatusRequests).where(eq(s.projectStatusRequests.id, args.requestId)).limit(1);
  if (!row) throw new ToolExecutionError("not_found", "That status request no longer exists.");
  if (row.status !== "open") throw new ToolExecutionError("conflict", "That status request is already closed.");
  await db.update(s.projectStatusRequests).set({
    status: args.outcome,
    resolvedAt: new Date(),
    resolvedById: actor.id,
    resolvedByName: actor.name,
  }).where(eq(s.projectStatusRequests.id, args.requestId));
  await logActivity(row.projectId, actor, "status_request_resolved", `Status request marked ${args.outcome} by ${actor.name}.`);
  return { id: row.id, projectId: row.projectId, status: args.outcome };
}

export async function deleteRimoraTask(args: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; projectId: number; deleted: true }> {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  const [task] = await db.select().from(s.tasks).where(eq(s.tasks.id, args.id)).limit(1);
  if (!task) throw new ToolExecutionError("not_found", "That task no longer exists.");
  const project = await requireActiveProject(task.projectId);
  if (project.leadId !== actor.id && !MANAGEMENT_RANKS.has(actor.rank)) {
    throw new ToolExecutionError("denied", "Only the project lead or management may delete a task.");
  }
  await db.delete(s.tasks).where(eq(s.tasks.id, args.id));
  await logActivity(task.projectId, actor, "task_deleted", `Task "${task.title}" (#${task.id}) removed.`);
  return { id: task.id, projectId: task.projectId, deleted: true };
}
