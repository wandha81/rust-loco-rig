import "server-only";

/**
 * Cross-feature seam for chat tool-gate reads (tooling MCP adapters consume
 * them here); gate storage stays in `infrastructure/chat-tool-gates`.
 */
export { getGrantedChatToolNamesForRank } from "../infrastructure/chat-tool-gates";
