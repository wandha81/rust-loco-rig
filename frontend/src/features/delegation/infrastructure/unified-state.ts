import { Annotation } from "@langchain/langgraph";
import { createHash } from "node:crypto";
import type { LifecycleGateDecision } from "../domain/lifecycle";
import type { DelegationPhase, DeliveryMode } from "../domain/lifecycle";

/** Shared LangGraph state for the unified delivery/ops graphs (split out for the max-lines lint ceiling). */
export const GATE_TTL_MS = 7 * 24 * 60 * 60_000;
export const MAX_SUMMARY = 4000;

export const UnifiedState = Annotation.Root({
  runId: Annotation<string>,
  runRowId: Annotation<number>,
  projectId: Annotation<number>,
  threadId: Annotation<string>,
  mode: Annotation<DeliveryMode>,
  workflow: Annotation<"delivery" | "ops">,
  route: Annotation<DelegationPhase[]>({ reducer: (_p, n) => n, default: () => [] }),
  phase: Annotation<DelegationPhase>,
  gateVersion: Annotation<number>,
  visits: Annotation<number>,
  revisions: Annotation<number>,
  decision: Annotation<LifecycleGateDecision | null>({ reducer: (_p, n) => n, default: () => null }),
  note: Annotation<string>({ reducer: (_p, n) => n, default: () => "" }),
  actorId: Annotation<number | null>({ reducer: (_p, n) => n, default: () => null }),
  actorRole: Annotation<string>({ reducer: (_p, n) => n, default: () => "" }),
  claimToken: Annotation<string | null>({ reducer: (_p, n) => n, default: () => null }),
  evidenceReferences: Annotation<string[]>({ reducer: (_p, n) => n, default: () => [] }),
  acknowledgedCriteria: Annotation<string[]>({ reducer: (_p, n) => n, default: () => [] }),
  evidenceReviewed: Annotation<boolean>({ reducer: (_p, n) => n, default: () => false }),
  counters: Annotation<Record<string, number>>({ reducer: (p, n) => ({ ...p, ...n }), default: () => ({}) }),
  seals: Annotation<Record<string, string>>({ reducer: (p, n) => ({ ...p, ...n }), default: () => ({}) }),
  testSuiteSha256: Annotation<string | null>({ reducer: (_p, n) => n, default: () => null }),
  sealStatus: Annotation<string>({ reducer: (_p, n) => n, default: () => "DRAFT" }),
  summary: Annotation<string>({ reducer: (_p, n) => n, default: () => "" }),
  artifactHash: Annotation<string>({ reducer: (_p, n) => n, default: () => "" }),
  evidenceStatus: Annotation<string>({ reducer: (_p, n) => n, default: () => "not_configured" }),
  outcome: Annotation<string>({ reducer: (_p, n) => n, default: () => "" }),
});
export type UnifiedDelegationState = typeof UnifiedState.State;

export function sha(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

