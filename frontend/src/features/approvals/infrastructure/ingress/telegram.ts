import "server-only";
import { eq, inArray, lt } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { sha256Hex, type ToolRequestStatus } from "@/ai/tools/contracts";
import { resolveConfiguredToolApprover } from "@/features/tooling";
import { expireToolRequest, getToolRequest } from "@/features/tooling/server/persistence-actions";
import { createToolApprovalExpiryUseCase } from "../../application/expire";
import { submitApprovalDecision, type ToolServiceResult } from "@/features/tooling/server/orchestrator-actions";
import { TOOL_APPROVAL_TTL_MS } from "@/features/approvals/infrastructure/token";
import { telegramHarnessConfig, type TelegramHarnessConfigError } from "@/features/approvals/infrastructure/telegram-config";
import {
  isConfiguredTelegramApprover,
  parseTelegramHarnessCallbackData,
  telegramCallbackRefHash,
} from "@/features/approvals/server/store-actions";

import { createLogger } from "@/platform/logging/logger";

const serverLog = createLogger("features.approvals.infrastructure.ingress.telegram");
const expireIfDue = createToolApprovalExpiryUseCase({
  now: Date.now,
  expire: (input, now) => expireToolRequest(input.requestId, input.argumentsHash, input.principalNameSnapshot, now),
});

/** Telegram retries a webhook for a while; keep dedupe evidence longer than that retry window. */
export const TELEGRAM_UPDATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 500;

export type TelegramHarnessRefusal =
  | "not_configured"
  | "malformed_update"
  | "wrong_user"
  | "unknown_reference"
  | "already_resolved"
  | "expired"
  | "denied"
  | "failed";

export type TelegramHarnessDecisionResult =
  | { kind: "applied"; requestId: string; status: ToolRequestStatus; ack: string }
  | { kind: "duplicate" }
  | { kind: "refused"; reason: TelegramHarnessRefusal; ack: string };

export interface TelegramHarnessUpdateInput {
  updateId: number | string;
  callbackQueryId: string;
  /** Telegram's authenticated numeric user id, never a username or display name. */
  fromId: number;
  chatId?: number | null;
  callbackData: string;
}

/** A generic acknowledgement: it never says which secret, identity or reference failed. */
const GENERIC_REFUSAL_ACK = "This approval could not be applied.";

function refusalAck(reason: TelegramHarnessRefusal): string {
  switch (reason) {
    case "already_resolved":
      return "This request was already decided.";
    case "expired":
      return "This approval window has expired.";
    case "denied":
      return "This request can no longer be approved.";
    default:
      return GENERIC_REFUSAL_ACK;
  }
}

function refused(reason: TelegramHarnessRefusal): TelegramHarnessDecisionResult {
  // Only the category is logged. Never a user id, a reference, a token or an error body.
  serverLog.warn("telegram_harness_decision_refused", { detail: `[telegram-harness] decision refused: ${reason}` });
  return { kind: "refused", reason, ack: refusalAck(reason) };
}

function normalizeUpdateId(value: number | string): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value !== "string" || !/^[1-9]\d{0,19}$/.test(value)) return null;
  return value;
}

function appliedAck(status: ToolRequestStatus, decision: "approved" | "rejected"): string {
  if (decision === "rejected") return "Rejected. Nothing ran.";
  if (status === "succeeded") return "Approved and completed.";
  if (status === "failed") return "Approved, but the tool failed. Review the audit log.";
  return "Approved.";
}

function mapServiceError(
  result: Extract<ToolServiceResult, { ok: false }>,
  currentStatus: string,
): TelegramHarnessRefusal {
  if (result.statusCode === 410) return "expired";
  if (result.statusCode === 403) return "denied";
  if (result.statusCode === 404) return "unknown_reference";
  if (result.statusCode === 409) {
    if (currentStatus !== "awaiting_approval") return "already_resolved";
    if (result.error.toLowerCase().includes("already resolved")) return "already_resolved";
    return "failed";
  }
  return "failed";
}

/**
 * Apply one Telegram callback through the shared harness decision service.
 *
 * The caller (the webhook route) has already validated the webhook secret and handed over the
 * update's authenticated `from.id`. Everything is re-checked here so the function is safe on its
 * own. It never throws for an expected refusal; an unexpected database error is rethrown after
 * the dedupe claim is released so Telegram can retry.
 */
