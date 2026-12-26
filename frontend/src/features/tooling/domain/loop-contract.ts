import type { ToolRisk } from "@/shared/tooling";
import { TOOL_TERMINAL_STATUSES } from "@/shared/tooling";

export type ToolLoopOutcomeStatus =
  | "succeeded"
  | "failed"
  | "awaiting_approval"
  | "denied"
  | "rejected"
  | "expired"
  | "pending"
  | "skipped";

/** One tool call as the chat turn saw it. Arguments and results are never included. */
export interface ToolLoopOutcome {
  name: string;
  status: ToolLoopOutcomeStatus;
  requestId?: string;
  /** Bounded error text safe to show the user (≤300 characters). */
  error?: string;
  /** True when the email approval notice actually reached a configured approver's inbox. */
  approvalEmailSent?: boolean;
  /** True when the Telegram approval notice actually reached a configured approver's chat. */
  approvalTelegramSent?: boolean;
}

/** One-line summary for the chat response and the approval notice. */
export function describeToolOutcomes(outcomes: ToolLoopOutcome[]): string {
  if (!outcomes.length) return "";
  const ran = outcomes.filter((o) => o.status === "succeeded");
  const pending = outcomes.filter((o) => o.status === "awaiting_approval" || o.status === "pending");
  const failed = outcomes.filter((o) => o.status === "failed" || o.status === "denied" || o.status === "rejected" || o.status === "expired");
  const parts: string[] = [];
  if (ran.length) parts.push(`${ran.length} tool ${ran.length === 1 ? "call ran" : "calls ran"}`);
  if (pending.length) parts.push(`${pending.length} awaiting the operator`);
  if (failed.length) parts.push(`${failed.length} refused`);
  return parts.join(", ");
}

export function isTerminalOutcome(status: ToolLoopOutcomeStatus): boolean {
  return (TOOL_TERMINAL_STATUSES as readonly string[]).includes(status);
}

/** Which capability a tool belongs to, for the flag lines in the guide. */
export function riskPhrase(risk: ToolRisk): string {
  if (risk === "read") return "reads without approval";
  if (risk === "write") return "writes only after a human approval";
  return "destructive actions are not registered";
}

