/**
 * Legacy remote approval compatibility boundary.
 *
 * The signed bearer is an email-link challenge. Provider buttons carry a separate opaque
 * reference. Neither value is authority by itself: the decision service re-reads the stored row,
 * binds the channel and verified actor, claims the provider event durably, and performs one
 * conditional pending -> terminal transition.
 */

import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { signPayload, verifySignature } from "@/features/notifications";
import { approvalExpiresAt, isApprovalExpired } from "@/features/approvals/domain/request";
import type { ApprovalDecision, ApprovalDecisionInput, ApprovalPrincipal } from "@/features/approvals/domain/decision";
import { createRemoteApprovalDecisionUseCase } from "@/features/approvals/application/decide";
import { getTokenSecret } from "@/features/approvals/infrastructure/token-secrets";
import { isConfiguredToolApprover } from "@/shared/approval-approvers";
import { legacyRemoteApprovalsEnabled, normalizeActorRef, sha256Hex } from "@/features/approvals/infrastructure/legacy-compat";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { withLegacyTransactionLock } from "@/features/approvals/infrastructure/legacy-transaction-lock";
import type { RemoteChannel } from "@/shared/remote-execution";
import type { ApprovalRequestDTO } from "../domain/approval-dto";
import { envSnapshot } from "@/platform/config/env";

export type { ApprovalDecision, ApprovalDecisionInput, ApprovalPrincipal } from "@/features/approvals/domain/decision";

export type ApprovalDecisionResult =
  | { kind: "applied"; request: ApprovalRequestDTO }
  | { kind: "duplicate"; request: ApprovalRequestDTO }
  | { kind: "conflict"; request: ApprovalRequestDTO }
  | { kind: "refused"; reason: "disabled" | "invalid" | "wrong_channel" | "wrong_actor" | "expired" | "malformed" };

interface CreateApprovalInput {
  action: string;
  description: string;
  payload: Record<string, unknown>;
  projectId?: number | null;
  actorId: number | null;
  actorName: string;
  channel: RemoteChannel;
  channelRef: string;
}

/** Server-only issuance result; bearers and callback references never enter the public DTO. */
export interface CreatedApprovalRequest {
  request: ApprovalRequestDTO;
  token: string;
  callbackRef: string;
}

function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateCallbackRef(): string {
  return randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "").slice(0, 16);
}

async function signToken(secret: string, value: string): Promise<string> {
  return signPayload(secret, value);
}

async function verifySignedToken(signed: string, secret: string): Promise<string | null> {
  if (signed.length < 64 || signed.length > 512) return null;
  const separator = signed.indexOf(".");
  if (separator <= 0 || separator === signed.length - 1) return null;
  const value = signed.slice(0, separator);
  return (await verifySignature(secret, value, signed)) ? signed : null;
}

function validReference(reference: string): boolean {
  return /^[A-Za-z0-9_-]{32,80}$/.test(reference);
}

function validEventId(eventId: string): boolean {
  return typeof eventId === "string" && /^[A-Za-z0-9_:.-]{1,200}$/.test(eventId);
}

/** Create a pending request without persisting either raw bearer or raw callback reference. */
export async function createApprovalRequest(input: CreateApprovalInput): Promise<CreatedApprovalRequest | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  const secret = getTokenSecret("APPROVAL_TOKEN_SECRET");
  if (!secret) return null;

  const token = await signToken(secret, generateToken());
  const callbackRef = generateCallbackRef();
  const [row] = await db
    .insert(s.approvalRequests)
    .values({
      token: `legacy:${randomUUID()}`,
      tokenHash: sha256Hex(token),
      callbackRefHash: sha256Hex(callbackRef),
      action: input.action.slice(0, 120),
      description: input.description.slice(0, 500),
      payloadJson: input.payload,
      projectId: input.projectId ?? null,
      actorId: input.actorId,
      actorName: input.actorName.slice(0, 120),
      status: "pending",
      channel: input.channel,
      channelRef: input.channelRef.slice(0, 320),
      expiresAt: approvalExpiresAt(Date.now()),
    })
    .returning();

  return { request: toDTO(row), token, callbackRef };
}

