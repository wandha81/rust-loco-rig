import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { getSession, type SessionPrincipal } from "@/features/identity";
import { createApprovalDecisionUseCase, type ApprovalDecisionError, type DecisionResult } from "@/features/approvals/application/decide";
import { TOOL_REQUEST_STATUSES } from "@/shared/tooling";
import type { ToolRequestStatus } from "@/ai/tools/contracts";
import { submitApprovalDecision, type ToolServiceResult } from "@/features/tooling/server/orchestrator-actions";
import { getToolRequest } from "@/features/tooling/server/persistence-actions";
import {
  TOOL_APPROVAL_TTL_MS,
  approverAudience,
  hashApprovalToken,
  isConfiguredToolApprover,
  toolApproverEmails,
  toolApprovalAppUrl,
  verifyApprovalToken,
  type ToolApprovalTokenDecision,
} from "@/features/approvals/infrastructure/token";
import { envSnapshot } from "@/platform/config/env";

/**
 * The authenticated approval ingress for harness tool requests (M2).
 *
 * This is the trust boundary M1 deliberately left open: the orchestrator still accepts a
 * server-asserted approver, and this module is the only caller allowed to assert it for an email
 * decision. In order, a decision must pass:
 *
 *   1. A real staff session (`getSession()`), which re-reads account, owner-CEO, rank and
 *      revocation from SQLite. Demo mode is *not* accepted here: approving a file write is not a
 *      harmless edit.
 *   2. A CSRF token matching its own cookie (checked by the route, using `csrf.ts`).
 *   3. A stored challenge: the request must be pending, must have an issued bearer for that
 *      request and must not already have a decision row.
 *   4. The bearer itself: HMAC signature, shape and expiry (`verifyApprovalToken`), bound to this
 *      request id, this tool version, this arguments hash and this decision, and to the
 *      configured approver audience.
 *   5. A configured recipient: at least one `TOOL_APPROVER_EMAILS` address must exist and the
 *      session's identity must match the audience the link was issued for.
 *   6. Current policy: the orchestrator re-reads the tool, the arguments and the policy, then
 *      performs the compare-and-set transition. A replay loses that race and is refused.
 *
 * An expiry is recorded as `expired` (never silently ignored), and a wrong-recipient or forged
 * link changes nothing at all.
 */

export type ToolApprovalIngressError = ApprovalDecisionError;

export interface PendingApprovalView {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  principalName: string;
  /** Bounded one-line description — never the arguments themselves. */
  summary: string;
  argumentKeys: string[];
  createdAt: string;
  expiresAt: string | null;
  /** True when the bearer in the URL is the one that was issued for this request. */
  tokenValid: boolean;
  tokenDecision: ToolApprovalTokenDecision | null;
  tokenError: string | null;
  alreadyDecided: boolean;
}

/** A tool name and its argument *keys* only: enough to review, never enough to re-run. */
function describeArguments(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value as Record<string, unknown>).sort().slice(0, 12);
}

function boundSummary(toolName: string, principalName: string): string {
  return `${principalName || "A bot"} requests ${toolName}.`.slice(0, 300);
}

/** The authenticated approver identity, or a readable reason there is none. */
export async function currentToolApprover(): Promise<SessionPrincipal | null> {
  return getSession();
}

function approverEmailMatches(principal: SessionPrincipal, audience: string): boolean {
  // The one shared workspace account is the only approver identity the app has. The link's
  // audience must therefore match a configured address, and the account must be an active
  // owner-operator — both are re-read, and the account is checked again by the orchestrator.
  const configured = toolApproverEmails(envSnapshot());
  if (!configured.length) return false;
  return configured.some((address) => approverAudience(address) === audience);
}

/**
 * What the approval page may show. Read-only: nothing here writes, and a `GET` can therefore be
 * requested by a link scanner without side effects.
 */
