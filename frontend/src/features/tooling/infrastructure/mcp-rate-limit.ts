import { db } from "@/platform/db/client";
import { rateLimitBuckets } from "@/platform/db/schema/index";
import { rateLimitKey, takeRateLimitSlot } from "@/features/identity";

const WINDOW_MS = 60_000;
export const MCP_TOOL_CALLS_PER_MINUTE = 30;

/** Durable per-agent quota shared by all workers; identity is hashed by the limiter boundary. */
export async function takeMcpToolCallSlot(agentId: number, now = Date.now()): Promise<boolean> {
  if (!Number.isSafeInteger(agentId) || agentId < 1 || !Number.isFinite(now)) return false;
  try {
    const slot = await takeRateLimitSlot({
      scope: "mcp-tools",
      identity: rateLimitKey("mcp-agent", String(agentId)),
      limit: MCP_TOOL_CALLS_PER_MINUTE,
      windowMs: WINDOW_MS,
      now,
    });
    return slot.allowed;
  } catch {
    return false;
  }
}

/** Test-only reset; never exposed to a request. */
export async function clearMcpToolCallLimits(): Promise<void> {
  await db.delete(rateLimitBuckets);
}