type ApprovalRow = typeof s.approvalRequests.$inferSelect;

async function rowForToken(signedToken: string): Promise<ApprovalRow | null> {
  const secret = getTokenSecret("APPROVAL_TOKEN_SECRET");
  if (!secret) return null;
  const verified = await verifySignedToken(signedToken, secret);
  if (!verified) return null;
  const tokenHash = sha256Hex(verified);
  const [row] = await db
    .select()
    .from(s.approvalRequests)
    .where(or(
      eq(s.approvalRequests.tokenHash, tokenHash),
      // Pre-remediation rows stored the bearer directly. They remain readable while the
      // compatibility flag is explicitly enabled, but new rows never take this branch.
      and(isNull(s.approvalRequests.tokenHash), eq(s.approvalRequests.token, verified)),
    ))
    .limit(1);
  return row ?? null;
}

async function rowForReference(reference: string): Promise<ApprovalRow | null> {
  if (!validReference(reference)) return null;
  const [row] = await db
    .select()
    .from(s.approvalRequests)
    .where(eq(s.approvalRequests.callbackRefHash, sha256Hex(reference)))
    .limit(1);
  return row ?? null;
}

function effectiveStatus(row: ApprovalRow): ApprovalRequestDTO["status"] {
  if (row.status === "pending" && isApprovalExpired(row.expiresAt, Date.now())) return "expired";
  return row.status as ApprovalRequestDTO["status"];
}

/** Read-only token lookup. Expiry is projected but never written, so scanner GETs are inert. */
export async function getApprovalRequest(signedToken: string): Promise<ApprovalRequestDTO | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  const row = await rowForToken(signedToken);
  return row ? toDTO({ ...row, status: effectiveStatus(row) }) : null;
}

/** Read-only opaque-reference lookup for provider review surfaces. */
export async function getApprovalRequestByReference(reference: string): Promise<ApprovalRequestDTO | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  const row = await rowForReference(reference);
  return row ? toDTO({ ...row, status: effectiveStatus(row) }) : null;
}

/** Read-only resolver retained for callers that need channel validation without a decision. */
export async function resolveApproval(signedToken: string, channel: RemoteChannel): Promise<ApprovalRequestDTO | null> {
  const request = await getApprovalRequest(signedToken);
  return request && request.channel === channel ? request : null;
}

function principalMatches(row: ApprovalRow, principal: ApprovalPrincipal): boolean {
  if (principal.kind === "session") {
    return Number.isInteger(principal.actorId) && principal.actorId > 0 && isConfiguredToolApprover(row.channelRef, envSnapshot());
  }
  const expected = normalizeActorRef(row.channel as RemoteChannel, row.channelRef);
  const actual = normalizeActorRef(row.channel as RemoteChannel, principal.actorRef);
  return expected !== null && actual !== null && expected === actual;
}

/**
 * Apply one approval decision. The provider event claim and approval CAS share a transaction:
 * a replay is a no-op, and concurrent decisions produce one winner plus one conflict.
 */
