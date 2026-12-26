import "server-only";
import { revalidatePath } from "next/cache";
import { requireStaffAccess } from "@/features/identity";
import { canUpdateProjectStatus } from "../domain/project-policy";
import { actingContext } from "./acting-context";
import { isGatePhase } from "@/features/delivery/server/gate-actions";
import { phaseGatesEnabled } from "@/features/delivery/server/gate-actions";
import { GATE_DECISION_MAX_TTL_MS, boundedGateReason, isValidGateDigest, type GateActor } from "@/features/delivery/server/gate-actions";
import { composeGateDossier, type GateDossier } from "@/features/delivery/server/gate-actions";
import { isSdlcPhaseKey, type SdlcPhaseKey } from "@/shared/sdlc";
import type { ActionResult } from "@/shared/result";
import { appendGateDecisionRevocation, gateProjectIsActive, writeGateDecision } from "../infrastructure/phase-gates";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.phase-gate-actions");
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
type GateSession = Extract<Awaited<ReturnType<typeof requireStaffAccess>>, { mode: "session" }>;

function gateActor(session: GateSession["session"]): GateActor {
  return { userId: session.userId, agentId: session.agent.id, username: session.username, name: session.agent.name };
}

function parseGateExpiry(
  value: string | null | undefined,
  now: Date,
  maxTtlMs: number,
): { ok: true; value: Date | null } | { ok: false; error: string } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return { ok: false, error: "The expiry is invalid." };
  if (parsed.getTime() <= now.getTime()) return { ok: false, error: "The expiry must be in the future." };
  if (parsed.getTime() - now.getTime() > maxTtlMs) return { ok: false, error: "The expiry exceeds the approved maximum." };
  return { ok: true, value: parsed };
}

async function gateMutationContext(): Promise<
  | { ok: true; session: GateSession["session"]; actor: GateActor }
  | { ok: false; error: string }
> {
  const access = await requireStaffAccess();
  if (access.mode !== "session") return { ok: false, error: "An authenticated staff session is required." };
  const { role } = await actingContext();
  if (!canUpdateProjectStatus(role).ok) {
    return { ok: false, error: "Only IT Management may record gate decisions or risk acceptance." };
  }
  return { ok: true, session: access.session, actor: gateActor(access.session) };
}

export async function recordPhaseGateDecisionAction(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  decision: "approved" | "rejected";
  evidenceDigest: string;
  reviewerAgentId?: number | null;
  reason: string;
  expiresAt?: string | null;
}): Promise<ActionResult<{ id: number }>> {
  const context = await gateMutationContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!phaseGatesEnabled()) return { ok: false, error: "Phase gates are disabled." };
  if (!isInt(input.projectId) || input.projectId < 1 || !isSdlcPhaseKey(input.phase) || !isGatePhase(input.phase)) {
    return { ok: false, error: "Unknown project or phase." };
  }
  if (input.decision !== "approved" && input.decision !== "rejected") return { ok: false, error: "Unknown gate decision." };
  if (!isValidGateDigest(input.evidenceDigest)) return { ok: false, error: "The evidence digest is invalid." };
  const reason = boundedGateReason(input.reason);
  if (!reason) return { ok: false, error: "A bounded reason is required." };
  const reviewerAgentId = input.reviewerAgentId ?? null;
  if (reviewerAgentId !== null && (!isInt(reviewerAgentId) || reviewerAgentId < 1)) {
    return { ok: false, error: "The reviewer is invalid." };
  }
  if (input.decision === "approved" && reviewerAgentId === null) {
    return { ok: false, error: "An independent reviewer is required for gate approval." };
  }
  const now = new Date();
  const expiry = parseGateExpiry(input.expiresAt, now, GATE_DECISION_MAX_TTL_MS);
  if (!expiry.ok) return { ok: false, error: expiry.error };

  try {
    const result = await writeGateDecision({
      projectId: input.projectId, phase: input.phase, decision: input.decision, evidenceDigest: input.evidenceDigest,
      reviewerAgentId, reason, expiresAt: expiry.value, actor: context.actor, now,
    });
    if (!result.ok) return result;
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    log.error("recordphasegatedecisionaction_failed", { error: error });
    return { ok: false, error: "The gate decision could not be recorded." };
  }
}

export async function revokePhaseGateDecisionAction(input: {
  decisionId: number;
  reason: string;
}): Promise<ActionResult<{ id: number }>> {
  const context = await gateMutationContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!phaseGatesEnabled()) return { ok: false, error: "Phase gates are disabled." };
  if (!isInt(input.decisionId) || input.decisionId < 1) return { ok: false, error: "Unknown decision." };
  const reason = boundedGateReason(input.reason);
  if (!reason) return { ok: false, error: "A bounded reason is required." };
  const now = new Date();
  try {
    const result = await appendGateDecisionRevocation({ decisionId: input.decisionId, actor: context.actor, reason, now });
    if (!result.ok) return result;
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    log.error("revokephasegatedecisionaction_failed", { error: error });
    return { ok: false, error: "The gate decision could not be revoked." };
  }
}

export async function getPhaseGateDossierAction(
  projectId: number,
  phase: SdlcPhaseKey,
): Promise<ActionResult<GateDossier>> {
  const access = await requireStaffAccess();
  if (access.mode !== "session") return { ok: false, error: "An authenticated staff session is required." };
  if (!phaseGatesEnabled()) return { ok: false, error: "Phase gates are disabled." };
  if (!isInt(projectId) || projectId < 1 || !isSdlcPhaseKey(phase) || !isGatePhase(phase)) {
    return { ok: false, error: "Unknown project or phase." };
  }
  try {
    const now = new Date();
    if (!await gateProjectIsActive(projectId)) return { ok: false, error: "That project is not available." };
    const dossier = await composeGateDossier(projectId, phase, { now });
    return { ok: true, data: dossier };
  } catch (error) {
    log.error("getphasegatedossieraction_failed", { error: error });
    return { ok: false, error: "The gate dossier could not be assembled." };
  }
}
