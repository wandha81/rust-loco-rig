import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";

/** CAS lease and durable decision write happen in one SQLite statement. */
export async function claimProjectDelegationDecision(input: {
  runId: number;
  decision: "approved" | "rejected";
  note: string;
  now: Date;
  leaseMs: number;
}): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const [claimed] = await db.update(s.projectDelegationRuns).set({
    claimToken: token,
    claimExpiresAt: new Date(input.now.getTime() + input.leaseMs),
    pendingDecision: input.decision,
    pendingDecisionNote: input.note,
    updatedAt: input.now,
  }).where(and(
    eq(s.projectDelegationRuns.id, input.runId),
    eq(s.projectDelegationRuns.status, "awaiting_approval"),
    or(isNull(s.projectDelegationRuns.pendingDecision), eq(s.projectDelegationRuns.pendingDecision, input.decision)),
    or(isNull(s.projectDelegationRuns.claimToken), lte(s.projectDelegationRuns.claimExpiresAt, input.now)),
  )).returning({ id: s.projectDelegationRuns.id });
  return claimed ? token : null;
}

export async function expireProjectDelegationGate(runId: number, expiresAt: Date | null, now: Date): Promise<boolean> {
  if (!expiresAt || expiresAt.getTime() > now.getTime()) return false;
  await db.update(s.projectDelegationRuns).set({
    status: "expired", completedAt: now, updatedAt: now,
    pendingDecision: null, pendingDecisionNote: null, claimToken: null, claimExpiresAt: null,
  })
    .where(and(eq(s.projectDelegationRuns.id, runId), eq(s.projectDelegationRuns.status, "awaiting_approval")));
  return true;
}
