import "server-only";

/**
 * Cross-feature seam for approval persistence and delivery (notify routes,
 * meeting workers, and tooling read/write through here); stores stay in
 * `infrastructure/`. Keeps the feature barrel client-safe.
 */
export { deliverToolApprovalChallenge } from "../infrastructure/delivery";
export {
  createApprovalRequest,
  decideApproval,
  getApprovalRequest,
  getApprovalRequestByReference,
  resolveApproval,
  type ApprovalDecisionResult,
  type CreatedApprovalRequest,
} from "../infrastructure/remote-approval-store";
export { pruneApprovalChannelEvents } from "../infrastructure/channel-events";
export { reconcileExpiredRemoteJobClaims } from "../infrastructure/execution-maintenance";
export {
  buildTelegramHarnessCallbackData,
  generateTelegramCallbackRef,
  parseTelegramHarnessCallbackData,
  parseApproverTelegramIds,
  telegramCallbackRefHash,
  toolApproverTelegramIds,
  isConfiguredTelegramApprover,
} from "../infrastructure/tool-approver-telegram";
export {
  deliverToolApprovalTelegram,
  type TelegramApprovalDelivery,
  type TelegramApprovalDeliveryInput,
  type TelegramApprovalSender,
} from "../infrastructure/telegram-delivery";
export { registerPendingApprovalChat } from "../infrastructure/chat-resume";
