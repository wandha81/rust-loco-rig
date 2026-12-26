import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { DELEGATION_PHASES, type DelegationPhase } from "../domain/lifecycle";
import { PHASE_GATE_POLICIES, PHASE_GATE_POLICY_VERSION } from "../domain/phase-policy";
import type { PhaseEvidenceAdapter, PhaseEvidenceRequest, PhaseEvidenceResult } from "../domain/evidence-adapter";

/**
 * Fail-closed evidence adapters: every PH phase is `not_configured` today.
 *
 * Candidates inspected for ADR-0023 §7 and refused, with reasons recorded in
 * the CR execution ledger: stored RASQ verification snapshots (their verdict
 * and freshness semantics belong to the SDLC verification-pull policy, and no
 * code or doc defines a PH05 mapping or TTL for them — inferring one could
 * read as "tests ran and passed"), agent/model-generated project reports and
 * SDLC artifacts (no content digest or provenance contract), SDLC phase-gate
 * decisions (a separate human gate for the seven SDLC phases, not PH
 * evidence), and AI-call observability rows (no per-project phase semantics).
 *
 * The adapter still re-reads the active project and the current reviewer on
 * every call, so an unauthorized or archived request is `refused` before the
 * `not_configured` answer — never the other way round. Nothing here writes,
 * fetches, or calls a provider; a future configured adapter must pass the
 * same authorization gate and return provenance-bound, bounded results.
 */
function notConfiguredAdapter(phase: DelegationPhase): PhaseEvidenceAdapter {
  return {
    phase,
    criterion: PHASE_GATE_POLICIES[phase].reviewCriteria[0] ?? "",
    async read(request: PhaseEvidenceRequest): Promise<PhaseEvidenceResult> {
      if (!Number.isSafeInteger(request.projectId) || request.projectId <= 0
        || !Number.isSafeInteger(request.actorId) || request.actorId <= 0
        || request.policyVersion !== PHASE_GATE_POLICY_VERSION) {
        return { status: "refused", reason: "invalid_evidence_request", provenance: null };
      }
      const [project] = await db.select({ id: s.projects.id }).from(s.projects)
        .where(and(eq(s.projects.id, request.projectId), isNull(s.projects.archivedAt))).limit(1);
      if (!project) return { status: "refused", reason: "project_not_available", provenance: null };
      const [reviewer] = await db.select({ id: s.agents.id }).from(s.agents)
        .where(and(eq(s.agents.id, request.actorId), eq(s.agents.rank, "ceo"),
          eq(s.agents.isOwner, true), eq(s.agents.isRetired, false))).limit(1);
      if (!reviewer) return { status: "refused", reason: "reviewer_not_authorized", provenance: null };
      return { status: "not_configured", reason: "no_evidence_adapter_configured", provenance: null };
    },
  };
}

export const PHASE_EVIDENCE_ADAPTERS: Readonly<Record<DelegationPhase, PhaseEvidenceAdapter>> =
  Object.fromEntries(DELEGATION_PHASES.map((phase) => [phase, notConfiguredAdapter(phase)])) as
    Readonly<Record<DelegationPhase, PhaseEvidenceAdapter>>;

export function phaseEvidenceAdapter(phase: DelegationPhase): PhaseEvidenceAdapter {
  return PHASE_EVIDENCE_ADAPTERS[phase];
}

export async function readPhaseEvidence(request: PhaseEvidenceRequest): Promise<PhaseEvidenceResult> {
  return phaseEvidenceAdapter(request.phase).read(request);
}
