/**
 * Tool orchestrator shapes (extracted from `orchestrator.ts`): submission
 * inputs, the authorized principal bundle, service results, and pending-
 * approval revalidation. Leaf module — execution/approvals import from here.
 */
import "server-only";
import * as s from "@/platform/db/schema/index";
import { canonicalJson, sha256Hex, TOOL_TERMINAL_STATUSES, type ToolErrorCategory, type RegisteredToolEntry, type ToolRequestStatus, type ToolSource } from "@/ai/tools/contracts";
import { decide, isKnownToolSource, type ToolPrincipal } from "@/ai/tools/policy";

export interface SubmitToolRequestInput {
  toolName: string;
  toolVersion: number;
  arguments: unknown;
  principal: ToolPrincipal;
  source: ToolSource;
  idempotencyKey: string;
  /**
   * Set only by a trusted server boundary that has already taken the human's decision — the
   * CEO's direct tool console in the office. A direct request keeps every validation, the
   * authorization predicate, the durable request row and the event trail; it only skips the
   * `awaiting_approval` queue, because the operator clicked the tool instead of being asked.
   */
  direct?: boolean;
}

/**
 * The CEO's direct path through the same orchestrator.
 *
 * Nothing here can be reached from the model or from a browser: `runDirectTool` resolves the
 * acting bot from the workspace and only the owner-CEO may use it, and the request is recorded
 * with `source: "system"` and its own event summary so the audit trail says it ran without
 * waiting for an approval decision.
 */

export interface AuthorizedToolPrincipal {
  agentId: number | null;
}

export type ToolServiceResult =
  | { ok: true; data: { requestId: string; status: ToolRequestStatus; requiresApproval?: true; result?: unknown } }
  | { ok: false; error: string; requestId?: string; statusCode?: 400 | 403 | 404 | 409 | 410 };

export type PendingRevalidation =
  | { ok: true; tool: RegisteredToolEntry; args: unknown; argumentsHash: string; principal: ToolPrincipal }
  | { ok: false; error: string; denied: boolean };

/**
 * Re-check a pending request immediately before a human decision is applied (or re-sent).
 *
 * Everything is re-read from current rows: the tool registration, its version, the stored
 * arguments' hash, the current policy for the stored principal and the request's own state. If
 * anything was revoked or drifted, the answer is a refusal — never a best-effort execution.
 */