const decideRemoteApproval = createRemoteApprovalDecisionUseCase<ApprovalRequestDTO>({
  enabled: legacyRemoteApprovalsEnabled,
  async resolve(input) {
    const row = input.reference ? await rowForReference(input.reference) : await rowForToken(input.token ?? "");
    return row ? { id: row.id, channel: row.channel as RemoteChannel, channelRef: row.channelRef, expiresAt: row.expiresAt } : null;
  },
  isConfiguredApprover: (email) => isConfiguredToolApprover(email, envSnapshot()),
  normalizeActorRef,
  hashActorRef: sha256Hex,
  async applyAtomically(candidate, input, actor) {
    const [row] = await db.select().from(s.approvalRequests).where(eq(s.approvalRequests.id, candidate.id)).limit(1);
    if (!row) return { kind: "refused", reason: "invalid" };
    const now = new Date();
    const actorRefHash = actor.actorRefHash;
    const actorId = actor.actorId;
    const actorName = actor.actorName;
    return withSqliteBusyRetry(() => withLegacyTransactionLock(() => db.transaction(async (tx) => {
    const [claimed] = await tx
      .insert(s.remoteProviderEvents)
      .values({
        channel: input.channel,
        eventId: input.eventId,
        approvalRequestId: candidate.id,
        actorRefHash,
        outcome: "received",
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: s.remoteProviderEvents.id });
    if (!claimed) return { kind: "duplicate", request: toDTO(row) };

    if (isApprovalExpired(candidate.expiresAt, now.getTime())) {
      await tx
        .update(s.approvalRequests)
        .set({ status: "expired" })
        .where(and(eq(s.approvalRequests.id, candidate.id), eq(s.approvalRequests.status, "pending"), lte(s.approvalRequests.expiresAt, now)));
      await tx.update(s.remoteProviderEvents).set({ outcome: "refused", reason: "expired" }).where(eq(s.remoteProviderEvents.id, claimed.id));
      return { kind: "refused", reason: "expired" };
    }

    const [updated] = await tx
      .update(s.approvalRequests)
      .set({
        status: input.decision,
        resolvedAt: now,
        resolvedById: actorId,
        resolvedByName: actorName,
      })
      .where(and(
        eq(s.approvalRequests.id, candidate.id),
        eq(s.approvalRequests.status, "pending"),
        eq(s.approvalRequests.channel, input.channel),
        gt(s.approvalRequests.expiresAt, now),
      ))
      .returning();
    if (!updated) {
      const [current] = await tx.select().from(s.approvalRequests).where(eq(s.approvalRequests.id, candidate.id)).limit(1);
      await tx.update(s.remoteProviderEvents).set({ outcome: "refused", reason: "conflict" }).where(eq(s.remoteProviderEvents.id, claimed.id));
      return { kind: "conflict", request: toDTO(current ?? row) };
    }

    await tx.update(s.remoteProviderEvents).set({ outcome: "applied" }).where(eq(s.remoteProviderEvents.id, claimed.id));
    return { kind: "applied", request: toDTO(updated) };
  }, { behavior: "immediate" })));
  },
});

export async function decideApproval(input: ApprovalDecisionInput): Promise<ApprovalDecisionResult> {
  return decideRemoteApproval(input) as Promise<ApprovalDecisionResult>;
}

/** List pending, unexpired approvals for a project or actor. */
export async function listPendingApprovals({
  projectId,
  actorId,
}: {
  projectId?: number | null;
  actorId?: number | null;
}): Promise<ApprovalRequestDTO[]> {
  const rows = await db
    .select()
    .from(s.approvalRequests)
    .where(eq(s.approvalRequests.status, "pending"))
    .orderBy(s.approvalRequests.createdAt);

  const now = Date.now();
  return rows
    .filter((row) => !isApprovalExpired(row.expiresAt, now))
    .filter((row) => (projectId !== undefined ? row.projectId === projectId : true))
    .filter((row) => (actorId !== undefined ? row.actorId === actorId : true))
    .map(toDTO);
}

function toDTO(row: ApprovalRow): ApprovalRequestDTO {
  return {
    id: row.id,
    action: row.action,
    description: row.description,
    payload: row.payloadJson as Record<string, unknown>,
    projectId: row.projectId,
    actorId: row.actorId,
    actorName: row.actorName,
    status: row.status as ApprovalRequestDTO["status"],
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedById: row.resolvedById,
    resolvedByName: row.resolvedByName,
    channel: row.channel as RemoteChannel,
    channelRef: row.channelRef,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}
