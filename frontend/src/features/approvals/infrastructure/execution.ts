import { toDTO } from "./execution-dto";
import { createRemoteExecutionUseCase } from "../application/execute";
/**
 * Legacy remote execution compatibility boundary.
 *
 * A job token identifies a stored job; it never authorizes an arbitrary action. The job is
 * claimed once with a conditional update, then executed through a domain service using an
 * explicit server-created principal. Browser cookies and request-bound server actions are not
 * part of this path.
 */

import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { signPayload, verifySignature } from "@/features/notifications";
import { getTokenSecret } from "@/features/approvals/infrastructure/token-secrets";
import { isConfiguredToolApprover } from "@/shared/approval-approvers";
import {
  boundedJson,
  legacyRemoteApprovalsEnabled,
  normalizeActorRef,
  sha256Hex,
} from "@/features/approvals/infrastructure/legacy-compat";
import { RemoteActionFailure, type RemoteAction, type RemoteServicePrincipal } from "@/shared/remote-execution";
import { isPhaseStatus, isSdlcPhaseKey } from "@/shared/sdlc";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { withLegacyTransactionLock } from "@/features/approvals/infrastructure/legacy-transaction-lock";
import type { RemoteChannel } from "@/shared/remote-execution";
import type { RemoteExecutionJobDTO } from "../domain/approval-dto";

const DEFAULT_TTL_MS = 60 * 60 * 1000;
const DEFAULT_LEASE_MS = 2 * 60 * 1000;
const MAX_PAYLOAD_BYTES = 16 * 1024;

export { REMOTE_ACTION_ALLOWLIST } from "@/shared/remote-execution";
import { REMOTE_ACTION_ALLOWLIST } from "@/shared/remote-execution";
import { envSnapshot } from "@/platform/config/env";
export type { RemoteAction } from "@/shared/remote-execution";

export function isRemoteActionAllowed(action: string): action is RemoteAction {
  return (REMOTE_ACTION_ALLOWLIST as readonly string[]).includes(action);
}

interface CreateExecutionInput {
  action: RemoteAction;
  payload: Record<string, unknown>;
  projectId?: number | null;
  actorId: number | null;
  actorName: string;
  channel: RemoteChannel;
  channelRef: string;
  ttlMs?: number;
}

export interface CreatedExecutionJob {
  job: RemoteExecutionJobDTO;
  token: string;
  callbackRef: string;
}

export type RemoteExecutionPrincipal =
  | { kind: "provider"; actorRef: string }
  | { kind: "session"; actorId: number; actorName: string };

export type RemoteExecutionResult =
  | { kind: "applied"; job: RemoteExecutionJobDTO }
  | { kind: "failed"; job: RemoteExecutionJobDTO }
  | { kind: "duplicate"; job: RemoteExecutionJobDTO }
  | { kind: "conflict"; job: RemoteExecutionJobDTO }
  | { kind: "refused"; reason: "disabled" | "invalid" | "wrong_channel" | "wrong_actor" | "expired" | "malformed" };

const phaseSchema = z.string().refine(isSdlcPhaseKey, "Unknown phase");
const statusSchema = z.string().refine(isPhaseStatus, "Unknown phase status");
const projectIdSchema = z.number().int().positive();
const payloadSchemas = {
  pull_verification_evidence: z.object({ projectId: projectIdSchema, linkId: z.number().int().positive() }).strict(),
  set_project_phase_status: z.object({ projectId: projectIdSchema, phase: phaseSchema, status: statusSchema }).strict(),
  generate_project_phase_reports: z.object({ projectId: projectIdSchema, phase: phaseSchema }).strict(),
  request_project_status_update: z.object({
    projectId: projectIdSchema,
    targetId: z.number().int().positive(),
    note: z.string().max(500).optional(),
  }).strict(),
} as const;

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

function validatePayload(action: RemoteAction, payload: Record<string, unknown>): Record<string, unknown> {
  const parsed = payloadSchemas[action].safeParse(payload);
  if (!parsed.success) throw new RemoteActionFailure("The stored remote-action payload is invalid.");
  return parsed.data as Record<string, unknown>;
}

/** Create a queued job without persisting either raw bearer or raw callback reference. */
export async function createExecutionJob(input: CreateExecutionInput): Promise<CreatedExecutionJob | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  if (!isRemoteActionAllowed(input.action)) throw new Error(`Action not allowed for remote execution: ${input.action}`);
  validatePayload(input.action, input.payload);
  if (JSON.stringify(input.payload).length > MAX_PAYLOAD_BYTES) throw new Error("Remote-action payload is too large.");
  const secret = getTokenSecret("COMMAND_TOKEN_SECRET");
  if (!secret) return null;

  const token = await signToken(secret, generateToken());
  const callbackRef = generateCallbackRef();
  const [row] = await db
    .insert(s.remoteExecutionJobs)
    .values({
      token: `legacy:${randomUUID()}`,
      tokenHash: sha256Hex(token),
      callbackRefHash: sha256Hex(callbackRef),
      action: input.action,
      payloadJson: input.payload,
      projectId: input.projectId ?? null,
      actorId: input.actorId,
      actorName: input.actorName.slice(0, 120),
      status: "queued",
      channel: input.channel,
      channelRef: input.channelRef.slice(0, 320),
      expiresAt: new Date(Date.now() + (input.ttlMs ?? DEFAULT_TTL_MS)),
    })
    .returning();

  return { job: toDTO(row), token, callbackRef };
}

