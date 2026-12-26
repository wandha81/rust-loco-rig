import "server-only";
import { defineTool } from "@/ai/tools/define-tool";
import { dbProjectsListInput, dbProjectsGetInput, dbTasksListInput, projectDatabaseReadWire, type ProjectsListInput, type ProjectGetInput, type TasksListInput } from "@/ai/tools/adapters/database/reads-input";
import { dbTasksCreateInput, dbTasksUpdateInput, dbPhasesUpdateInput, projectDatabaseWriteWire, type TaskCreateInput, type TaskUpdateInput, type PhaseUpdateInput } from "@/ai/tools/adapters/database/writes-input";
import { canUpdateProjectStatus, type ToolProjectDTO, type ToolTaskDTO } from "@/features/projects";
import { requireActiveAgent, requireProjectParticipant, validateAssignee, projectIdForTask, assertDatabaseEnabled, type AuthorizedAgent } from "@/features/tooling";
import { isRank } from "@/shared/rank";;
import type { ToolPhaseWriteResult } from "@/ai/tools/contracts";
import {
  eraseRegisteredTool,
  type RegisteredTool,
  type RegisteredToolEntry,
  type ToolAuthorizationPrincipal,
  type ToolExecutionContext,
} from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";

const TOOL_PHASE_WRITE_RANKS = ["manager", "gm", "vp"] as const;

/**
 * Projects owns the project/task read-write operations, bound by the
 * orchestrator into the execution context (WP3 slice 3e) — this adapter must
 * not import feature infrastructure. Fail closed when unbound.
 */
function projectServices(context: ToolExecutionContext) {
  const services = context.services?.projects;
  if (!services) {
    throw new ToolExecutionError("internal", "Project operations are unavailable in this execution context.");
  }
  return services;
}

export type { ToolProjectDTO, ToolTaskDTO } from "@/features/projects";

/** The SDLC phase rank rule, shared by `execute` and `authorize`. */
function requirePhaseUpdateRank(rank: string): void {
  if (!isRank(rank) || !(TOOL_PHASE_WRITE_RANKS as readonly string[]).includes(rank)) {
    throw new ToolExecutionError("denied", "Only IT Management may update an SDLC phase.");
  }
  const phaseRule = canUpdateProjectStatus("manager");
  if (!phaseRule.ok) throw new ToolExecutionError("denied", phaseRule.error ?? "Only IT Management may update an SDLC phase.");
}

/**
 * Attach an authorization predicate to a write tool without forking its rules: `authorize` runs
 * the same helpers `execute` does, so a request that could never succeed is refused before it
 * reaches the human queue, and refused again if the world changed while it waited.
 *
 * `precheck` is principal-level only (`args === undefined`) and is what advertisement uses.
 */
function withAuthorization<Args, Result>(
  tool: RegisteredTool<Args, Result>,
  options: {
    precheck?: (agent: AuthorizedAgent) => void;
    check?: (args: Args, agent: AuthorizedAgent, principal: ToolAuthorizationPrincipal) => Promise<void>;
  },
): RegisteredTool<Args, Result> {
  return {
    ...tool,
    async authorize(rawArgs, principal) {
      try {
        const agent = await requireActiveAgent(principal.agentId);
        options.precheck?.(agent);
        if (rawArgs !== undefined && options.check) {
          await options.check(tool.parseInput(rawArgs), agent, principal);
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof ToolExecutionError
            ? error.message
            : "The requesting bot is not allowed to run this tool.",
        };
      }
    },
  };
}

const dbProjectsList: RegisteredTool<ProjectsListInput, ToolProjectDTO[]> = defineTool({
  name: "db.projects.list",
  version: 1,
  description: "List a bounded page of project records using a fixed safe field projection.",
  capability: "database",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbProjectsListInput,
  projectWireSchema: projectDatabaseReadWire,
  async execute(args, context) {
    return await projectServices(context).listProjects(args);
  },
});

const dbProjectsGet: RegisteredTool<ProjectGetInput, ToolProjectDTO | null> = defineTool({
  name: "db.projects.get",
  version: 1,
  description: "Read one project using a fixed safe field projection.",
  capability: "database",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbProjectsGetInput,
  projectWireSchema: projectDatabaseReadWire,
  async execute(args, context) {
    return await projectServices(context).getProject(args);
  },
});

