import "server-only";

/**
 * Cross-feature seam for the chat persistence stores: employee chat reuses
 * the message/context stores, which stay chat-owned behind this public API.
 * Kept off the barrel so client components can import `@/features/chat`
 * values without dragging server-only infrastructure into the bundle.
 */
export { chatMessageRepository } from "../infrastructure/messages";
export type { ChatMessageRow, InsertChatMessage } from "../infrastructure/messages";
export { getConversationMemory, getMasterPrompt, refreshConversationMemory } from "../infrastructure/chat-context";
export { staffChatSessionRepository } from "../infrastructure/chat-sessions";
