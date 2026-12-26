/**
 * Refusal copy for meeting-caller resolutions. Split from `../application/caller`
 * because the `operator_missing` wording reuses the platform operator-resolution
 * copy verbatim; everything else about caller resolution is pure application logic.
 */
import { operatorResolutionError } from "@/platform/auth/operator-wording";
import type { OperatorResolutionState } from "@/platform/auth/ceo";
import { isRank, rankLabel } from "@/shared/rank";
import type { MeetingCallerRefusal } from "../application/caller";

/**
 * The refusal copy. The `operator_missing` case reuses `operatorResolutionError` **verbatim**, so
 * the sentence the operator path has always shown does not change.
 */
export function meetingCallerErrorMessage(
  refusal: MeetingCallerRefusal,
  context: { operation: string; operatorState: OperatorResolutionState },
): string {
  switch (refusal.reason) {
    case "operator_missing":
      return operatorResolutionError(context.operatorState, context.operation);
    case "no_acting_bot":
      return `No ${refusal.role === "manager" ? "Manager" : "CTO"} bot is on the roster to ${context.operation}. Staff one, or switch the acting view.`;
    case "ambiguous_cto":
      return `The roster has ${refusal.candidateIds.length} CTO bots, so the server will not guess which one convenes. Keep exactly one CTO, or switch to the IT Management view.`;
    case "retired_acting_bot":
      return `The bot this acting view convenes as is retired, so it cannot ${context.operation}. Choose another bot for that view.`;
    case "rank_not_allowed": {
      const label = isRank(refusal.rank) ? rankLabel(refusal.rank) : refusal.rank;
      return `This acting view resolves to a ${label} bot, and only a Manager, CTO, CFO or COO may ${context.operation}.`;
    }
  }
}
