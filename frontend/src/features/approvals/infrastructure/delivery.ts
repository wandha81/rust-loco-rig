import "server-only";
import { and, eq, inArray, lt } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { sendApprovalEmail, isSmtpConfigured } from "@/features/notifications";
import { notificationLog } from "@/platform/db/schema/index";
import { notifyToolApprovalPending } from "@/features/notifications";
import { createApprovalDeliveryUseCase, type ApprovalDeliveryRequest } from "@/features/approvals/application/delivery";
import {
  TOOL_APPROVAL_TTL_MS,
  hashApprovalToken,
  signApprovalToken,
  toolApproverEmails,
  toolApprovalAppUrl,
  type ToolApprovalTokenDecision,
} from "@/features/approvals/infrastructure/token";
import { approvalSummary } from "@/features/approvals/application/preview";
import { envSnapshot } from "@/platform/config/env";

/**
 * Email delivery of a harness approval challenge (M2).
 *
 * Order of operations, and why:
 *   1. The request is already persisted as `awaiting_approval` by the orchestrator, so a mail
 *      failure can never lose the request.
 *   2. A challenge is signed per decision and only its hash is stored on the request row, before
 *      any network call. A stored hash with no mail is a request the operator can still resolve
 *      from the console; a mailed link with no stored hash would be a link nobody can redeem.
 *   3. Delivery is best-effort and bounded. A failure writes one `notification_log` row and
 *      never changes the request's state.
 *
 * The module is imported with `await import(...)` from the chat loop, so neither the database nor
 * Nodemailer is loaded on a turn that requests no tool.
 */

function approvalLink(requestId: string, token: string): string {
  return `${toolApprovalAppUrl()}/tool-approvals/${encodeURIComponent(requestId)}?token=${encodeURIComponent(token)}`;
}

interface RequestRow {
  requestId: string;
  toolName: string;
  toolVersion: number;
  principalNameSnapshot: string;
  argumentsHash: string;
  createdAt: Date;
}

/**
 * Sign, store and mail the two challenges for one pending request.
 *
 * Storing the hashes happens through the same conditional update that keeps the row in
 * `awaiting_approval`, so a decision that landed concurrently is not overwritten.
 */
const deliverApprovalChallenge = createApprovalDeliveryUseCase({
  recipients: () => toolApproverEmails(envSnapshot()),
  sign: signApprovalToken,
  hash: hashApprovalToken,
  storeChallenge: async ({ requestId, approveHash, rejectHash, expiresAt }) => {
    const stored = await db
      .update(s.toolExecutionRequests)
      .set({
        approvalTokenHash: approveHash,
        approvalRejectTokenHash: rejectHash,
        approvalExpiresAt: expiresAt,
        approvalChannel: "email",
      })
      .where(and(
        eq(s.toolExecutionRequests.requestId, requestId),
        eq(s.toolExecutionRequests.status, "awaiting_approval"),
      ))
      .returning({ requestId: s.toolExecutionRequests.requestId });
    return stored.length > 0;
  },
  expire: async (request) => {
    await expirePendingRequest(request.requestId, request.argumentsHash, request.principalNameSnapshot);
  },
  emailReady: isSmtpConfigured,
  sendEmail: sendApprovalEmail,
  recordDelivery,
  notifyPending: async (request, expiresAt) => {
    await notifyToolApprovalPending({
      requestId: request.requestId,
      toolName: request.toolName,
      toolVersion: request.toolVersion,
      principalName: request.principalNameSnapshot,
      expiresAt,
      agentId: await ownerAgentId().catch(() => null),
    });
  },
  summary: approvalSummary,
  approvalUrl: toolApprovalAppUrl,
  ttlMs: TOOL_APPROVAL_TTL_MS,
  now: () => Date.now(),
});

export type ToolApprovalDelivery = import("@/features/approvals/application/delivery").ApprovalDeliveryResult;

