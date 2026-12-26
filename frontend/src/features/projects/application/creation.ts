import { MANAGEMENT_STYLE_LABEL, type ManagementStyleKey } from "@/shared/management-style";
import { priorityLabelForLevel, priorityLevelLabel, type Priority } from "@/shared/priority";
import type { ActionResult } from "@/shared/result";
import { canManageProject, isActiveProjectCodeConflict, normalizeProjectCode, PROJECT_KIND_LABEL, staffableAgents, type ActingRole, type ProjectKind } from "../domain/project-policy";
import type { CreateProjectInput } from "../domain/creation";

type Opening = Omit<CreateProjectInput, "kind" | "managementStyle"> & {
  kind: ProjectKind;
  managementStyle: ManagementStyleKey;
  delegationWorkflowId: number | null;
  deliveryMode: "NEW" | "ENHANCEMENT" | "BUG_FIX";
};

interface OpeningContext {
  role: ActingRole;
  bot: { id: number; name: string } | null;
  workspace: {
    agents: { id: number; tier: string }[];
    projects: { code: string; archivedAt: string | null }[];
  };
}

interface InitialPhase {
  projectId: number;
  phase: string;
  position: number;
  status: "in_progress" | "pending";
  ownerId: number | null;
  startedAt: Date | null;
}

interface OpeningTransaction {
  project(input: Opening & { priority: Priority }): Promise<number>;
  phases(rows: InitialPhase[]): Promise<void>;
  created(row: { projectId: number; actorId: number | null; actorName: string; detail: string }): Promise<void>;
}

export interface ProjectCreationRepository {
  workflow(id: number): Promise<{ id: number } | null>;
  defaultWorkflow(priorityLevel: number): Promise<{ id: number } | null>;
  transaction(open: (tx: OpeningTransaction) => Promise<number>): Promise<number>;
}

export interface CreationDeps {
  context(): Promise<OpeningContext>;
  repo: ProjectCreationRepository;
  phases: readonly { key: string; position: number }[];
  now(): Date;
  queue(input: { projectId: number; workflowId: number | null; deliveryMode: "NEW" | "ENHANCEMENT" | "BUG_FIX"; actorId: number | null; actorName: string }): Promise<{ queued: boolean }>;
  queueFailed(reason: string): void;
}

/** Open a project only from the guarded staff form; tool adapters never call this insert. */
export async function createProject(input: Opening, deps: CreationDeps): Promise<ActionResult<{ id: number; queued: boolean }>> {
  const { role, bot, workspace } = await deps.context();
  const { code, name, leadId, kind, priorityLevel, managementStyle } = input;
  const deliveryMode = input.deliveryMode ?? "NEW";
  const { repo } = deps;
  const rule = canManageProject(role, input);
  if (!rule.ok) return { ok: false, error: rule.error ?? "Your role cannot open this project." };

  const lead = leadId === null ? null : staffableAgents(workspace.agents).find((agent) => agent.id === leadId) ?? null;
  if (leadId !== null && !lead) return { ok: false, error: "That lead cannot be staffed on a project.", fields: { leadId: "Choose another lead." } };

  let { delegationWorkflowId } = input;
  if (delegationWorkflowId !== null) {
    if (!await repo.workflow(delegationWorkflowId)) {
      return {
        ok: false,
        error: "That delegation workflow is no longer available.",
        fields: { delegationWorkflowId: "Choose another workflow." },
      };
    }
  } else {
    // Pin the priority-aware default at creation, even if the optional queue is disabled.
    const fallback = await repo.defaultWorkflow(priorityLevel);
    if (fallback) delegationWorkflowId = fallback.id;
  }

  const duplicateCode = { ok: false, error: "That project code is already in use.", fields: { code: "Pick another code." } } as const;
  const wantedCode = normalizeProjectCode(code);
  if (workspace.projects.some((project) => !project.archivedAt && normalizeProjectCode(project.code) === wantedCode)) {
    return { ...duplicateCode };
  }

  let id: number;
  try {
    id = await repo.transaction(async (tx) => {
      const projectId = await tx.project({
        code,
        name,
        summary: input.summary,
        leadId: lead?.id ?? null,
        startDate: input.startDate,
        dueDate: input.dueDate,
        standupMin: input.standupMin,
        priority: priorityLabelForLevel(priorityLevel),
        priorityLevel,
        kind,
        managementStyle,
        delegationWorkflowId,
        deliveryMode,
      });
      const started = deps.now();
      await tx.phases(deps.phases.map((meta) => ({
        projectId,
        phase: meta.key,
        position: meta.position,
        status: meta.position === 1 ? "in_progress" : "pending",
        ownerId: lead?.id ?? null,
        startedAt: meta.position === 1 ? started : null,
      })));
      await tx.created({
        projectId,
        actorId: bot?.id ?? null,
        actorName: bot?.name ?? "",
        detail: `${name} opened as a ${PROJECT_KIND_LABEL[kind].toLowerCase()} at ${priorityLevelLabel(priorityLevel)} under ${MANAGEMENT_STYLE_LABEL[managementStyle]}, with all seven SDLC phases.`,
      });
      return projectId;
    });
  } catch (error) {
    // A concurrent creation claimed the same active code after the snapshot
    // precheck above; the database partial unique index is the backstop.
    if (isActiveProjectCodeConflict(error)) return { ...duplicateCode };
    throw error;
  }

  // A queue failure never rolls back creation and never exposes its exception detail.
  const delegation = await deps.queue({
    projectId: id,
    workflowId: delegationWorkflowId,
    deliveryMode,
    actorId: bot?.id ?? null,
    actorName: bot?.name ?? "System",
  }).catch((error) => {
    deps.queueFailed(error instanceof Error ? error.name : "unknown");
    return { queued: false };
  });
  return { ok: true, data: { id, queued: delegation.queued } };
}
