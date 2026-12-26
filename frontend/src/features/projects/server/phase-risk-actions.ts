import "server-only";
import { revalidatePath } from "next/cache";
import { requireStaffAccess } from "@/features/identity";
import { canUpdateProjectStatus } from "../domain/project-policy";
import { actingContext } from "./acting-context";
import { isGatePhase } from "@/features/delivery/server/gate-actions";
import { phaseGatesEnabled, riskAcceptanceEnabled } from "@/features/delivery/server/gate-actions";
import {
  GATE_RISK_MAX_TTL_MS,
  boundedGateReason,
  isValidGateDigest,
  parseGateScope,
  type GateActor,
} from "@/features/delivery/server/gate-actions";
import { parseAdvisoryGrade } from "@/features/delivery/server/gate-actions";
import { isSdlcPhaseKey, type SdlcPhaseKey } from "@/shared/sdlc";
import type { ActionResult } from "@/shared/result";
import type { VerificationVerdict } from "@/features/delivery";
import { appendRiskAcceptanceRevocation, persistAdvisoryGrade, writeRiskAcceptance } from "../infrastructure/phase-risk";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.phase-risk-actions");
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
type GateSession = Extract<Awaited<ReturnType<typeof requireStaffAccess>>, { mode: "session" }>;

function gateActor(session: GateSession["session"]): GateActor {
  return { userId: session.userId, agentId: session.agent.id, username: session.username, name: session.agent.name };
}

function parseRiskExpiry(value: string | null | undefined, now: Date):
  { ok: true; value: Date | null } | { ok: false; error: string } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null };
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return { ok: false, error: "The expiry is invalid." };
  if (parsed.getTime() <= now.getTime()) return { ok: false, error: "The expiry must be in the future." };
  if (parsed.getTime() - now.getTime() > GATE_RISK_MAX_TTL_MS) {
    return { ok: false, error: "The expiry exceeds the approved maximum." };
  }
  return { ok: true, value: parsed };
}

async function gateMutationContext(): Promise<
  | { ok: true; actor: GateActor }
  | { ok: false; error: string }
> {
  const access = await requireStaffAccess();
  if (access.mode !== "session") return { ok: false, error: "An authenticated staff session is required." };
  const { role } = await actingContext();
  if (!canUpdateProjectStatus(role).ok) {
    return { ok: false, error: "Only IT Management may record gate decisions or risk acceptance." };
  }
  return { ok: true, actor: gateActor(access.session) };
}

export async function acceptPhaseRiskAction(input: {
  projectId: number; phase: SdlcPhaseKey; evidenceDigest: string; criterionId: string;
  verdict: VerificationVerdict; scope: unknown; reason: string; expiresAt?: string | null;
}): Promise<ActionResult<{ id: number }>> {
  const context = await gateMutationContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!phaseGatesEnabled() || !riskAcceptanceEnabled()) return { ok: false, error: "Risk acceptance is disabled." };
  if (!isInt(input.projectId) || input.projectId < 1 || !isSdlcPhaseKey(input.phase) || !isGatePhase(input.phase)) {
    return { ok: false, error: "Unknown project or phase." };
  }
  if (!isValidGateDigest(input.evidenceDigest)) return { ok: false, error: "The evidence digest is invalid." };
  const scope = parseGateScope(input.scope);
  if (!scope) return { ok: false, error: "The risk-acceptance scope is invalid." };
  const reason = boundedGateReason(input.reason);
  if (!reason) return { ok: false, error: "A bounded reason is required." };
  const now = new Date();
  const expiry = parseRiskExpiry(input.expiresAt, now);
  if (!expiry.ok) return { ok: false, error: expiry.error };
  if (!expiry.value) return { ok: false, error: "Risk acceptance requires an expiry." };
  try {
    const result = await writeRiskAcceptance({
      projectId: input.projectId, phase: input.phase, evidenceDigest: input.evidenceDigest,
      criterionId: input.criterionId, verdict: input.verdict, scope, reason,
      expiresAt: expiry.value, actor: context.actor, now,
    });
    if (!result.ok) return result;
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    log.error("acceptphaseriskaction_failed", { error: error });
    return { ok: false, error: "The risk acceptance could not be recorded." };
  }
}

export async function revokePhaseRiskAcceptanceAction(input: {
  acceptanceId: number; reason: string;
}): Promise<ActionResult<{ id: number }>> {
  const context = await gateMutationContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!phaseGatesEnabled() || !riskAcceptanceEnabled()) return { ok: false, error: "Risk acceptance is disabled." };
  if (!isInt(input.acceptanceId) || input.acceptanceId < 1) return { ok: false, error: "Unknown risk acceptance." };
  const reason = boundedGateReason(input.reason);
  if (!reason) return { ok: false, error: "A bounded reason is required." };
  const now = new Date();
  try {
    const result = await appendRiskAcceptanceRevocation({ acceptanceId: input.acceptanceId, actor: context.actor, reason, now });
    if (!result.ok) return result;
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    log.error("revokephaseriskacceptanceaction_failed", { error: error });
    return { ok: false, error: "The risk acceptance could not be revoked." };
  }
}

export type PhaseAdvisoryActionResult =
  | { ok: true; data: { id: number; repairsUsed: number; escalated: boolean } }
  | { ok: false; error: string; code?: "escalated_human" };

export async function recordPhaseAdvisoryGradeAction(input: {
  projectId: number; phase: SdlcPhaseKey; evidenceDigest: string; reviewerAgentId: number; grade: unknown;
}): Promise<PhaseAdvisoryActionResult> {
  const context = await gateMutationContext();
  if (!context.ok) return { ok: false, error: context.error };
  if (!phaseGatesEnabled()) return { ok: false, error: "Phase gates are disabled." };
  if (!isInt(input.projectId) || input.projectId < 1 || !isSdlcPhaseKey(input.phase) || !isGatePhase(input.phase)) {
    return { ok: false, error: "Unknown project or phase." };
  }
  if (!isInt(input.reviewerAgentId) || input.reviewerAgentId < 1) return { ok: false, error: "The reviewer is invalid." };
  if (!isValidGateDigest(input.evidenceDigest)) return { ok: false, error: "The evidence digest is invalid." }
  let parsed: ReturnType<typeof parseAdvisoryGrade>;
  try {
    parsed = parseAdvisoryGrade(input.grade);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The advisory grade is invalid." };
  }
  if (parsed.reviewerAgentId !== input.reviewerAgentId) {
    return { ok: false, error: "The advisory reviewer does not match the selected reviewer." };
  }
  const now = new Date();
  try {
    const result = await persistAdvisoryGrade({
      projectId: input.projectId, phase: input.phase, evidenceDigest: input.evidenceDigest,
      reviewerAgentId: input.reviewerAgentId, parsed, actor: context.actor, now,
    });
    if (!result.ok) return result;
    revalidatePath("/dashboard");
    return result;
  } catch (error) {
    log.error("recordphaseadvisorygradeaction_failed", { error: error });
    return { ok: false, error: "The advisory grade could not be recorded." };
  }
}
