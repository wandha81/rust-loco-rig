import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { projectStatusRequests } from "@/platform/db/schema/index";
import type { StatusRequestDeps } from "../application/status-request";
import type { StatusRequestResolutionDeps } from "../application/status-request-resolution";

export const statusRequestRepository = {
  async create(input: {
    projectId: number;
    requestedById: number | null;
    requestedByName: string;
    targetId: number;
    targetName: string;
    note: string;
  }) {
    const [row] = await db.insert(projectStatusRequests).values({ ...input, status: "open" }).returning();
    return row;
  },
  async find(id: number) {
    const [row] = await db.select({ id: projectStatusRequests.id, projectId: projectStatusRequests.projectId, status: projectStatusRequests.status })
      .from(projectStatusRequests).where(eq(projectStatusRequests.id, id)).limit(1);
    return row;
  },
  async resolve(input: {
    id: number;
    outcome: "done" | "cancelled";
    resolvedAt: Date;
    resolvedById: number | null;
    resolvedByName: string;
  }): Promise<void> {
    await db.update(projectStatusRequests)
      .set({
        status: input.outcome,
        resolvedAt: input.resolvedAt,
        resolvedById: input.resolvedById,
        resolvedByName: input.resolvedByName,
      })
      .where(eq(projectStatusRequests.id, input.id));
  },
} satisfies StatusRequestDeps["repo"] & StatusRequestResolutionDeps["repo"];