export async function decideTelegramHarnessCallback(
  input: TelegramHarnessUpdateInput,
): Promise<TelegramHarnessDecisionResult> {
  const config = telegramHarnessConfig();
  if (!config.ok) {
    serverLog.warn("telegram_harness_decision_refused", { detail: `[telegram-harness] decision refused: ${config.reason ?? "not_configured"}` });
    return { kind: "refused", reason: "not_configured", ack: GENERIC_REFUSAL_ACK };
  }

  const updateId = normalizeUpdateId(input.updateId);
  if (!updateId) return refused("malformed_update");
  if (!Number.isSafeInteger(input.fromId) || input.fromId <= 0) return refused("malformed_update");
  if (typeof input.callbackQueryId !== "string" || !input.callbackQueryId || input.callbackQueryId.length > 200) {
    return refused("malformed_update");
  }
  const parsed = parseTelegramHarnessCallbackData(input.callbackData);
  if (!parsed) return refused("malformed_update");
  // The notice is sent to the approver's private chat, where chat id equals user id. A callback
  // from any other chat is not the button this deployment sent.
  if (typeof input.chatId === "number" && input.chatId !== input.fromId) return refused("wrong_user");
  if (!isConfiguredTelegramApprover(input.fromId)) return refused("wrong_user");

  const approver = await resolveConfiguredToolApprover().catch(() => null);
  if (!approver) return refused("not_configured");

  // Claim the update before doing any work. The primary key makes a concurrent replay lose this
  // insert; `callback_query_id` is unique as well, so a re-delivered button press cannot slip in
  // under a new update id.
  const claimed = await db
    .insert(s.toolTelegramUpdates)
    .values({
      updateId,
      userId: input.fromId,
      chatId: input.chatId ?? null,
      callbackQueryId: input.callbackQueryId,
      outcome: "received",
      createdAt: new Date(),
    })
    .onConflictDoNothing()
    .returning({ updateId: s.toolTelegramUpdates.updateId });
  if (!claimed.length) return { kind: "duplicate" };

  try {
    const refHash = telegramCallbackRefHash(parsed.ref);
    const [row] = await db
      .select()
      .from(s.toolExecutionRequests)
      .where(eq(s.toolExecutionRequests.telegramCallbackRefHash, refHash))
      .limit(1);
    if (!row) {
      await markOutcome(updateId, "refused");
      return refused("unknown_reference");
    }
    if (row.status !== "awaiting_approval") {
      await markOutcome(updateId, "refused");
      return refused("already_resolved");
    }
    const expiresAt = row.approvalExpiresAt ?? new Date(row.createdAt.getTime() + TOOL_APPROVAL_TTL_MS);
    if (expiresAt.getTime() <= Date.now()) {
      await expireIfDue({
        requestId: row.requestId,
        argumentsHash: row.argumentsHash,
        principalNameSnapshot: row.principalNameSnapshot,
        expiresAt,
      }).catch(() => false);
      await markOutcome(updateId, "refused");
      return refused("expired");
    }

    // A decision-specific hash is the single-use marker. It is not a bearer and cannot be
    // replayed: the orchestrator stores it in `tool_approvals.token_hash` and refuses a reuse.
    const tokenHash = sha256Hex(`tool-telegram-decision:${row.requestId}:${parsed.decision}:${parsed.ref}`);
    const result = await submitApprovalDecision({
      requestId: row.requestId,
      decision: parsed.decision,
      authenticatedApprover: { id: approver.id, name: approver.name, isOperator: true },
      tokenHash,
      argumentsHashAtDecision: row.argumentsHash,
      // The orchestrator stores only a digest of the channel reference.
      channelEvidence: { source: "telegram", channelRef: String(input.fromId) },
      expiresAt,
    });

    if (!result.ok) {
      // A non-ok result can still mean the decision was applied and only the tool execution
      // failed afterwards. Re-read the row so the operator is told what actually happened
      // instead of "could not be applied" for an approval that did run.
      const current = await getToolRequest(row.requestId).catch(() => null);
      if (current && current.status !== "awaiting_approval") {
        await markOutcome(updateId, "applied");
        return {
          kind: "applied",
          requestId: row.requestId,
          status: current.status,
          ack: appliedAck(current.status, parsed.decision),
        };
      }
      const reason = mapServiceError(result, current?.status ?? row.status);
      await markOutcome(updateId, "refused");
      return refused(reason);
    }
    await markOutcome(updateId, "applied");
    return {
      kind: "applied",
      requestId: row.requestId,
      status: result.data.status,
      ack: appliedAck(result.data.status, parsed.decision),
    };
  } catch (error) {
    // Release the claim so Telegram can retry an unexpected failure. A decision that already
    // committed is still protected by the orchestrator's compare-and-set and terminal state.
    await db
      .delete(s.toolTelegramUpdates)
      .where(eq(s.toolTelegramUpdates.updateId, updateId))
      .catch(() => undefined);
    throw error;
  } finally {
    await pruneToolTelegramUpdates().catch(() => undefined);
  }
}

async function markOutcome(updateId: string, outcome: "applied" | "refused"): Promise<void> {
  await db
    .update(s.toolTelegramUpdates)
    .set({ outcome })
    .where(eq(s.toolTelegramUpdates.updateId, updateId))
    .catch(() => undefined);
}

/**
 * Bounded retention for the dedupe table. Rows are not an audit trail; Telegram has long stopped
 * retrying after a week, and the request/decision records remain in their own append-only
 * tables. At most `PRUNE_BATCH` rows are removed per call.
 */
export async function pruneToolTelegramUpdates(
  now: Date = new Date(),
  retentionMs: number = TELEGRAM_UPDATE_RETENTION_MS,
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionMs);
  const stale = await db
    .select({ updateId: s.toolTelegramUpdates.updateId })
    .from(s.toolTelegramUpdates)
    .where(lt(s.toolTelegramUpdates.createdAt, cutoff))
    .limit(PRUNE_BATCH);
  if (!stale.length) return 0;
  const deleted = await db
    .delete(s.toolTelegramUpdates)
    .where(inArray(
      s.toolTelegramUpdates.updateId,
      stale.map((row) => row.updateId),
    ))
    .returning({ updateId: s.toolTelegramUpdates.updateId });
  return deleted.length;
}

export type { TelegramHarnessConfigError };
