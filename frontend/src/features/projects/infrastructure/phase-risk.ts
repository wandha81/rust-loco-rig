import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { phaseRiskAcceptances, projectActivity, projectReports, projects } from "@/platform/db/schema/index";
import { phaseMeta, type SdlcPhaseKey } from "@/shared/sdlc";
import { collectGateEvidence } from "@/features/delivery/server/gate-actions";
import { evaluateGate } from "@/features/delivery/server/gate-actions";
import {
  appendRiskAcceptance,
  assertAcceptanceMatchesFinding,
  revokeRiskAcceptance,
  type GateActor,
  type GateScope,
} from "@/features/delivery/server/gate-actions";
import { ADVISORY_METHOD } from "@/features/delivery";
import {
  ADVISORY_MAX_BYTES,
  ADVISORY_MAX_HISTORY,
  MAX_ADVISORY_REPAIRS,
  parseAdvisoryGrade,
  resolveReviewerSeparation,
} from "@/features/delivery/server/gate-actions";
import type { VerificationVerdict } from "@/features/delivery";

export async function writeRiskAcceptance(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  evidenceDigest: string;
  criterionId: string;
  verdict: VerificationVerdict;
  scope: GateScope;
  actor: GateActor;
  reason: string;
  expiresAt: Date;
  now: Date;
}): Promise<{ ok: true; data: { id: number } } | { ok: false; error: string }> {
  return db.transaction(async tx => {
    const [project] = await tx.select({ id: projects.id, archivedAt: projects.archivedAt })
      .from(projects).where(eq(projects.id, input.projectId)).limit(1);
    if (!project) return { ok: false as const, error: "That project no longer exists." };
    if (project.archivedAt) return { ok: false as const, error: "Restore the project before accepting risk." };
    const snapshot = await collectGateEvidence(input.projectId, input.phase, { db: tx, now: input.now });
    const evaluation = evaluateGate(snapshot);
    if (evaluation.evidenceDigest !== input.evidenceDigest) {
      return { ok: false as const, error: "The evidence changed. Reload the dossier before accepting risk." };
    }
    try {
      assertAcceptanceMatchesFinding({ evaluation, criterionId: input.criterionId, verdict: input.verdict, scope: input.scope });
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : "The risk acceptance does not match current evidence." };
    }
    const row = await appendRiskAcceptance(tx, {
      projectId: input.projectId, phase: input.phase, evidenceDigest: evaluation.evidenceDigest,
      verdict: input.verdict, criterionId: input.criterionId, scope: input.scope, actor: input.actor,
      reason: input.reason, createdAt: input.now, expiresAt: input.expiresAt,
    });
    await tx.insert(projectActivity).values({
      projectId: input.projectId, actorId: input.actor.agentId, actorName: input.actor.name,
      action: "phase_risk_accepted",
      detail: `${phaseMeta(input.phase).name} risk accepted for ${input.criterionId} (${input.verdict}).`,
    });
    return { ok: true as const, data: { id: row.id } };
  }, { behavior: "immediate" });
}

export async function appendRiskAcceptanceRevocation(input: {
  acceptanceId: number;
  actor: GateActor;
  reason: string;
  now: Date;
}): Promise<{ ok: true; data: { id: number } } | { ok: false; error: string }> {
  return db.transaction(async tx => {
    const [target] = await tx.select().from(phaseRiskAcceptances)
      .where(eq(phaseRiskAcceptances.id, input.acceptanceId)).limit(1);
    if (!target) return { ok: false as const, error: "That risk acceptance no longer exists." };
    if (target.entryType !== "acceptance") return { ok: false as const, error: "Only an acceptance can be revoked." };
    const [project] = await tx.select({ id: projects.id, archivedAt: projects.archivedAt })
      .from(projects).where(eq(projects.id, target.projectId)).limit(1);
    if (!project || project.archivedAt) return { ok: false as const, error: "That project is not available." };
    const row = await revokeRiskAcceptance(tx, { target, actor: input.actor, reason: input.reason, createdAt: input.now });
    await tx.insert(projectActivity).values({
      projectId: target.projectId, actorId: input.actor.agentId, actorName: input.actor.name,
      action: "phase_risk_acceptance_revoked",
      detail: `${phaseMeta(target.phase as SdlcPhaseKey).name} risk acceptance revoked.`,
    });
    return { ok: true as const, data: { id: row.id } };
  }, { behavior: "immediate" });
}

