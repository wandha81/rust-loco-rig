export {
  mayReportCoverage,
  retrievalEvidenceRef,
  validateAuthorizedScope,
} from "./domain/contracts";
export type {
  AuthorizedRetrievalScope,
  CoverageFinding,
  CoverageStatus,
  RetrievalEvidence,
  RetrievalOutcome,
  RetrievalOutcomeStatus,
} from "./domain/contracts";
export {
  EMPTY_STATUS_COUNTS,
  EMPTY_TRUNCATED,
  isExecutionEvidence,
  type Coverage,
  type StatusCounts,
  type Truncated,
  type VerificationExecutor,
  type VerificationFreshness,
  type VerificationRun,
  type VerificationSnapshot,
  type VerificationSourceRef,
  type VerificationStatus,
  type VerificationTarget,
} from "./domain/verification-types";
export {
  DEFAULT_TIMEOUT_MS,
  STALE_AFTER_HOURS,
  isConfigured,
  normalizeVerificationPolicy,
  type VerificationPolicy,
} from "./domain/verification-policy";
