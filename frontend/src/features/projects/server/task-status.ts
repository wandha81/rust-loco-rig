import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { TASK_STATUSES } from "@/shared/model";
import type { TaskStatus } from "@/shared/model";
import { defineAction } from "@/platform/actions/define-action";
import { updateTaskStatus, type TaskStatusDeps } from "../application/task-status";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.task-status");
const input = z.object({
  id: z.number().int(),
  status: z.custom<TaskStatus>(value => TASK_STATUSES.includes(value as TaskStatus)),
});

export function taskStatusHandler(access: typeof staffAccess, deps: TaskStatusDeps) {
  return defineAction({
    access,
    input,
    invalid: "Unknown task or status.",
    run: ({ id, status }) => updateTaskStatus(id, status, deps),
    revalidate: [["/", "layout"]],
    unexpected(error) {
      log.error("updatetaskstatus_failed", { error: error });
      return { ok: false, error: "The task could not be updated. Please try again." };
    },
  });
}
