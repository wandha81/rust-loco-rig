import "server-only";

/**
 * Cross-feature seam for the delegation dispatch engines (ai tool adapters,
 * meetings fan-out, and the sdlc report builders consume them here);
 * engines stay in `infrastructure/`. Contracts and principal resolution
 * cross through `contract-actions.ts` instead, so gate evidence never
 * pulls the dispatch engine (and its provider gateway) into its graph.
 */

export {
  type DelegationChildOutcome,
  type DelegationDispatchResult,
  MAX_FANOUT_CHILDREN,
  dispatchDelegation,
} from "../infrastructure/dispatch";
export { composeFanoutTranscript } from "../infrastructure/meeting-transcript";
export { resolveMeetingProjectScope } from "../infrastructure/project-scope";
