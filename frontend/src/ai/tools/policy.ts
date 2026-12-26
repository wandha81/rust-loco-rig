import type { RegisteredToolEntry } from "@/ai/tools/contracts";
import type { ToolPrincipal, ToolSource, ToolTrustTier } from "@/shared/tooling";
import {
  sdlcDelegationMasterEnabled,
  toolCapabilityFlagEnabled,
  toolHarnessEnabled,
} from "@/platform/config/tool-flags";

export type { ToolPrincipal, ToolSource, ToolTrustTier };


export interface PolicyDecision {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
}

function capabilityEnabled(capability: string): boolean {
  return toolCapabilityFlagEnabled(capability);
}

/**
 * Policy table: the harness flag denies every request; capability flags gate their
 * registered tools; reads run without approval; every write/destructive action requires
 * a human decision. The CEO tools console skips the queue only through the server-asserted
 * `direct` flag on `submitToolRequest`, never through a model-chosen trust tier.
 */
export function decide(
  tool: RegisteredToolEntry | undefined,
  principal: ToolPrincipal,
  _args: unknown,
): PolicyDecision {
  if (!toolHarnessEnabled()) {
    return { allowed: false, requiresApproval: false, reason: "Tool harness disabled." };
  }
  if (!tool) return { allowed: false, requiresApproval: false, reason: "Tool not found." };
  // A delegation surface is also gated by the SDLC delegation master switch, not only by its own
  // capability flag. Enforcing it here (rather than inside the tool) is what keeps the plan tool
  // out of the advertised tool list and out of the chat loop when the master gate is off:
  // advertisement, the MCP server and the orchestrator all ask this one function.
  if (tool.capability === "delegation" && !sdlcDelegationMasterEnabled()) {
    return { allowed: false, requiresApproval: false, reason: "Delegation is disabled." };
  }
  if (!capabilityEnabled(tool.capability)) {
    const label =
      tool.capability === "files"
        ? "File"
        : tool.capability === "database"
          ? "Database"
          : tool.capability === "cli"
            ? "CLI"
            : tool.capability === "http"
              ? "HTTP"
              : tool.capability === "delegation"
                ? "Delegation"
                : tool.capability === "rimora"
                  ? "RIMORA API"
                  : tool.capability === "github"
                    ? "GitHub"
                    : tool.capability === "jira"
                      ? "Jira"
                      : tool.capability === "google_drive"
                        ? "Google Drive"
                        : "Tool";
    return { allowed: false, requiresApproval: false, reason: `${label} capability disabled.` };
  }
  if (tool.risk === "read") {
    return { allowed: true, requiresApproval: false, reason: "Read capability granted." };
  }
  return { allowed: true, requiresApproval: true, reason: "Mutation requires operator approval." };
}

export function isKnownToolSource(value: unknown): value is ToolSource {
  return value === "ai" || value === "mcp" || value === "email" || value === "telegram" || value === "system";
}
