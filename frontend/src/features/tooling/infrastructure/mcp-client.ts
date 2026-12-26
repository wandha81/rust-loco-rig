import "server-only";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { ToolPrincipal } from "@/ai/tools/policy";
import { createRimoraMcpServer, newMcpRequestScope, type McpToolAccess } from "./mcp-server";

export interface InProcessMcpClient {
  client: Client;
  close(): Promise<void>;
}

/**
 * Give each bot turn its own real MCP client/server pair. The immutable access closure binds the
 * caller to that bot; fresh pairs avoid carrying identity or challenge state across turns.
 *
 * The linked in-memory pair speaks the 2025-era protocol — v2's in-memory transport connects
 * legacy-era instances only, which is sufficient for the internal chat loop (both sides are our
 * own code and share no wire). 2026-07-28 traffic is exercised over Streamable HTTP instead;
 * see tests/contract/mcp-2026-compliance.test.mjs.
 */
export async function connectInProcessMcpClient(input: {
  principal: ToolPrincipal;
  allowedToolNames?: ReadonlySet<string>;
  turnId: string;
}): Promise<InProcessMcpClient> {
  const access: McpToolAccess = {
    principal: input.principal,
    allowedToolNames: input.allowedToolNames,
    idempotencyScope: newMcpRequestScope(`chat:${input.turnId}`),
  };
  const server = createRimoraMcpServer(async () => access);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({
    name: `rimora-bot-${input.principal.agentId ?? "system"}`,
    version: "1.0.0",
  }, { capabilities: {} });

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return {
      client,
      async close() {
        await Promise.allSettled([client.close(), server.close()]);
      },
    };
  } catch (error) {
    await Promise.allSettled([client.close(), server.close()]);
    throw error;
  }
}
