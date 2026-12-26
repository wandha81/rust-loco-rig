import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { projectMembers } from "@/platform/db/schema/index";

export const membershipRepository = {
  async addMember(projectId: number, agentId: number): Promise<void> {
    await db.insert(projectMembers).values({ projectId, agentId }).onConflictDoNothing();
  },
  async removeMember(projectId: number, agentId: number): Promise<void> {
    await db.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.agentId, agentId)));
  },
};
