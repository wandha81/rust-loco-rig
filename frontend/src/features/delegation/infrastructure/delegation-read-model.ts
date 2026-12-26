import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { emptyWorkflowGraph, normalizeWorkflowGraph, type WorkflowDTO, type WorkflowGraph } from "@/features/workflows";
import { defaultDelegationWorkflowSlugFor } from "@/features/workflows";
import { ensureWorkflowSeed, getWorkflow, getWorkflowBySlug } from "@/features/workflows/server/definition-actions";
import { isDeliveryMode, persistedLifecycleRoute, type DeliveryMode, type DelegationPhase } from "../domain/lifecycle";
import type { LifecycleRunStatus } from "@/features/delegation/domain/lifecycle";
import type { SdlcPhaseKey } from "@/shared/sdlc";

/**
 * Read model for durable project-delegation runs: the DTO projection the staff
 * pages and server actions consume. Extracted from the legacy orchestration
 * module so that file only owns queueing, graph execution and decisions.
 * The legacy module re-exports these names; existing imports keep working.
 */

export type ProjectDelegationStatus = "queued" | "running" | "awaiting_approval" | "approved" | "rejected" | "failed" | "expired";
export interface ProjectDelegationStep {
  key: string;
  label: string;
  detail: string;
  phase: SdlcPhaseKey | null;
  agentId: number | null;
  agentName: string;
  skills: string[];
}
export interface ProjectDelegationLine {
  agentId: number | null;
  name: string;
  role: string;
  text: string;
}
export interface ProjectDelegationDocument {
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
}
export interface ProjectDelegationDTO {
  id: number;
  runId: string;
  projectId: number;
  projectCode: string;
  projectName: string;
  workflowId: number | null;
  workflowSlug: string | null;
  workflowName: string;
  deliveryMode: DeliveryMode;
  lifecycleRoute: DelegationPhase[];
  lifecycleStatus: LifecycleRunStatus;
  lifecyclePhase: DelegationPhase | null;
  lifecycleGateVersion: number;
  lifecycleVisitCount: number;
  lifecycleRevisionCount: number;
  lifecycleGateExpiresAt: string | null;
  status: ProjectDelegationStatus;
  ctoAgentId: number | null;
  ctoName: string;
  leadAgentId: number | null;
  leadName: string;
  steps: ProjectDelegationStep[];
  transcript: ProjectDelegationLine[];
  summary: string;
  body: string;
  source: "model" | "local";
  sourceLabel: string;
  decisionNote: string;
  errorDetail: string | null;
  approvalExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

function parseJsonArray<T>(value: string): T[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}
function toDTO(
  row: typeof s.projectDelegationRuns.$inferSelect,
  project: { code: string; name: string } | undefined,
  ctoName: string,
  leadName: string,
): ProjectDelegationDTO {
  return {
    id: row.id,
    runId: row.runId,
    projectId: row.projectId,
    projectCode: project?.code ?? "",
    projectName: project?.name ?? "",
    workflowId: row.workflowId,
    workflowSlug: row.workflowSlug,
    workflowName: row.workflowName,
    deliveryMode: isDeliveryMode(row.deliveryMode) ? row.deliveryMode : "NEW",
    lifecycleRoute: persistedLifecycleRoute(row.lifecycleRouteJson, isDeliveryMode(row.deliveryMode) ? row.deliveryMode : "NEW"),
    lifecycleStatus: row.lifecycleStatus,
    lifecyclePhase: row.lifecyclePhase,
    lifecycleGateVersion: row.lifecycleGateVersion,
    lifecycleVisitCount: row.lifecycleVisitCount,
    lifecycleRevisionCount: row.lifecycleRevisionCount,
    lifecycleGateExpiresAt: row.lifecycleGateExpiresAt?.toISOString() ?? null,
    status: row.status,
    ctoAgentId: row.ctoAgentId,
    ctoName,
    leadAgentId: row.leadAgentId,
    leadName,
    steps: parseJsonArray<ProjectDelegationStep>(row.stepsJson),
    transcript: parseJsonArray<ProjectDelegationLine>(row.transcriptJson),
    summary: row.summary,
    body: row.body,
    source: row.source === "model" ? "model" : "local",
    sourceLabel: row.sourceLabel,
    decisionNote: row.decisionNote ?? "",
    errorDetail: row.errorDetail ?? null,
    approvalExpiresAt: row.approvalExpiresAt ? row.approvalExpiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}
export async function listProjectDelegations(limit = 100): Promise<ProjectDelegationDTO[]> {
  await ensureSeed();
  const rows = await db.select().from(s.projectDelegationRuns)
    .orderBy(desc(s.projectDelegationRuns.createdAt), desc(s.projectDelegationRuns.id))
    .limit(Math.min(Math.max(limit, 1), 200));
  if (!rows.length) return [];
  const projectIds = [...new Set(rows.map((row) => row.projectId))];
  const agentIds = [...new Set(rows.flatMap((row) => [row.ctoAgentId, row.leadAgentId]).filter((id): id is number => id !== null))];
  const [projects, agents] = await Promise.all([
    db.select({ id: s.projects.id, code: s.projects.code, name: s.projects.name }).from(s.projects).where(inArray(s.projects.id, projectIds)),
    agentIds.length ? db.select({ id: s.agents.id, name: s.agents.name }).from(s.agents).where(inArray(s.agents.id, agentIds)) : Promise.resolve([]),
  ]);
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const nameById = new Map(agents.map((agent) => [agent.id, agent.name]));
  return rows.map((row) => toDTO(
    row,
    projectById.get(row.projectId),
    row.ctoAgentId ? nameById.get(row.ctoAgentId) ?? "" : "",
    row.leadAgentId ? nameById.get(row.leadAgentId) ?? "" : "",
  ));
}
async function decorateDelegationRow(
  row: typeof s.projectDelegationRuns.$inferSelect,
): Promise<ProjectDelegationDTO> {
  const [project] = await db.select({ code: s.projects.code, name: s.projects.name }).from(s.projects).where(eq(s.projects.id, row.projectId)).limit(1);
  const agentIds = [row.ctoAgentId, row.leadAgentId].filter((id): id is number => id !== null);
  const agents = agentIds.length
    ? await db.select({ id: s.agents.id, name: s.agents.name }).from(s.agents).where(inArray(s.agents.id, agentIds))
    : [];
  const nameById = new Map(agents.map((agent) => [agent.id, agent.name]));
  return toDTO(row, project, row.ctoAgentId ? nameById.get(row.ctoAgentId) ?? "" : "", row.leadAgentId ? nameById.get(row.leadAgentId) ?? "" : "");
}
export async function getProjectDelegation(runId: string): Promise<ProjectDelegationDTO | null> {
  const [row] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, runId)).limit(1);
  return row ? decorateDelegationRow(row) : null;
}
export async function getProjectDelegationForProject(projectId: number): Promise<ProjectDelegationDTO | null> {
  if (!Number.isSafeInteger(projectId) || projectId <= 0) return null;
  const [row] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.projectId, projectId)).limit(1);
  return row ? decorateDelegationRow(row) : null;
}