export async function deliverToolApprovalChallenge(request: RequestRow): Promise<ToolApprovalDelivery> {
  return deliverApprovalChallenge(request);
}

async function ownerAgentId(): Promise<number | null> {
  const [row] = await db
    .select({ agentId: s.authUsers.agentId })
    .from(s.authUsers)
    .where(eq(s.authUsers.isOperator, true))
    .limit(1);
  return row?.agentId ?? null;
}

/**
 * One append-only delivery record. The recipient is reduced to a digest and the body is the
 * bounded summary — never a link, a token or the tool arguments.
 */
async function recordDelivery(
  request: RequestRow,
  recipients: string[],
  ok: boolean,
  error: string | undefined,
): Promise<void> {
  try {
    await db.insert(notificationLog).values({
      channel: "email",
      recipient: recipients.length === 1 ? recipients[0] : `${recipients.length} approvers`,
      category: "tool_approval",
      title: `Approval notice: ${request.toolName} v${request.toolVersion}`.slice(0, 200),
      body: approvalSummary(request.toolName, request.principalNameSnapshot),
      href: `/tool-approvals/${request.requestId}`,
      dedupeKey: `email:tool_approval:${request.requestId}:${Date.now()}`,
      status: ok ? "sent" : "failed",
      error: error ? error.slice(0, 500) : null,
    });
  } catch {
    // Delivery evidence is diagnostic; it must not fail the caller either.
  }
}

/**
 * Mark pending requests whose approval window has passed as `expired`. Called lazily from the
 * approval page and the chat loop's pending summary, so no scheduler is required.
 */
export async function expireStaleToolRequests(now: Date = new Date()): Promise<number> {
  const stale = await db
    .select({ requestId: s.toolExecutionRequests.requestId, argumentsHash: s.toolExecutionRequests.argumentsHash, principalNameSnapshot: s.toolExecutionRequests.principalNameSnapshot })
    .from(s.toolExecutionRequests)
    .where(and(
      eq(s.toolExecutionRequests.status, "awaiting_approval"),
      lt(s.toolExecutionRequests.approvalExpiresAt, now),
    ))
    .limit(50);
  let expired = 0;
  for (const row of stale) {
    const changed = await expirePendingRequest(row.requestId, row.argumentsHash, row.principalNameSnapshot, now);
    if (changed) expired += 1;
  }
  return expired;
}

/** Expire exactly one pending request, with the same event trail a decision writes. */
export async function expirePendingRequest(
  requestId: string,
  argumentsHash: string,
  principalNameSnapshot: string,
  now: Date = new Date(),
): Promise<boolean> {
  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(s.toolExecutionRequests)
      .set({ status: "expired", completedAt: now, updatedAt: now, errorCategory: null })
      .where(and(
        eq(s.toolExecutionRequests.requestId, requestId),
        eq(s.toolExecutionRequests.status, "awaiting_approval"),
      ))
      .returning({ requestId: s.toolExecutionRequests.requestId, toolName: s.toolExecutionRequests.toolName });
    if (!row) return false;
    await tx.insert(s.toolExecutionEvents).values({
      requestId,
      fromStatus: "awaiting_approval",
      toStatus: "expired",
      actorId: null,
      actorNameSnapshot: principalNameSnapshot.slice(0, 120) || "System",
      summary: `${row.toolName} approval window closed without a decision.`.slice(0, 300),
      argumentsHash,
      createdAt: now,
    });
    return true;
  });
  return result;
}

/** Pending requests, newest first — used by the approval page list and the chat pending summary. */
export async function pendingToolRequests(limit = 20) {
  return db
    .select()
    .from(s.toolExecutionRequests)
    .where(inArray(s.toolExecutionRequests.status, ["awaiting_approval"]))
    .orderBy(s.toolExecutionRequests.createdAt)
    .limit(Math.min(Math.max(limit, 1), 50));
}