type ExecutionRow = typeof s.remoteExecutionJobs.$inferSelect;

async function rowForToken(signedToken: string): Promise<ExecutionRow | null> {
  const secret = getTokenSecret("COMMAND_TOKEN_SECRET");
  if (!secret) return null;
  const verified = await verifySignedToken(signedToken, secret);
  if (!verified) return null;
  const tokenHash = sha256Hex(verified);
  const [row] = await db
    .select()
    .from(s.remoteExecutionJobs)
    .where(or(
      eq(s.remoteExecutionJobs.tokenHash, tokenHash),
      and(isNull(s.remoteExecutionJobs.tokenHash), eq(s.remoteExecutionJobs.token, verified)),
    ))
    .limit(1);
  return row ?? null;
}

async function rowForReference(reference: string): Promise<ExecutionRow | null> {
  if (!validReference(reference)) return null;
  const [row] = await db
    .select()
    .from(s.remoteExecutionJobs)
    .where(eq(s.remoteExecutionJobs.callbackRefHash, sha256Hex(reference)))
    .limit(1);
  return row ?? null;
}

function terminal(status: string): boolean {
  return status === "completed" || status === "failed" || status === "rejected";
}

function principalMatches(row: ExecutionRow, principal: RemoteExecutionPrincipal): boolean {
  if (principal.kind === "session") {
    return Number.isInteger(principal.actorId) && principal.actorId > 0 && isConfiguredToolApprover(row.channelRef, envSnapshot());
  }
  const expected = normalizeActorRef(row.channel as RemoteChannel, row.channelRef);
  const actual = normalizeActorRef(row.channel as RemoteChannel, principal.actorRef);
  return expected !== null && actual !== null && expected === actual;
}

/** Read-only status lookup; expiry is projected but never written. */
export async function getExecutionJob(signedToken: string): Promise<RemoteExecutionJobDTO | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  const row = await rowForToken(signedToken);
  if (!row) return null;
  return toDTO(row.status === "queued" && row.expiresAt.getTime() <= Date.now() ? { ...row, status: "rejected" } : row);
}

export async function getExecutionJobByReference(reference: string): Promise<RemoteExecutionJobDTO | null> {
  if (!legacyRemoteApprovalsEnabled()) return null;
  const row = await rowForReference(reference);
  if (!row) return null;
  return toDTO(row.status === "queued" && row.expiresAt.getTime() <= Date.now() ? { ...row, status: "rejected" } : row);
}

/**
 * Infrastructure composition for the application remote-execution use case.
 * The claim and terminal writes remain atomic transactions; ordering policy lives in application.
 */
