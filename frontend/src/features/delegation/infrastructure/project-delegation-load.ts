/**
 * Project-delegation loading (extracted from `project-delegation.ts`):
 * owner/workflow resolution and project/plan/agent profile reads.
 */
import "server-only";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isRank, rankLevel, type Rank } from "@/shared/rank";
import { emptyWorkflowGraph, normalizeWorkflowGraph, type WorkflowGraph } from "@/features/workflows";
import { PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG, PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG, defaultDelegationWorkflowSlugFor } from "@/features/workflows";
import { MAX_SKILLS_PER_AGENT, planSteps, scoreAgent } from "./project-delegation-plan";
import type { AgentProfile, DelegationPlan, DelegationProject, PreparedWorkflow } from "./project-delegation-plan";

export async function ownerPrincipal(): Promise<{ userId: number; agentId: number } | null> {
  const [row] = await db
    .select({ userId: s.authUsers.id, agentId: s.agents.id })
    .from(s.authUsers)
    .innerJoin(s.agents, eq(s.authUsers.agentId, s.agents.id))
    .where(and(
      eq(s.authUsers.isActive, true),
      eq(s.authUsers.isOperator, true),
      eq(s.agents.isOwner, true),
      eq(s.agents.rank, "ceo"),
      eq(s.agents.isRetired, false),
    ))
    .limit(1);
  return row ?? null;
}

export async function resolveWorkflow(workflowId: number | null, priorityLevel = 3): Promise<PreparedWorkflow | null> {
  const [row] = workflowId
    ? await db.select().from(s.workflowDefinitions).where(eq(s.workflowDefinitions.id, workflowId)).limit(1)
    : await db
        .select()
        .from(s.workflowDefinitions)
        .where(eq(s.workflowDefinitions.slug, defaultDelegationWorkflowSlugFor(priorityLevel)))
        .limit(1);
  if (!row) return null;
  let graph = emptyWorkflowGraph();
  try {
    const parsed = normalizeWorkflowGraph(JSON.parse(row.graphJson));
    if (parsed.ok) graph = parsed.graph;
  } catch {
    // A corrupt workflow is not silently replaced; the run still records an empty plan.
  }
  return { id: row.id, slug: row.slug, name: row.name, graph };
}

export async function loadAgentProfiles(ids: readonly number[]): Promise<Map<number, AgentProfile>> {
  const unique = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!unique.length) return new Map();
  const rows = await db
    .select({
      id: s.agents.id,
      name: s.agents.name,
      title: s.agents.title,
      rank: s.agents.rank,
      department: s.agents.department,
      modelId: s.agents.modelId,
      isRetired: s.agents.isRetired,
      isOwner: s.agents.isOwner,
    })
    .from(s.agents)
    .where(inArray(s.agents.id, unique))
    .limit(unique.length);
  const skillRows = await db
    .select({ agentId: s.agentSkills.agentId, name: s.skills.name, definition: s.skills.definition })
    .from(s.agentSkills)
    .innerJoin(s.skills, eq(s.agentSkills.skillId, s.skills.id))
    .where(inArray(s.agentSkills.agentId, unique))
    .orderBy(asc(s.skills.name))
    .limit(unique.length * 30);
  return new Map(rows.filter((row) => !row.isRetired && !row.isOwner && isRank(row.rank)).map((row) => [row.id, {
    id: row.id,
    name: row.name,
    title: row.title,
    rank: row.rank as Rank,
    department: row.department,
    modelId: row.modelId,
    skills: skillRows.filter((skill) => skill.agentId === row.id).slice(0, MAX_SKILLS_PER_AGENT),
  }]));
}

export async function loadDelegationAgents(projectId: number): Promise<AgentProfile[]> {
  const rows = await db
    .select({ id: s.agents.id, rank: s.agents.rank, tier: s.agents.tier })
    .from(s.agents)
    .where(and(eq(s.agents.isRetired, false), eq(s.agents.isOwner, false)))
    .orderBy(asc(s.agents.id))
    .limit(200);
  const eligible = rows.filter((row) => row.tier !== "concierge" && row.tier !== "security"
    && isRank(row.rank) && rankLevel(row.rank) >= rankLevel("director"));
  const profiles = await loadAgentProfiles(eligible.map((row) => row.id));
  // Project members are preferred when the project already has them.
  const memberRows = await db.select({ agentId: s.projectMembers.agentId }).from(s.projectMembers)
    .where(eq(s.projectMembers.projectId, projectId));
  const memberIds = new Set(memberRows.map((row) => row.agentId));
  return [...profiles.values()].sort((left, right) => {
    const leftMember = memberIds.has(left.id) ? 0 : 1;
    const rightMember = memberIds.has(right.id) ? 0 : 1;
    return leftMember - rightMember || rankLevel(left.rank) - rankLevel(right.rank) || left.id - right.id;
  });
}

export async function loadProject(projectId: number): Promise<DelegationProject | null> {
  const [row] = await db.select().from(s.projects).where(and(eq(s.projects.id, projectId), isNull(s.projects.archivedAt))).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    summary: row.summary,
    startDate: row.startDate,
    dueDate: row.dueDate,
    priorityLevel: row.priorityLevel,
    kind: row.kind,
    leadId: row.leadId,
  };
}

export async function loadPlan(run: typeof s.projectDelegationRuns.$inferSelect): Promise<DelegationPlan | null> {
  const project = await loadProject(run.projectId);
  if (!project) return null;
  let graph = emptyWorkflowGraph();
  try {
    const parsed = normalizeWorkflowGraph(JSON.parse(run.graphJson));
    if (parsed.ok) graph = parsed.graph;
  } catch {
    // Keep an empty plan; the local document still names the project.
  }
  const candidates = await loadDelegationAgents(project.id);
  const ctoIds = candidates.filter((candidate) => candidate.rank === "cto").map((candidate) => candidate.id);
  let cto: AgentProfile | null = ctoIds.length ? candidates.find((candidate) => candidate.id === ctoIds[0]) ?? null : null;
  if (!cto) {
    const [row] = await db.select({ id: s.agents.id }).from(s.agents)
      .where(and(eq(s.agents.rank, "cto"), eq(s.agents.isRetired, false), eq(s.agents.isOwner, false))).limit(1);
    cto = row ? (await loadAgentProfiles([row.id])).get(row.id) ?? null : null;
  }
  let lead = project.leadId ? candidates.find((candidate) => candidate.id === project.leadId) ?? null : null;
  if (!lead && project.leadId) lead = (await loadAgentProfiles([project.leadId])).get(project.leadId) ?? null;
  if (!lead) {
    const leadCandidates = candidates.filter((candidate) => rankLevel(candidate.rank) >= rankLevel("director") && rankLevel(candidate.rank) <= rankLevel("officer"));
    const pool = leadCandidates.length ? leadCandidates : candidates;
    lead = [...pool].sort((left, right) => {
      const score = scoreAgent(right, "project lead planning delivery manager", "planning") - scoreAgent(left, "project lead planning delivery manager", "planning");
      return score || rankLevel(left.rank) - rankLevel(right.rank) || left.id - right.id;
    })[0] ?? null;
  }
  return {
    project,
    cto,
    lead,
    leadCandidates: candidates.slice(0, 40).map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
      title: candidate.title,
      rank: candidate.rank,
      department: candidate.department,
      skills: candidate.skills.slice(0, MAX_SKILLS_PER_AGENT).map((skill) => skill.name),
    })),
    steps: planSteps(graph, candidates, lead),
  };
}
