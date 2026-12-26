import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { recordSprintSnapshot } from "./sprint-record";
import type { ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import type { TaskStatus } from "@/shared/model";
import { assertRimoraApiEnabled, requireRimoraActiveAgent as requireActiveAgent, requireRimoraActiveProject as requireActiveProject, requireProjectParticipantOrManagement } from "@/features/tooling";

export async function recordRimoraProjectSprint(args: { projectId: number }, principal: ToolAuthorizationPrincipal) {
  assertRimoraApiEnabled();
  const actor = await requireActiveAgent(principal.agentId);
  await requireProjectParticipantOrManagement(actor, args.projectId);
  const project = await requireActiveProject(args.projectId);
  const taskRows = await db.select().from(s.tasks).where(eq(s.tasks.projectId, args.projectId));
  const recorded = await recordSprintSnapshot({
    id: project.id,
    startDate: project.startDate,
    tasks: taskRows.map((t) => ({
      id: t.id,
      projectId: t.projectId,
      assigneeId: t.assigneeId,
      title: t.title,
      status: t.status as TaskStatus,
      points: t.points,
      updatedAt: t.updatedAt.toISOString(),
    })),
  }, "manual");
  return {
    projectId: args.projectId,
    sprintNumber: recorded.sprintNumber,
    committedPoints: recorded.committedPoints,
    donePoints: recorded.donePoints,
    remainingPoints: recorded.remainingPoints,
  };
}