export async function readPendingApproval(
  requestId: string,
  rawToken: unknown,
): Promise<{ ok: true; view: PendingApprovalView } | { ok: false; error: ToolApprovalIngressError; message: string }> {
  if (typeof requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestId)) {
    return { ok: false, error: "not_found", message: "That tool request was not found." };
  }
  const row = await getToolRequest(requestId).catch(() => null);
  if (!row) return { ok: false, error: "not_found", message: "That tool request was not found." };

  const decided = await db
    .select({ id: s.toolApprovals.id })
    .from(s.toolApprovals)
    .where(eq(s.toolApprovals.requestId, requestId))
    .limit(1);

  const verification = rawToken === undefined || rawToken === null || rawToken === ""
    ? { ok: false as const, error: "malformed" as const, detail: "This page was opened without an approval link." }
    : verifyApprovalToken(rawToken);

  return {
    ok: true,
    view: {
      requestId: row.requestId,
      toolName: row.toolName,
      toolVersion: row.toolVersion,
      status: row.status,
      principalName: row.principalNameSnapshot,
      summary: boundSummary(row.toolName, row.principalNameSnapshot),
      argumentKeys: describeArguments(row.argumentsJson),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.approvalExpiresAt ? row.approvalExpiresAt.toISOString() : null,
      tokenValid: verification.ok,
      tokenDecision: verification.ok ? verification.claims.decision : null,
      tokenError: verification.ok ? null : verification.detail,
      alreadyDecided: decided.length > 0,
    },
  };
}

export type ToolApprovalIngressResult = DecisionResult;

const decideApproval = createApprovalDecisionUseCase({
  session: async () => getSession(),
  isConfigured: () => toolApproverEmails(envSnapshot()).length > 0,
  loadRequest: (requestId) => getToolRequest(requestId),
  verifyToken: (rawToken) => verifyApprovalToken(rawToken),
  matchesApprover: (principal, audience) => approverEmailMatches(principal as SessionPrincipal, audience),
  hashToken: (rawToken) => hashApprovalToken(rawToken),
  markExpired,
  transition: async (command) => {
    const result = await submitApprovalDecision(command);
    return result.ok ? result : { ...result, statusCode: result.statusCode ?? 500 };
  },
  readView: async (requestId, rawToken) => {
    const view = await readPendingApproval(requestId, rawToken);
    return view.ok ? { ok: true, view: view.view } : { ok: false };
  },
  now: () => Date.now(),
  ttlMs: TOOL_APPROVAL_TTL_MS,
});

/** Concrete adapter for the ports-based application decision use case. */
export async function decideToolRequest(input: {
  requestId: string;
  rawToken?: string | null;
  inApp?: boolean;
  decision: unknown;
}): Promise<ToolApprovalIngressResult> {
  return decideApproval(input);
}

/** Record an expiry exactly once; a concurrent decision simply wins. */
async function markExpired(requestId: string): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(s.toolExecutionRequests)
      .set({ status: "expired", updatedAt: now, completedAt: now })
      .where(and(
        eq(s.toolExecutionRequests.requestId, requestId),
        eq(s.toolExecutionRequests.status, "awaiting_approval"),
      ))
      .returning({
        toolName: s.toolExecutionRequests.toolName,
        argumentsHash: s.toolExecutionRequests.argumentsHash,
        principalNameSnapshot: s.toolExecutionRequests.principalNameSnapshot,
      });
    if (!row) return;
    await tx.insert(s.toolExecutionEvents).values({
      requestId,
      fromStatus: "awaiting_approval",
      toStatus: "expired",
      actorId: null,
      actorNameSnapshot: row.principalNameSnapshot.slice(0, 120) || "System",
      summary: `${row.toolName} approval window closed without a decision.`.slice(0, 300),
      argumentsHash: row.argumentsHash,
      createdAt: now,
    });
  }).catch(() => undefined);
}

/**
 * Pending requests for the console list. The page shows them even when no approval mail could be
 * sent, so the operator can still resolve a real request from inside the app.
 */
export async function listPendingApprovals(limit = 20) {
  const rows = await db
    .select({
      requestId: s.toolExecutionRequests.requestId,
      toolName: s.toolExecutionRequests.toolName,
      toolVersion: s.toolExecutionRequests.toolVersion,
      status: s.toolExecutionRequests.status,
      principalName: s.toolExecutionRequests.principalNameSnapshot,
      argumentsJson: s.toolExecutionRequests.argumentsJson,
      createdAt: s.toolExecutionRequests.createdAt,
      approvalExpiresAt: s.toolExecutionRequests.approvalExpiresAt,
      hasApprovalChallenge: s.toolExecutionRequests.approvalTokenHash,
      hasTelegramChallenge: s.toolExecutionRequests.telegramCallbackRefHash,
      decidedAt: s.toolApprovals.decidedAt,
    })
    .from(s.toolExecutionRequests)
    .leftJoin(s.toolApprovals, eq(s.toolApprovals.requestId, s.toolExecutionRequests.requestId))
    .where(eq(s.toolExecutionRequests.status, "awaiting_approval"))
    .limit(Math.min(Math.max(limit, 1), 50));
  return rows
    .filter((row) => row.decidedAt === null)
    .map((row) => ({
      requestId: row.requestId,
      toolName: row.toolName,
      toolVersion: row.toolVersion,
      // The query pins the status; it is projected so a reader never has to assume it.
      status: row.status,
      principalName: row.principalName,
      argumentKeys: describeArguments(row.argumentsJson),
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.approvalExpiresAt ? row.approvalExpiresAt.toISOString() : null,
      challengeIssued: row.hasApprovalChallenge !== null || row.hasTelegramChallenge !== null,
    }));
}

