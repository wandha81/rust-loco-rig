/**
 * Delivery context public API (WP2 seed).
 *
 * Currently holds the pure gate-collection constants and the observational
 * cost estimator, extracted verbatim from `src/lib/sdlc-harness`. The rest of
 * the SDLC harness (gates, delegation dispatch, cost ledger, cr-graph) still
 * lives in `src/lib/sdlc-harness` and moves here in later work packages; see
 * the WP checklist in the change request.
 */
export {
  ADVISORY_METHOD,
  ADVISORY_PATH_PREFIX,
  GATE_MAX_ARTIFACTS,
  GATE_MAX_LINKS,
  GATE_MAX_MEMBERS,
  GATE_MAX_REPORTS,
  GATE_MAX_RUNS_PER_SNAPSHOT,
  GATE_MAX_SCOPE_REFS,
  GATE_MAX_TASKS,
} from "./domain/gate-constants";
export {
  ESTIMATE_CONFIDENCE,
  ESTIMATE_METHOD,
  estimateCost,
  type CostEstimate,
  type EstimateUnknownReason,
  type PricingInput,
} from "./domain/cost-estimate";
export {
  STALE_AFTER_HOURS,
  VERDICT_METHOD,
  isWorseningVerdict,
  projectVerdict,
  sumExecutedCounts,
  verdictRank,
  type ProjectVerdictOptions,
  type VerificationVerdict,
} from "./domain/verification";
export type {
  VerificationLinkDTO,
  VerificationRunDTO,
  VerificationSnapshotDTO,
} from "./application/verification-dto";
export {
  RISK_BANDS, RISK_LEVEL_LABEL, RISK_LEVEL_ORDER, RISK_METHOD, RISK_WEIGHTS,
  SLOWDOWN, VELOCITY_SPRINTS, formatWindow, levelAtLeast, projectRisk,
  type DeliveryProjection, type FinishWindow, type ProjectRiskInput,
  type ProjectRiskPhase, type ProjectRiskSprint, type ProjectRiskTask,
  type ProjectedRiskLevel, type RiskFactor,
} from "./domain/projection";
export type { GeneratedPhaseArtifact } from "./domain/phase-artifact";
