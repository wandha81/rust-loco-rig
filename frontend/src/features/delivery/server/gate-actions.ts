import "server-only";

/**
 * Cross-feature seam for SDLC gate evaluation (projects phase services and
 * the delivery gate panel consume them here); engines stay in
 * `infrastructure/gates/` with criteria in `domain/gates/`.
 */

export {
  isGatePhase,
} from "../domain/gates/criteria";
export {
  type GateDossier,
  composeGateDossier,
} from "../infrastructure/gates/dossier";
export {
  type GateFinding,
  evaluateGate,
} from "../infrastructure/gates/evaluate";
export {
  collectGateEvidence,
} from "../infrastructure/gates/evidence";
export {
  phaseGatesEnabled,
  riskAcceptanceEnabled,
} from "../infrastructure/gates/flags";
export {
  type PhaseGateAuthority,
  guardPhaseCompletion,
} from "../infrastructure/gates/guard";
export {
  GATE_DECISION_MAX_TTL_MS,
  GATE_RISK_MAX_TTL_MS,
  type GateActor,
  type GateScope,
  appendGateDecision,
  appendRiskAcceptance,
  assertAcceptanceMatchesFinding,
  boundedGateReason,
  decisionEvaluationJson,
  isValidGateDigest,
  parseGateScope,
  revokeGateDecision,
  revokeRiskAcceptance,
} from "../infrastructure/gates/ledger";
export {
  ADVISORY_MAX_BYTES,
  ADVISORY_MAX_HISTORY,
  MAX_ADVISORY_REPAIRS,
  parseAdvisoryGrade,
  resolveReviewerSeparation,
} from "../infrastructure/gates/review";