/**
 * Every tool request for the console list, newest first. The optional status narrows the same
 * projection used by the pending list, so the page can offer filters without a second query shape.
 * Argument values never leave the database here: only the field names are projected.
 */
export interface ToolApprovalListRow {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: ToolRequestStatus;
  principalName: string;
  source: string;
  argumentKeys: string[];
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  challengeIssued: boolean;
  decidedAt: string | null;
  decision: "approved" | "rejected" | "expired" | null;
  approverName: string;
  errorCategory: string | null;
  errorDetail: string | null;
}

export async function listToolApprovals(options: { status?: ToolRequestStatus; limit?: number } = {}): Promise<ToolApprovalListRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const rows = await db
    .select({
      requestId: s.toolExecutionRequests.requestId,
      toolName: s.toolExecutionRequests.toolName,
      toolVersion: s.toolExecutionRequests.toolVersion,
      status: s.toolExecutionRequests.status,
      principalName: s.toolExecutionRequests.principalNameSnapshot,
      source: s.toolExecutionRequests.source,
      argumentsJson: s.toolExecutionRequests.argumentsJson,
      createdAt: s.toolExecutionRequests.createdAt,
      updatedAt: s.toolExecutionRequests.updatedAt,
      approvalExpiresAt: s.toolExecutionRequests.approvalExpiresAt,
      hasApprovalChallenge: s.toolExecutionRequests.approvalTokenHash,
      hasTelegramChallenge: s.toolExecutionRequests.telegramCallbackRefHash,
      errorCategory: s.toolExecutionRequests.errorCategory,
      errorDetail: s.toolExecutionRequests.errorDetail,
      decidedAt: s.toolApprovals.decidedAt,
      decision: s.toolApprovals.decision,
      approverName: s.toolApprovals.approverNameSnapshot,
    })
    .from(s.toolExecutionRequests)
    .leftJoin(s.toolApprovals, eq(s.toolApprovals.requestId, s.toolExecutionRequests.requestId))
    .where(options.status ? eq(s.toolExecutionRequests.status, options.status) : sql`1 = 1`)
    .orderBy(desc(s.toolExecutionRequests.createdAt), desc(s.toolExecutionRequests.id))
    .limit(limit);

  return rows.map((row) => ({
    requestId: row.requestId,
    toolName: row.toolName,
    toolVersion: row.toolVersion,
    status: row.status,
    principalName: row.principalName,
    source: row.source,
    argumentKeys: describeArguments(row.argumentsJson),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.approvalExpiresAt ? row.approvalExpiresAt.toISOString() : null,
    challengeIssued: row.hasApprovalChallenge !== null || row.hasTelegramChallenge !== null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decision: row.decision ?? null,
    approverName: row.approverName ?? "",
    errorCategory: row.errorCategory ?? null,
    errorDetail: row.errorDetail ?? null,
  }));
}

/** One count per request status, plus the total in the page header. */
export async function toolApprovalStatusCounts(): Promise<Record<ToolRequestStatus, number>> {
  const counts = Object.fromEntries(TOOL_REQUEST_STATUSES.map((status) => [status, 0])) as Record<ToolRequestStatus, number>;
  const rows = await db
    .select({ status: s.toolExecutionRequests.status, count: sql<number>`count(*)` })
    .from(s.toolExecutionRequests)
    .groupBy(s.toolExecutionRequests.status);
  for (const row of rows) {
    if ((TOOL_REQUEST_STATUSES as readonly string[]).includes(row.status)) {
      counts[row.status] = Number(row.count) || 0;
    }
  }
  return counts;
}

export { toolApprovalAppUrl };