export async function persistAdvisoryGrade(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  evidenceDigest: string;
  reviewerAgentId: number;
  parsed: ReturnType<typeof parseAdvisoryGrade>;
  actor: GateActor;
  now: Date;
}): Promise<
  | { ok: true; data: { id: number; repairsUsed: number; escalated: false } }
  | { ok: false; error: string; code?: "escalated_human" }
> {
  return db.transaction(async tx => {
    const [project] = await tx.select({ id: projects.id, archivedAt: projects.archivedAt })
      .from(projects).where(eq(projects.id, input.projectId)).limit(1);
    if (!project || project.archivedAt) return { ok: false as const, error: "That project is not available." };
    const snapshot = await collectGateEvidence(input.projectId, input.phase, { db: tx, now: input.now });
    const evaluation = evaluateGate(snapshot);
    if (evaluation.evidenceDigest !== input.evidenceDigest) {
      return { ok: false as const, error: "The evidence changed. Reload the dossier before grading." };
    }
    const separation = await resolveReviewerSeparation(
      { projectId: input.projectId, phase: input.phase, reviewerAgentId: input.reviewerAgentId },
      { db: tx, now: input.now },
    );
    if (!separation.ok) return { ok: false as const, error: "Reviewer separation could not be proven." };

    const priorRows = await tx.select({ body: projectReports.body }).from(projectReports).where(and(
      eq(projectReports.projectId, input.projectId), eq(projectReports.phase, input.phase),
      eq(projectReports.sourceLabel, ADVISORY_METHOD),
    )).orderBy(desc(projectReports.id)).limit(ADVISORY_MAX_HISTORY + 1);
    let priorRepairs = priorRows.length > ADVISORY_MAX_HISTORY ? MAX_ADVISORY_REPAIRS : 0;
    for (const row of priorRows.slice(0, ADVISORY_MAX_HISTORY)) {
      try {
        const envelope = JSON.parse(row.body) as {
          method?: string; evidenceDigest?: string; reviewerAgentId?: number; verdict?: string; grade?: unknown;
        };
        if (envelope.method !== ADVISORY_METHOD || envelope.evidenceDigest !== input.evidenceDigest
          || envelope.reviewerAgentId !== input.reviewerAgentId || !envelope.grade) continue;
        const grade = parseAdvisoryGrade(envelope.grade);
        if (grade.reviewerAgentId !== input.reviewerAgentId || grade.verdict !== envelope.verdict) continue;
        if (grade.verdict === "needs_revision" || grade.verdict === "failed") priorRepairs += 1;
      } catch {
        // Malformed historical rows never earn repair credit.
      }
    }
    const isRepair = input.parsed.verdict === "needs_revision" || input.parsed.verdict === "failed";
    if (isRepair && priorRepairs >= MAX_ADVISORY_REPAIRS) {
      return { ok: false as const, error: "Automatic repair is exhausted; human escalation is required.", code: "escalated_human" as const };
    }
    const repairsUsed = Math.min(MAX_ADVISORY_REPAIRS, priorRepairs);
    const resolvedModel = separation.reviewer.model;
    const grade = {
      ...input.parsed,
      model: resolvedModel ? {
        id: resolvedModel.id, provider: resolvedModel.provider, modelId: resolvedModel.modelId, keySlot: resolvedModel.keySlot,
      } : null,
      repairsUsed,
    };
    const envelope = {
      method: ADVISORY_METHOD, evidenceDigest: input.evidenceDigest, reviewerAgentId: input.reviewerAgentId,
      verdict: grade.verdict, repairsUsed, grade,
    };
    const body = JSON.stringify(envelope);
    if (Buffer.byteLength(body, "utf8") > ADVISORY_MAX_BYTES + 1_024) {
      return { ok: false as const, error: "The advisory record exceeds its bound." };
    }
    const [row] = await tx.insert(projectReports).values({
      projectId: input.projectId, phase: input.phase, kind: "review",
      summary: `Advisory grade: ${grade.verdict} — not approval`.slice(0, 240), body,
      source: grade.provenance.source, sourceLabel: ADVISORY_METHOD, authorId: input.reviewerAgentId,
    }).returning({ id: projectReports.id });
    await tx.insert(projectActivity).values({
      projectId: input.projectId, actorId: input.actor.agentId, actorName: input.actor.name,
      action: "gate_advisory",
      detail: `${phaseMeta(input.phase).name} advisory grade ${grade.verdict} (repair ${repairsUsed}/${MAX_ADVISORY_REPAIRS}).`,
    });
    return { ok: true as const, data: { id: row.id, repairsUsed, escalated: false as const } };
  }, { behavior: "immediate" });
}
