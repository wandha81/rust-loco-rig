/** Shared storage/wire vocabulary; runtime policy and validation remain in tooling/contracts. */
export type ToolSource = "ai" | "mcp" | "email" | "telegram" | "system";

export type ToolTrustTier = "standard" | "operator_direct";

export interface ToolPrincipal {
  agentId: number | null;
  source: ToolSource;
  trustTier?: ToolTrustTier;
}

export type ToolRequestStatus =
  | "received"
  | "awaiting_approval"
  | "approved"
  | "running"
  | "succeeded"
  | "failed"
  | "denied"
  | "rejected"
  | "expired";

export type ToolErrorCategory = "http_4xx" | "denied" | "timeout" | "validation" | "not_found" | "conflict" | "internal";

export type ToolRisk = "read" | "write" | "destructive";

export type ToolApproval = "never" | "required" | "policy";

/** Browser-safe tool request vocabulary values; runtime policy and server-only hashing stay in tooling contracts. */
export const TOOL_SOURCES = ["ai", "mcp", "email", "telegram", "system"] as const;

export const TOOL_REQUEST_STATUSES = [
  "received",
  "awaiting_approval",
  "approved",
  "running",
  "succeeded",
  "failed",
  "denied",
  "rejected",
  "expired",
] as const;

export const TOOL_REQUEST_STATUS_LABEL: Record<ToolRequestStatus, string> = {
  received: "Received",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  denied: "Denied",
  rejected: "Rejected",
  expired: "Expired",
};

export const TOOL_TERMINAL_STATUSES = ["succeeded", "failed", "denied", "rejected", "expired"] as const satisfies readonly ToolRequestStatus[];
