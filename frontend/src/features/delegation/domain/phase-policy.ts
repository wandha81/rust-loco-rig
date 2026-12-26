import type { DelegationPhase } from "./lifecycle";

export const PHASE_GATE_POLICY_VERSION = "generic-engineering-v1" as const;

export interface PhaseGatePolicy {
  phase: DelegationPhase;
  title: string;
  intent: string;
  reviewCriteria: readonly string[];
  requiredReferenceCount: number;
}

/** Human-reviewed generic engineering baseline; not a compliance or automated-evidence policy. */
export const PHASE_GATE_POLICIES: Readonly<Record<DelegationPhase, PhaseGatePolicy>> = {
  PH01: { phase: "PH01", title: "Intake and acceptance", intent: "Agree what outcome is being requested before design or delivery.", reviewCriteria: ["Problem and intended outcome are stated.", "In-scope and out-of-scope boundaries are recorded.", "Acceptance criteria are concrete and reviewable.", "A responsible owner and relevant stakeholders are identified."], requiredReferenceCount: 1 },
  PH02: { phase: "PH02", title: "Solution design", intent: "Review a proposed approach before implementation work is planned.", reviewCriteria: ["The proposed design and important trade-offs are documented.", "Interfaces, dependencies, and affected systems are identified.", "Data handling and operational constraints are recorded where applicable.", "A reviewer has considered risks and unresolved questions."], requiredReferenceCount: 1 },
  PH03: { phase: "PH03", title: "Delivery planning", intent: "Make the approved scope actionable with bounded work and ownership.", reviewCriteria: ["Work is decomposed into deliverables with owners.", "Dependencies and sequencing are identified.", "A verification approach is planned for the acceptance criteria.", "Open assumptions and decisions have an owner or explicit disposition."], requiredReferenceCount: 1 },
  PH04: { phase: "PH04", title: "Implementation or reproduction and fix", intent: "Review implementation traceability; bug-fix routes include reproduction and fix context.", reviewCriteria: ["Changes or reproduction/fix notes are linked to the accepted scope.", "The affected components and material deviations are described.", "Implementation review or an explicit review handoff is recorded.", "No deployment or external write is implied by this gate."], requiredReferenceCount: 1 },
  PH05: { phase: "PH05", title: "Verification review", intent: "Review human-supplied verification references; the system does not run or attest tests.", reviewCriteria: ["Verification evidence references are supplied and reviewed by the human reviewer.", "Failures, gaps, or unverified criteria are explicitly dispositioned.", "Regression or impact coverage is considered for the changed scope.", "The reviewer records whether the evidence supports the stated acceptance criteria."], requiredReferenceCount: 1 },
  PH06: { phase: "PH06", title: "Release readiness review", intent: "Review readiness and handoff; this gate does not perform a release.", reviewCriteria: ["The intended release contents and known limitations are identified.", "A rollout, rollback, or recovery approach is documented where applicable.", "Required human approvals and outstanding blockers are identified.", "No deployment, signing, or external action is implied by this gate."], requiredReferenceCount: 1 },
  PH07: { phase: "PH07", title: "Operational observation", intent: "Review an observation plan or human-supplied operational outcome; no monitoring adapter is configured.", reviewCriteria: ["The observation window and responsible owner are identified.", "Expected signals and escalation/handoff conditions are documented.", "Any available operational observations are referenced; unavailable data is stated.", "No live monitoring or production access is implied by this gate."], requiredReferenceCount: 1 },
  PH08: { phase: "PH08", title: "Closure and handoff", intent: "Close the governance record and make remaining work visible.", reviewCriteria: ["Outcome against the accepted scope is summarized.", "Known gaps, residual risks, and deferred work are recorded.", "Ownership and handoff for ongoing work are explicit.", "Relevant decision and evidence references are identified."], requiredReferenceCount: 1 },
};

export interface PhaseGateReview {
  policyVersion: typeof PHASE_GATE_POLICY_VERSION;
  acknowledgedCriteria: string[];
  evidenceReferences: string[];
}

export function validatePhaseGateReview(phase: DelegationPhase, input: unknown): { ok: true; review: PhaseGateReview } | { ok: false; reason: "invalid_review" | "criteria_incomplete" | "references_missing" } {
  if (!input || typeof input !== "object") return { ok: false, reason: "invalid_review" };
  const candidate = input as Record<string, unknown>;
  if (!Array.isArray(candidate.acknowledgedCriteria) || !candidate.acknowledgedCriteria.every((item) => typeof item === "string")
    || !Array.isArray(candidate.evidenceReferences) || !candidate.evidenceReferences.every((item) => typeof item === "string")) {
    return { ok: false, reason: "invalid_review" };
  }
  const policy = PHASE_GATE_POLICIES[phase];
  const acknowledgedCriteria = [...new Set((candidate.acknowledgedCriteria as string[]).map((item) => item.trim()))].sort();
  const expected = [...policy.reviewCriteria].sort();
  if (JSON.stringify(acknowledgedCriteria) !== JSON.stringify(expected)) return { ok: false, reason: "criteria_incomplete" };
  const evidenceReferences = [...new Set((candidate.evidenceReferences as string[]).map((item) => item.trim()))];
  if (evidenceReferences.length < policy.requiredReferenceCount || evidenceReferences.length > 12
    || evidenceReferences.some((item) => !item || item.length > 240 || /[\r\n\u0000-\u001f]/.test(item))) {
    return { ok: false, reason: "references_missing" };
  }
  return { ok: true, review: { policyVersion: PHASE_GATE_POLICY_VERSION, acknowledgedCriteria, evidenceReferences } };
}
