import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { isDeliveryMode } from "../../domain/lifecycle";
import { selectProjectDelegationRuntime } from "./project-delegation-runtime";
import type { ProjectDelegationRuntimeProfile } from "./project-delegation-runtime";

export async function selectRunRuntimeProfile(runId: string): Promise<ProjectDelegationRuntimeProfile> {
  const [run] = await db.select({ workflowSlug: s.projectDelegationRuns.workflowSlug, deliveryMode: s.projectDelegationRuns.deliveryMode })
    .from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, runId)).limit(1);
  if (!run) throw new Error("Project delegation run not found.");
  return selectProjectDelegationRuntime(run.workflowSlug, isDeliveryMode(run.deliveryMode) ? run.deliveryMode : "NEW").profile;
}

export async function failUnsupportedWorkflow(runId: string): Promise<void> {
  await db.update(s.projectDelegationRuns).set({
    status: "failed",
    errorDetail: "The selected workflow has no configured executable runtime profile.",
    completedAt: new Date(),
  }).where(and(eq(s.projectDelegationRuns.runId, runId), eq(s.projectDelegationRuns.status, "running")));
}
