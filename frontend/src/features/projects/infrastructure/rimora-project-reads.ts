import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { ToolExecutionError } from "@/features/tooling";
import { assertRimoraApiEnabled } from "@/features/tooling";

export async function readRimoraProjectPhases(args: { projectId: number }) {
  assertRimoraApiEnabled();
  const [project] = await db.select().from(s.projects).where(eq(s.projects.id, args.projectId)).limit(1);
  if (!project) throw new ToolExecutionError("not_found", "That project no longer exists.");
  const [phases, members] = await Promise.all([
    db.select().from(s.projectPhases).where(eq(s.projectPhases.projectId, args.projectId)).orderBy(asc(s.projectPhases.position)),
    db.select({ agentId: s.projectMembers.agentId }).from(s.projectMembers).where(eq(s.projectMembers.projectId, args.projectId)),
  ]);
  return {
    projectId: project.id,
    leadId: project.leadId,
    memberIds: members.map((m) => m.agentId),
    phases: phases.map((p) => ({
      phase: p.phase,
      position: p.position,
      status: p.status,
      ownerId: p.ownerId,
      startedAt: p.startedAt?.toISOString() ?? null,
      completedAt: p.completedAt?.toISOString() ?? null,
    })),
  };
}

export async function listRimoraProjectReports(args: { projectId: number; limit: number; offset: number }) {
  assertRimoraApiEnabled();
  const rows = await db
    .select()
    .from(s.projectReports)
    .where(eq(s.projectReports.projectId, args.projectId))
    .orderBy(desc(s.projectReports.createdAt), desc(s.projectReports.id))
    .limit(args.limit)
    .offset(args.offset);
  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    phase: row.phase,
    kind: row.kind,
    summary: row.summary.slice(0, 500),
    source: row.source,
    sourceLabel: row.sourceLabel,
    createdAt: row.createdAt.toISOString(),
  }));
}
