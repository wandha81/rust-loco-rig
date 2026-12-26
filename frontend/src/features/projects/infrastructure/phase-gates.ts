import "server-only";
import { eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { phaseGateDecisions, projectActivity, projects } from "@/platform/db/schema/index";
import { collectGateEvidence } from "@/features/delivery/server/gate-actions";
import { evaluateGate } from "@/features/delivery/server/gate-actions";
import {
  appendGateDecision,
  decisionEvaluationJson,
  revokeGateDecision,
  type GateActor,
} from "@/features/delivery/server/gate-actions";
import { resolveReviewerSeparation } from "@/features/delivery/server/gate-actions";
import { phaseMeta, type SdlcPhaseKey } from "@/shared/sdlc";

export async function writeGateDecision(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  decision: "approved" | "rejected";
  evidenceDigest: string;
  reviewerAgentId: number | null;
  reason: string;
  expiresAt: Date | null;
  actor: GateActor;
  now: Date;
}): Promise<{ ok: true; data: { id: number } } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const [project] = await tx.select({ id: projects.id, archivedAt: projects.archivedAt })
      .from(projects).where(eq(projects.id, input.projectId)).limit(1);
    if (!project) return { ok: false as const, error: "That project no longer exists." };
    if (project.archivedAt) return { ok: false as const, error: "Restore the project before recording a decision." };

    const snapshot = await collectGateEvidence(input.projectId, input.phase, { db: tx, now: input.now });
    const evaluation = evaluateGate(snapshot);
    if (evaluation.evidenceDigest !== input.evidenceDigest) {
      return { ok: false as const, error: "The evidence changed. Reload the dossier before deciding." };
    }

    let separation: Awaited<ReturnType<typeof resolveReviewerSeparation>> | null = null;
    if (input.reviewerAgentId !== null) {
      separation = await resolveReviewerSeparation(
        { projectId: input.projectId, phase: input.phase, reviewerAgentId: input.reviewerAgentId },
        { db: tx, now: input.now },
      );
      if (!separation.ok) return { ok: false as const, error: "Reviewer separation could not be proven." };
    }

    const reviewer = separation?.ok ? separation.reviewer : null;
    const evaluationJson = decisionEvaluationJson(evaluation, separation?.ok ? {
      authorIds: separation.authorIds,
      implementerIds: separation.implementerIds,
      reviewerAgentId: reviewer?.agentId ?? null,
      reviewerName: reviewer?.name ?? null,
      slotCompared: separation.slotCompared,
    } : undefined);
    const row = await appendGateDecision(tx, {
      projectId: input.projectId,
      phase: input.phase,
      decision: input.decision,
      evidenceDigest: evaluation.evidenceDigest,
      criteriaMethod: evaluation.method,
      evaluationJson,
      reviewerAgentId: reviewer?.agentId ?? null,
      reviewerName: reviewer?.name ?? null,
      reviewerModelJson: reviewer?.model ? { ...reviewer.model } : null,
      actor: input.actor,
      reason: input.reason,
      createdAt: input.now,
      expiresAt: input.expiresAt,
    });
    await tx.insert(projectActivity).values({
      projectId: input.projectId,
      actorId: input.actor.agentId,
      actorName: input.actor.name,
      action: "phase_gate_decision",
      detail: `${phaseMeta(input.phase).name} gate ${input.decision} (${evaluation.evidenceDigest.slice(0, 12)}).`,
    });
    return { ok: true as const, data: { id: row.id } };
  }, { behavior: "immediate" });
}

export async function appendGateDecisionRevocation(input: {
  decisionId: number;
  actor: GateActor;
  reason: string;
  now: Date;
}): Promise<{ ok: true; data: { id: number } } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const [target] = await tx.select().from(phaseGateDecisions)
      .where(eq(phaseGateDecisions.id, input.decisionId)).limit(1);
    if (!target) return { ok: false as const, error: "That gate decision no longer exists." };
    const [project] = await tx.select({ id: projects.id, archivedAt: projects.archivedAt })
      .from(projects).where(eq(projects.id, target.projectId)).limit(1);
    if (!project || project.archivedAt) return { ok: false as const, error: "That project is not available." };
    const row = await revokeGateDecision(tx, { target, actor: input.actor, reason: input.reason, createdAt: input.now });
    await tx.insert(projectActivity).values({
      projectId: target.projectId,
      actorId: input.actor.agentId,
      actorName: input.actor.name,
      action: "phase_gate_decision_revoked",
      detail: `${phaseMeta(target.phase as SdlcPhaseKey).name} gate decision revoked.`,
    });
    return { ok: true as const, data: { id: row.id } };
  }, { behavior: "immediate" });
}

export async function gateProjectIsActive(projectId: number): Promise<boolean> {
  const [project] = await db.select({ id: projects.id, archivedAt: projects.archivedAt })
    .from(projects).where(eq(projects.id, projectId)).limit(1);
  return Boolean(project && !project.archivedAt);
}
