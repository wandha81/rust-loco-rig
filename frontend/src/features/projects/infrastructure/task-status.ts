import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { tasks } from "@/platform/db/schema/index";
import type { TaskStatusDeps } from "../application/task-status";

export const taskStatusRepository: TaskStatusDeps["repo"] = {
  async find(id) {
    const [task] = await db.select({
      id: tasks.id,
      projectId: tasks.projectId,
      title: tasks.title,
      status: tasks.status,
    }).from(tasks).where(eq(tasks.id, id)).limit(1);
    return task;
  },
  async setStatus(id, status, updatedAt) {
    await db.update(tasks).set({ status, updatedAt }).where(eq(tasks.id, id));
  },
};
