import "server-only";

/**
 * Cross-feature seam for the in-process MCP client (the chat tool loop
 * connects through here); transport stays in `infrastructure/mcp-client`.
 * Kept off the feature barrel: the barrel is imported by the AI adapters,
 * and re-exporting the MCP stack there closed dependency cycles through
 * the still-legacy harness/service-bindings web.
 */
export { connectInProcessMcpClient, type InProcessMcpClient } from "../infrastructure/mcp-client";
