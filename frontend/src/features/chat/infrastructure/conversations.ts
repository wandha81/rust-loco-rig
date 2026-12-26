import "server-only";
import { staffChatSessionRepository } from "./chat-sessions";

/** The scoped staff session repository, bound where the conversation ports are consumed. */
export const conversationRepository = staffChatSessionRepository;
