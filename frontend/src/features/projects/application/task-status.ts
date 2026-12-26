import type { ActionResult } from "@/shared/result";

interface TaskRecord {
  id: number;
  projectId: number;
  title: string;
  status: string;
}

interface BlockedTaskContext {
  workspace: unknown;
  project: {
    id: number;
    code: string;
    name: string;
    leadId: number | null;
    memberIds: number[];
  };
  actorName: string;
}

export interface TaskStatusDeps {
  repo: {
    find(id: number): Promise<TaskRecord | undefined>;
    setStatus(id: number, status: string, updatedAt: Date): Promise<void>;
  };
  now(): Date;
  blockedContext(projectId: number): Promise<BlockedTaskContext | null>;
  notifyBlocked(input: {
    workspace: unknown;
    project: BlockedTaskContext["project"];
    taskId: number;
    taskTitle: string;
    actorName: string;
    changedAt: string;
  }): Promise<unknown>;
}

/** Update a task and announce only a transition into the blocked state. */
export async function updateTaskStatus(
  id: number, status: string, deps: TaskStatusDeps,
): Promise<ActionResult<null>> {
  const task = await deps.repo.find(id);
  if (!task) return { ok: false, error: "That task no longer exists." };

  const changedAt = deps.now();
  await deps.repo.setStatus(id, status, changedAt);

  if (status === "blocked" && task.status !== "blocked") {
    try {
      const context = await deps.blockedContext(task.projectId);
      if (context) {
        await deps.notifyBlocked({
          workspace: context.workspace,
          project: context.project,
          taskId: id,
          taskTitle: task.title,
          actorName: context.actorName,
          changedAt: changedAt.toISOString(),
        });
      }
    } catch (notifyError) {
      console.error("blocked-task notification failed", notifyError);
    }
  }

  return { ok: true, data: null };
}
