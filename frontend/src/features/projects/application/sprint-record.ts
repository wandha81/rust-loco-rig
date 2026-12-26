import type { ActionResult } from "@/shared/result";

interface ManualSprintProject {
  id: number;
  startDate: string;
  code: string;
  name: string;
  leadId: number | null;
  memberIds: number[];
  tasks: {
    id: number;
    projectId: number;
    assigneeId: number | null;
    title: string;
    status: "todo" | "in_progress" | "review" | "blocked" | "done";
    points: number;
    updatedAt: string;
  }[];
}

interface ClosedSprintRecord {
  id: number;
  sprintNumber: number;
  committedPoints: number;
  completedPoints: number;
}

export interface RecordedSprint {
  sprintNumber: number;
  remainingPoints: number;
  donePoints: number;
  committedPoints: number;
  closed: ClosedSprintRecord[];
}

interface SprintWorkspace {
  agents: unknown;
  projects: ManualSprintProject[];
}

export interface ManualSprintRecordDeps {
  workspace(projectId: number): Promise<SprintWorkspace>;
  repo: {
    record(project: Pick<ManualSprintProject, "id" | "startDate" | "tasks">): Promise<RecordedSprint>;
  };
  notifyClosed(input: {
    workspace: unknown;
    project: Pick<ManualSprintProject, "id" | "code" | "name" | "leadId" | "memberIds">;
    closed: ClosedSprintRecord;
  }): Promise<unknown>;
}

/** Manually record one project's current sprint and notify for each newly closed sprint. */
export async function recordManualSprint(
  projectId: number, deps: ManualSprintRecordDeps,
): Promise<ActionResult<RecordedSprint>> {
  const workspace = await deps.workspace(projectId);
  const project = workspace.projects.find(entry => entry.id === projectId);
  if (!project) return { ok: false, error: "That project no longer exists." };

  const recorded = await deps.repo.record(project);
  for (const closed of recorded.closed) {
    await deps.notifyClosed({ workspace, project, closed });
  }
  return { ok: true, data: recorded };
}
