import "server-only";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { getGrantedChatToolNamesForRank } from "@/features/chat/server/tool-gate-actions";
import { activeMcpAgent, authenticateMcpAgentToken } from "./mcp-auth";
import { createRimoraMcpServer, MCP_SCOPE_CONFIG, newMcpRequestScope, type McpServerScope } from "./mcp-server";
import { envValue } from "@/platform/config/env";

/**
 * Start a local stdio server bound to the bot in MCP_AGENT_TOKEN. `serveStdio` owns the
 * connection era: the opening exchange selects 2026-07-28 (via `server/discover`) or the
 * legacy 2025 handshake, and exactly one server instance from the factory is pinned for the
 * connection. stdout stays strictly newline-delimited JSON-RPC; diagnostics go to stderr.
 */
export async function startMcpStdioFromEnvironment(options?: { scope?: McpServerScope }): Promise<void> {
  const authentication = await authenticateMcpAgentToken(envValue("MCP_AGENT_TOKEN"));
  if (!authentication.ok) {
    throw new Error(authentication.reason === "not_configured" ? "MCP_AUTH_SECRET is not configured." : "MCP_AGENT_TOKEN is invalid or inactive.");
  }

  const scope = options?.scope ?? "all";
  const scopeConfig = MCP_SCOPE_CONFIG[scope];
  const allowedCapabilities = scopeConfig.allowedCapabilities ? new Set(scopeConfig.allowedCapabilities) : undefined;

  const agentId = authentication.agent.id;
  const requestScope = newMcpRequestScope(`stdio:${scope}:${agentId}`);
  serveStdio(() => {
    return createRimoraMcpServer(async () => {
      // Retirement and the rank-wide chat grant are re-read for every JSON-RPC request.
      const agent = await activeMcpAgent(agentId).catch(() => null);
      if (!agent) return null;
      const allowedToolNames = await getGrantedChatToolNamesForRank(agent.rank).catch(() => new Set<string>());
      return {
        principal: { agentId: agent.id, source: "mcp", trustTier: "standard" },
        allowedToolNames,
        ...(allowedCapabilities ? { allowedCapabilities } : {}),
        idempotencyScope: requestScope,
      };
    }, { scope });
  });
}