const dbTasksList: RegisteredTool<TasksListInput, ToolTaskDTO[]> = defineTool({
  name: "db.tasks.list",
  version: 1,
  description: "List a bounded page of task records for one project.",
  capability: "database",
  risk: "read",
  approval: "never",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbTasksListInput,
  projectWireSchema: projectDatabaseReadWire,
  async execute(args, context) {
    return await projectServices(context).listTasks(args);
  },
});

const dbTasksCreate: RegisteredTool<TaskCreateInput, ToolTaskDTO> = defineTool({
  name: "db.tasks.create",
  version: 1,
  description: "Create one validated project task after explicit operator approval.",
  capability: "database",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbTasksCreateInput,
  projectWireSchema: projectDatabaseWriteWire,
  async execute(args, context) {
    return await projectServices(context).createTask(args, context.principal);
  },
});

const dbTasksUpdate: RegisteredTool<TaskUpdateInput, ToolTaskDTO> = defineTool({
  name: "db.tasks.update",
  version: 1,
  description: "Update one task's allowlisted fields after explicit operator approval.",
  capability: "database",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbTasksUpdateInput,
  projectWireSchema: projectDatabaseWriteWire,
  async execute(args, context) {
    return await projectServices(context).updateTask(args, context.principal);
  },
});

const dbPhasesUpdate: RegisteredTool<PhaseUpdateInput, ToolPhaseWriteResult> = defineTool({
  name: "db.phases.update",
  version: 1,
  description: "Move one SDLC phase through its validated lifecycle after operator approval.",
  capability: "database",
  risk: "write",
  approval: "required",
  timeoutMs: 5_000,
  maxResultBytes: 50_000,
  input: dbPhasesUpdateInput,
  projectWireSchema: projectDatabaseWriteWire,
  async execute(args, context) {
    assertDatabaseEnabled();
    const actor = await requireProjectParticipant(context.principal.agentId, args.projectId);
    requirePhaseUpdateRank(actor.rank);
    // The phase writer is a projects-owned persistence operation, bound by the
    // orchestrator into the execution context (WP3) — this adapter must not
    // import feature infrastructure. Fail closed when unbound.
    const writePhase = context.services?.writePhase;
    if (!writePhase) {
      throw new ToolExecutionError("internal", "Phase writes are unavailable in this execution context.");
    }
    try {
      return await writePhase({
        projectId: args.projectId,
        phase: args.phase,
        status: args.status,
        actorId: actor.id,
        actorName: actor.name,
        gate: { kind: "approved-tool", requestId: context.requestId, agentId: actor.id },
      });
    } catch (error) {
      throw new ToolExecutionError("validation", error instanceof Error ? error.message : "The phase update was refused.");
    }
  },
});

/** Tasks: any active participant of the project may ask; the assignee must be valid. */
const tasksAuthorization = {
  check: async (args: TaskCreateInput | TaskUpdateInput, _agent: AuthorizedAgent, principal: ToolAuthorizationPrincipal) => {
    const projectId = "projectId" in args ? args.projectId : await projectIdForTask(args.id);
    await requireProjectParticipant(principal.agentId, projectId);
    if (Object.hasOwn(args, "assigneeId") && "assigneeId" in args) {
      await validateAssignee(projectId, args.assigneeId ?? null);
    }
  },
};

export const DATABASE_TOOLS: RegisteredToolEntry[] = [
  eraseRegisteredTool(dbProjectsList),
  eraseRegisteredTool(dbProjectsGet),
  eraseRegisteredTool(dbTasksList),
  eraseRegisteredTool(withAuthorization(dbTasksCreate, tasksAuthorization)),
  eraseRegisteredTool(withAuthorization(dbTasksUpdate, tasksAuthorization)),
  eraseRegisteredTool(withAuthorization(dbPhasesUpdate, {
    precheck: (agent) => requirePhaseUpdateRank(agent.rank),
    check: async (args, agent, principal) => {
      await requireProjectParticipant(principal.agentId, args.projectId);
      requirePhaseUpdateRank(agent.rank);
    },
  })),
];
