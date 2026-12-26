import "server-only";

/**
 * Cross-feature seam for delegation report engines (the sdlc report
 * builders and the durable-review worker consume them here); engines stay
 * in `infrastructure/`.
 */

export { generateDeepAgentPhaseReview } from "../infrastructure/deepagent-reports";
export {
  admitDurablePhaseReview,
  processNextDurablePhaseReview,
  reconcileDurablePhaseReviews,
} from "../infrastructure/durable-reports";
export { applyFanoutReview } from "../infrastructure/reports";
export { resolvePhaseReviewers } from "../infrastructure/reports-reviewers";
export type { DeepAgentRunPrincipal } from "../infrastructure/deepagent/run-bindings";
