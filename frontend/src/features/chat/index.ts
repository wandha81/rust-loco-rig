export {
  SESSION_KEY,
  STALE_CONVERSATION_REFUSAL,
  archiveConversation,
  renameConversation,
  steerConversation,
} from "./application/conversations";
export type { ArchivedResult, ConversationPorts, NamedResult, StaffChatPrincipal, SteerResult } from "./application/conversations";
export { beginStaffChatTurn } from "./application/chat-turn";
export type { BeginChatTurnResult, ChatTurnPorts, ChatTurnSession } from "./application/chat-turn";
export { CHAT_TOOL_GATE_OWNER_REFUSAL, saveChatToolGates } from "./application/chat-tool-gates";
export type { ChatToolGatePorts } from "./application/chat-tool-gates";
export { FEEDBACK_PURPOSE, archiveFeedback } from "./application/chat-feedback";
export type { FeedbackPorts } from "./application/chat-feedback";
export { isSessionKey, staffSessionIsVisibleTo } from "./domain/session";

// NOTE: chat persistence stores (messages, context/memory, sessions) are
// deliberately NOT re-exported here — they are server-only. Cross-feature
// callers use the `server/store-actions` seam; client components import this
// barrel for domain/application values only.

export type {
  ChatDecisionContextDTO,
  ChatMessageDTO,
  ChatSessionDTO,
  ChatSessionViewDTO,
  ChatVerifiedDecision,
} from "./domain/chat-dto";
export { DEFAULT_MASTER_PROMPT, buildStaffChatSystemPrompt, buildSystemPrompt, localStaffChatAnswer, staffChatContextBlock } from "./application/staff-chat-prompt";
export { parseChatFeedbackInput, chatFeedbackCutoff, feedbackTargetForSegment, buildChatFeedbackSummary, emptyChatFeedbackSummary, CHAT_FEEDBACK_KINDS, type ChatFeedbackKind, CHAT_FEEDBACK_TARGET_KINDS, type ChatFeedbackTargetKind, CHAT_FEEDBACK_RETENTION_DAYS, CHAT_FEEDBACK_MAX_ROWS, CHAT_FEEDBACK_MAX_TARGET_CHARS, CHAT_FEEDBACK_MAX_EVENTS_PER_MESSAGE, CHAT_FEEDBACK_RATE_LIMIT, type ChatFeedbackInputDTO, type ChatFeedbackParseResult, type ChatFeedbackRowLike, type ChatFeedbackTargetCount, type ChatFeedbackSummaryDTO } from "./domain/feedback";
export { safeChatLink, safeInternalPath, isInternalChatHref, parseChatContent, type ChatContentSegment, type ChatVerifiedActions, type ChatVerifiedDecisionDTO, type ChatVerifiedDecisions, type ChatParsedContent, CHAT_RENDER_MAX_CHARS, CHAT_LINK_MAX_CHARS, CHAT_LINK_LABEL_MAX_CHARS } from "./domain/inline-actions";
export { chatQuickResponses, parseChatQuickResponses, type ChatQuickResponse, type ChatQuickResponseEnv, CHAT_QUICK_RESPONSE_LABEL_MAX_CHARS, CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS } from "./domain/quick-responses";
export { DIRECTIVE_MAX, PROMPT_LAYERS, STEER_MAX, STEER_PRESETS, TITLE_MAX, cleanSteerText, hasNoToolsDirective, steerRejection, titleFromMessage, type SteerPreset } from "./domain/session";
export { MAX_CHAT_SUGGESTED_TOOLS, preferredToolPromptHint, suggestChatTools, toolSuggestionPromptHint, type ChatAvailableTool, type ChatSuggestedTool } from "./domain/chat-tool-suggestions";