export async function executeRemoteJobWithAction(input: {
  reference?: string | null;
  token?: string | null;
  channel: RemoteChannel;
  principal: RemoteExecutionPrincipal;
  eventId: string;
}, actionPort: {
  execute(input: { principal: RemoteServicePrincipal; action: RemoteAction; payload: Record<string, unknown> }): Promise<unknown>;
}): Promise<RemoteExecutionResult> {
  const runExecution = createRemoteExecutionUseCase<ExecutionRow, ExecutionRow, RemoteExecutionJobDTO, Record<string, unknown>>({
    enabled: legacyRemoteApprovalsEnabled,
    validEventId,
    async resolve(challenge) {
      return challenge.reference ? await rowForReference(challenge.reference) : await rowForToken(challenge.token ?? "");
    },
    channelMatches: (candidate, channel) => candidate.channel === channel,
    principalMatches,
    actionPayload(candidate) {
      if (!isRemoteActionAllowed(candidate.action)) return null;
      try {
        return { action: candidate.action, payload: validatePayload(candidate.action, candidate.payloadJson as Record<string, unknown>) };
      } catch {
        return null;
      }
    },
    payloadMatchesProject(candidate, payload) {
      return candidate.projectId === null || payload.projectId === candidate.projectId;
    },
    normalizeActorRef,
    hashActorRef: sha256Hex,
    newClaimId: randomUUID,
    async claim(candidate, challenge, actor, claimId) {
      const now = new Date();
      return withSqliteBusyRetry(() => withLegacyTransactionLock(() => db.transaction(async (tx) => {
        const [event] = await tx.insert(s.remoteProviderEvents).values({
          channel: challenge.channel,
          eventId: challenge.eventId,
          remoteExecutionJobId: candidate.id,
          actorRefHash: actor.actorRefHash,
          outcome: "received",
          createdAt: now,
        }).onConflictDoNothing().returning({ id: s.remoteProviderEvents.id });
        if (!event) return { kind: "duplicate" as const, job: candidate };
        if (terminal(candidate.status)) {
          await tx.update(s.remoteProviderEvents).set({ outcome: "duplicate" }).where(eq(s.remoteProviderEvents.id, event.id));
          return { kind: "duplicate" as const, job: candidate };
        }
        if (candidate.expiresAt.getTime() <= now.getTime()) {
          const [rejected] = await tx.update(s.remoteExecutionJobs)
            .set({ status: "rejected", completedAt: now, error: "expired" })
            .where(and(eq(s.remoteExecutionJobs.id, candidate.id), inArray(s.remoteExecutionJobs.status, ["queued", "running"])))
            .returning();
          if (rejected) await tx.insert(s.remoteExecutionEvents).values({
            remoteExecutionJobId: candidate.id, eventType: "rejected", claimId: rejected.claimId,
            actorId: actor.actorId, actorName: actor.actorName, reason: "expired", createdAt: now,
          });
          await tx.update(s.remoteProviderEvents).set({ outcome: "refused", reason: "expired" }).where(eq(s.remoteProviderEvents.id, event.id));
          return { kind: "refused" as const, reason: "expired" as const, job: rejected ?? candidate };
        }
        const [claimed] = await tx.update(s.remoteExecutionJobs).set({
          status: "running", claimId, claimedAt: now,
          leaseExpiresAt: new Date(now.getTime() + DEFAULT_LEASE_MS), startedAt: now,
          attempts: candidate.attempts + 1, error: null,
        }).where(and(
          eq(s.remoteExecutionJobs.id, candidate.id), eq(s.remoteExecutionJobs.status, "queued"),
          gt(s.remoteExecutionJobs.expiresAt, now),
        )).returning();
        if (!claimed) {
          const [current] = await tx.select().from(s.remoteExecutionJobs).where(eq(s.remoteExecutionJobs.id, candidate.id)).limit(1);
          await tx.update(s.remoteProviderEvents).set({ outcome: "refused", reason: "conflict" }).where(eq(s.remoteProviderEvents.id, event.id));
          return { kind: terminal(current?.status ?? "") ? "duplicate" as const : "conflict" as const, job: current ?? candidate };
        }
        await tx.insert(s.remoteExecutionEvents).values({
          remoteExecutionJobId: candidate.id, eventType: "claimed", claimId,
          actorId: actor.actorId, actorName: actor.actorName, createdAt: now,
        });
        await tx.update(s.remoteProviderEvents).set({ outcome: "applied" }).where(eq(s.remoteProviderEvents.id, event.id));
        return { kind: "applied" as const, job: claimed };
      }, { behavior: "immediate" })));
    },
    execute: ({ principal, action, payload }) => actionPort.execute({ principal, action: action as RemoteAction, payload }),
    async complete(candidate, claimId, actorId, actorName, result) {
      const completedAt = new Date();
      return withSqliteBusyRetry(() => withLegacyTransactionLock(() => db.transaction(async (tx) => {
        const [updated] = await tx.update(s.remoteExecutionJobs).set({
          status: "completed", completedAt, resultJson: boundedJson(result), error: null, leaseExpiresAt: null,
        }).where(and(eq(s.remoteExecutionJobs.id, candidate.id), eq(s.remoteExecutionJobs.claimId, claimId), eq(s.remoteExecutionJobs.status, "running"))).returning();
        if (updated) await tx.insert(s.remoteExecutionEvents).values({
          remoteExecutionJobId: candidate.id, eventType: "completed", claimId, actorId, actorName, createdAt: completedAt,
        });
        return updated ?? null;
      }, { behavior: "immediate" })));
    },
    async fail(candidate, claimId, actorId, actorName, safeError) {
      const completedAt = new Date();
      return withSqliteBusyRetry(() => withLegacyTransactionLock(() => db.transaction(async (tx) => {
        const [updated] = await tx.update(s.remoteExecutionJobs).set({
          status: "failed", completedAt, error: safeError, leaseExpiresAt: null,
        }).where(and(eq(s.remoteExecutionJobs.id, candidate.id), eq(s.remoteExecutionJobs.claimId, claimId), eq(s.remoteExecutionJobs.status, "running"))).returning();
        if (updated) await tx.insert(s.remoteExecutionEvents).values({
          remoteExecutionJobId: candidate.id, eventType: "failed", claimId, actorId, actorName, reason: safeError, createdAt: completedAt,
        });
        return updated ?? null;
      }, { behavior: "immediate" })));
    },
    toDTO,
  });
  return runExecution(input);
}
