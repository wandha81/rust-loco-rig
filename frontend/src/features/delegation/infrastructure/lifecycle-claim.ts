import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { DelegationPhase } from "../domain/lifecycle";
import type { LifecycleGateDecision } from "../domain/lifecycle";

export async function claimLifecycleGateDecision(input: {
  runId: number; phase: DelegationPhase; version: number; decision: LifecycleGateDecision;
  note: string; actorId: number; reviewJson: string | null; now: Date; leaseMs: number;
}): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const [claimed] = await db.update(s.projectDelegationRuns).set({
    lifecyclePendingDecision: input.decision,
    lifecyclePendingNote: input.note,
    lifecyclePendingReviewJson: input.reviewJson,
    lifecyclePendingActorId: input.actorId,
    lifecycleClaimToken: token,
    lifecycleClaimExpiresAt: new Date(input.now.getTime() + input.leaseMs),
    updatedAt: input.now,
  }).where(and(
    eq(s.projectDelegationRuns.id, input.runId),
    eq(s.projectDelegationRuns.lifecycleStatus, "awaiting_gate"),
    eq(s.projectDelegationRuns.lifecyclePhase, input.phase),
    eq(s.projectDelegationRuns.lifecycleGateVersion, input.version),
    or(isNull(s.projectDelegationRuns.lifecyclePendingDecision), and(
      eq(s.projectDelegationRuns.lifecyclePendingDecision, input.decision),
      eq(s.projectDelegationRuns.lifecyclePendingNote, input.note),
      eq(s.projectDelegationRuns.lifecyclePendingActorId, input.actorId),
      input.reviewJson === null ? isNull(s.projectDelegationRuns.lifecyclePendingReviewJson)
        : eq(s.projectDelegationRuns.lifecyclePendingReviewJson, input.reviewJson),
    )),
    or(isNull(s.projectDelegationRuns.lifecycleClaimToken), lte(s.projectDelegationRuns.lifecycleClaimExpiresAt, input.now)),
  )).returning({ id: s.projectDelegationRuns.id });
  return claimed ? token : null;
}