export interface ConfiguredDelegationWorkflow {
  /**
   * The workflow configured during project creation. Either the live `/workflow` definition
   * or, when that row was deleted, the snapshot the delegation run recorded at queue time.
   * Falls back to the priority-aware default template (priority 1 → the gated multi-agent
   * assistant, otherwise the SDLC flow), mirroring `resolveWorkflow`.
   */
  workflow: WorkflowDTO | null;
  /** The durable delegation run for the project, when one exists. */
  run: ProjectDelegationDTO | null;
  /** The project the workflow is configured for; null when the id matches no project. */
  project: { id: number; code: string; name: string } | null;
  /** Where the workflow came from: the run/creation snapshot, the project row, or the priority-aware default. */
  source: "delegation_run" | "project" | "default" | "missing";
}

/**
 * Resolves the one workflow a project was configured with at creation.
 *
 * The creation form stores the choice on the project row and on the queued delegation run.
 * Both are consulted in turn so the project page and `/workflow?project=…` can show the exact
 * LangChain/DeepAgents delegation diagram even when durable delegation is disabled.
 */
export async function configuredDelegationWorkflow(projectId: number): Promise<ConfiguredDelegationWorkflow> {
  const empty: ConfiguredDelegationWorkflow = { workflow: null, run: null, project: null, source: "missing" };
  if (!Number.isSafeInteger(projectId) || projectId <= 0) return empty;
  await ensureWorkflowSeed();
  const [projectRow] = await db
    .select({
      id: s.projects.id,
      code: s.projects.code,
      name: s.projects.name,
      delegationWorkflowId: s.projects.delegationWorkflowId,
      priorityLevel: s.projects.priorityLevel,
    })
    .from(s.projects)
    .where(eq(s.projects.id, projectId))
    .limit(1);
  const project = projectRow ? { id: projectRow.id, code: projectRow.code, name: projectRow.name } : null;
  const [row] = await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.projectId, projectId)).limit(1);
  const run = row ? await decorateDelegationRow(row) : null;
  // An unknown project has no configured workflow; the SDLC default only backs a real project.
  if (!projectRow && !row) return empty;

  if (row) {
    if (row.workflowId !== null) {
      const workflow = await getWorkflow(row.workflowId);
      if (workflow) return { workflow, run, project, source: "delegation_run" };
    }
    // The definition row is gone; the run keeps the exact graph configured at creation.
    let graph: WorkflowGraph = emptyWorkflowGraph();
    try {
      const parsed = normalizeWorkflowGraph(JSON.parse(row.graphJson));
      if (parsed.ok) graph = parsed.graph;
    } catch {
      // A corrupt snapshot is not presented as a workflow; the fallback below applies.
    }
    if (graph.nodes.length > 0) {
      return {
        workflow: {
          id: row.workflowId ?? 0,
          slug: row.workflowSlug,
          name: row.workflowName || "Delegation workflow",
          description: "Snapshot of the delegation workflow recorded when this project was created.",
          category: "Delegation",
          graph,
          isTemplate: false,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        run,
        project,
        source: "delegation_run",
      };
    }
  }

  if (projectRow?.delegationWorkflowId) {
    const workflow = await getWorkflow(projectRow.delegationWorkflowId);
    if (workflow) return { workflow, run, project, source: "project" };
  }

  // The default is priority-aware: priority 1 (critical) falls back to the full gated
  // multi-agent assistant; every other project falls back to the SDLC flow.
  const fallback = await getWorkflowBySlug(defaultDelegationWorkflowSlugFor(projectRow?.priorityLevel ?? 3));
  return { workflow: fallback, run, project, source: fallback ? "default" : "missing" };
}
