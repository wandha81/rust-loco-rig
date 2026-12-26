/**
 * Append-only phase-gate decision and risk-acceptance ledger.
 *
 * The module only inserts and reads. Revocation is a new row that references
 * its target; original grants and decisions remain immutable.
 */

import { and, asc, eq } from "drizzle-orm";
import { db as defaultDb } from "@/platform/db/client";
import { phaseGateDecisions, phaseRiskAcceptances } from "@/platform/db/schema/index";
import { GATE_VERDICTS, type SdlcPhaseKey } from "@/shared/sdlc";
import type { VerificationVerdict } from "../../domain/verification";
import { GATE_MAX_SCOPE_REFS } from "../../domain/gate-constants";

export { GATE_MAX_SCOPE_REFS };
import { riskAcceptanceEnabled } from "./flags";
import type { GateEvaluation, GateFinding } from "./evaluate";

import { GATE_EVALUATION_MAX_BYTES, assertBoundedJson, assertNoSecretFields, isValidGateDigest, boundedGateReason, parseGateScope, scopeCoversFinding, cleanText } from "./gate-validation";
import type { GateScope } from "./gate-validation";
export type { GateScope } from "./gate-validation";
export {
  GATE_REASON_MAX_CHARS,
  GATE_SCOPE_MAX_BYTES,
  GATE_EVALUATION_MAX_BYTES,
  GATE_DIGEST_PATTERN,
  isValidGateDigest,
  boundedGateReason,
  parseGateScope,
  scopeReferences,
  scopeCoversFinding,
  decisionEvaluationJson,
} from "./gate-validation";

export const GATE_DECISION_MAX_TTL_MS = 48 * 60 * 60 * 1000;
/** Owner Decision 4 (2026-12-03): a staff risk acceptance may live at most 72 h beyond creation. */
export const GATE_RISK_MAX_TTL_MS = 72 * 60 * 60 * 1000;
export type GateActor = {
  userId: number;
  agentId: number;
  username: string;
  name: string;
};

export type GateDecisionRow = typeof phaseGateDecisions.$inferSelect;
export type GateRiskRow = typeof phaseRiskAcceptances.$inferSelect;

type LedgerDb = Pick<typeof defaultDb, "insert" | "select">;

export function isExpired(expiresAt: Date | number | null | undefined, nowMs: number): boolean {
  if (expiresAt === null || expiresAt === undefined) return false;
  const ms = expiresAt instanceof Date ? expiresAt.getTime() : expiresAt;
  return !Number.isFinite(ms) || ms <= nowMs;
}

/** Latest by (createdAt, id); a later approval may supersede an earlier rejection. */
export function latestApplicableDecision(
  rows: readonly GateDecisionRow[],
  input: { projectId: number; phase: string; evidenceDigest: string },
): GateDecisionRow | null {
  const matching = rows
    .filter((row) => row.projectId === input.projectId && row.phase === input.phase && row.evidenceDigest === input.evidenceDigest)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
  return matching.at(-1) ?? null;
}

export function decisionHasRevocation(
  rows: readonly GateDecisionRow[],
  decisionId: number,
): boolean {
  return rows.some((row) => row.decision === "revoked" && row.supersedesId === decisionId);
}

/** An approval is usable only if it is the latest applicable row and not revoked/expired. */
export function usableApproval(
  rows: readonly GateDecisionRow[],
  input: { projectId: number; phase: string; evidenceDigest: string; nowMs: number },
): GateDecisionRow | null {
  const latest = latestApplicableDecision(rows, input);
  if (!latest || latest.decision !== "approved") return null;
  if (isExpired(latest.expiresAt, input.nowMs)) return null;
  if (decisionHasRevocation(rows, latest.id)) return null;
  return latest;
}

export function riskAcceptanceRevoked(
  rows: readonly GateRiskRow[],
  acceptanceId: number,
): boolean {
  return rows.some((row) => row.entryType === "revocation" && row.revokesAcceptanceId === acceptanceId);
}

export function usableRiskAcceptances(
  rows: readonly GateRiskRow[],
  input: { projectId: number; phase: string; evidenceDigest: string; nowMs: number },
): GateRiskRow[] {
  return rows.filter((row) =>
    row.entryType === "acceptance"
    && row.projectId === input.projectId
    && row.phase === input.phase
    && row.evidenceDigest === input.evidenceDigest
    && !isExpired(row.expiresAt, input.nowMs)
    && !riskAcceptanceRevoked(rows, row.id),
  );
}

/** Find the exact acceptance covering one emitted blocking finding. */
export function acceptanceForFinding(
  rows: readonly GateRiskRow[],
  input: {
    projectId: number;
    phase: string;
    evidenceDigest: string;
    finding: GateFinding;
    nowMs: number;
  },
): GateRiskRow | null {
  if (!input.finding.requiresHumanRiskAcceptance || input.finding.ok || !input.finding.verdict) return null;
  return usableRiskAcceptances(rows, input).find((row) => {
    if (row.criterionId !== input.finding.criterionId || row.verdict !== input.finding.verdict) return false;
    const scope = parseGateScope(row.scopeJson);
    return scope !== null && scopeCoversFinding(scope, input.finding);
  }) ?? null;
}

export function assertRiskAcceptanceEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!riskAcceptanceEnabled(env)) throw new Error("Risk acceptance is disabled.");
}

/** Validate a requested risk acceptance against a freshly computed evaluation. */
export function assertAcceptanceMatchesFinding(input: {
  evaluation: GateEvaluation;
  criterionId: string;
  verdict: VerificationVerdict;
  scope: GateScope;
}): GateFinding {
  const finding = input.evaluation.blocking.find((entry) =>
    entry.criterionId === input.criterionId
    && entry.verdict === input.verdict
    && entry.requiresHumanRiskAcceptance,
  );
  if (!finding) throw new Error("Risk acceptance does not match an emitted blocking finding.");
  if (!scopeCoversFinding(input.scope, finding)) throw new Error("Risk acceptance scope exceeds the emitted finding.");
  return finding;
}

export async function readDecisionRows(
  db: LedgerDb,
  projectId: number,
  phase: string,
): Promise<GateDecisionRow[]> {
  return db.select().from(phaseGateDecisions)
    .where(and(eq(phaseGateDecisions.projectId, projectId), eq(phaseGateDecisions.phase, phase)))
    .orderBy(asc(phaseGateDecisions.createdAt), asc(phaseGateDecisions.id));
}

export async function readRiskRows(
  db: LedgerDb,
  projectId: number,
  phase: string,
): Promise<GateRiskRow[]> {
  return db.select().from(phaseRiskAcceptances)
    .where(and(eq(phaseRiskAcceptances.projectId, projectId), eq(phaseRiskAcceptances.phase, phase)))
    .orderBy(asc(phaseRiskAcceptances.createdAt), asc(phaseRiskAcceptances.id));
}

export async function appendGateDecision(
  db: LedgerDb,
  input: {
    projectId: number;
    phase: SdlcPhaseKey;
    decision: "approved" | "rejected";
    evidenceDigest: string;
    criteriaMethod: string;
    evaluationJson: Record<string, unknown>;
    reviewerAgentId: number | null;
    reviewerName: string | null;
    reviewerModelJson: Record<string, unknown> | null;
    actor: GateActor;
    reason: string;
    createdAt: Date;
    expiresAt: Date | null;
  },
): Promise<GateDecisionRow> {
  if (input.decision !== "approved" && input.decision !== "rejected") {
    throw new Error("Invalid gate decision.");
  }
  if (!isValidGateDigest(input.evidenceDigest)) throw new Error("Invalid evidence digest.");
  const criteriaMethod = cleanText(input.criteriaMethod, 200);
  if (!criteriaMethod) throw new Error("A bounded criteria method is required.");
  const reason = boundedGateReason(input.reason);
  if (!reason) throw new Error("A bounded decision reason is required.");
  if (input.expiresAt && input.expiresAt.getTime() <= input.createdAt.getTime()) throw new Error("Decision expiry must be in the future.");
  if (input.expiresAt && input.expiresAt.getTime() - input.createdAt.getTime() > GATE_DECISION_MAX_TTL_MS) {
    throw new Error("Decision expiry exceeds the approved maximum.");
  }
  assertBoundedJson(input.evaluationJson, GATE_EVALUATION_MAX_BYTES, "Gate evaluation");
  assertNoSecretFields(input.evaluationJson);
  if (input.reviewerModelJson) {
    assertBoundedJson(input.reviewerModelJson, 2_048, "Reviewer model provenance");
    assertNoSecretFields(input.reviewerModelJson);
  }
  const reviewerName = input.reviewerName === null ? null : cleanText(input.reviewerName, 120) || null;
  const [row] = await db.insert(phaseGateDecisions).values({
    projectId: input.projectId,
    phase: input.phase,
    decision: input.decision,
    evidenceDigest: input.evidenceDigest,
    criteriaMethod,
    evaluationJson: input.evaluationJson,
    reviewerAgentId: input.reviewerAgentId,
    reviewerName,
    reviewerModelJson: input.reviewerModelJson,
    actorUserId: input.actor.userId,
    actorAgentId: input.actor.agentId,
    actorUsername: input.actor.username.slice(0, 120),
    actorName: input.actor.name.slice(0, 120),
    reason,
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
  }).returning();
  return row;
}

export async function appendRiskAcceptance(
  db: LedgerDb,
  input: {
    projectId: number;
    phase: SdlcPhaseKey;
    evidenceDigest: string;
    verdict: VerificationVerdict;
    criterionId: string;
    scope: GateScope;
    actor: GateActor;
    reason: string;
    createdAt: Date;
    expiresAt: Date;
  },
): Promise<GateRiskRow> {
  assertRiskAcceptanceEnabled();
  if (!isValidGateDigest(input.evidenceDigest)) throw new Error("Invalid evidence digest.");
  if (!(GATE_VERDICTS as readonly string[]).includes(input.verdict)) throw new Error("Invalid risk-acceptance verdict.");
  const criterionId = cleanText(input.criterionId, 200);
  if (!criterionId) throw new Error("A bounded criterion id is required.");
  const scope = parseGateScope(input.scope);
  if (!scope) throw new Error("Risk acceptance scope is invalid.");
  const reason = boundedGateReason(input.reason);
  if (!reason) throw new Error("A bounded risk-acceptance reason is required.");
  if (input.expiresAt.getTime() <= input.createdAt.getTime()) throw new Error("Risk acceptance must expire in the future.");
  if (input.expiresAt.getTime() - input.createdAt.getTime() > GATE_RISK_MAX_TTL_MS) {
    throw new Error("Risk acceptance expiry exceeds the approved maximum.");
  }
  const [row] = await db.insert(phaseRiskAcceptances).values({
    entryType: "acceptance",
    revokesAcceptanceId: null,
    projectId: input.projectId,
    phase: input.phase,
    evidenceDigest: input.evidenceDigest,
    verdict: input.verdict,
    criterionId,
    scopeJson: scope,
    reason,
    actorUserId: input.actor.userId,
    actorAgentId: input.actor.agentId,
    actorUsername: input.actor.username.slice(0, 120),
    actorName: input.actor.name.slice(0, 120),
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
  }).returning();
  return row;
}

export async function revokeGateDecision(
  db: LedgerDb,
  input: {
    target: GateDecisionRow;
    actor: GateActor;
    reason: string;
    createdAt: Date;
  },
): Promise<GateDecisionRow> {
  if (input.target.decision === "revoked") throw new Error("A revocation cannot be revoked.");
  if (input.target.projectId < 1) throw new Error("Unknown decision.");
  const reason = boundedGateReason(input.reason);
  if (!reason) throw new Error("A bounded revocation reason is required.");
  const [row] = await db.insert(phaseGateDecisions).values({
    projectId: input.target.projectId,
    phase: input.target.phase,
    decision: "revoked",
    evidenceDigest: input.target.evidenceDigest,
    criteriaMethod: input.target.criteriaMethod,
    evaluationJson: input.target.evaluationJson,
    reviewerAgentId: input.target.reviewerAgentId,
    reviewerName: input.target.reviewerName,
    reviewerModelJson: input.target.reviewerModelJson,
    actorUserId: input.actor.userId,
    actorAgentId: input.actor.agentId,
    actorUsername: input.actor.username.slice(0, 120),
    actorName: input.actor.name.slice(0, 120),
    reason,
    createdAt: input.createdAt,
    expiresAt: null,
    supersedesId: input.target.id,
  }).returning();
  return row;
}

export async function revokeRiskAcceptance(
  db: LedgerDb,
  input: {
    target: GateRiskRow;
    actor: GateActor;
    reason: string;
    createdAt: Date;
  },
): Promise<GateRiskRow> {
  if (input.target.entryType !== "acceptance") throw new Error("Only an acceptance can be revoked.");
  const reason = boundedGateReason(input.reason);
  if (!reason) throw new Error("A bounded revocation reason is required.");
  const [row] = await db.insert(phaseRiskAcceptances).values({
    entryType: "revocation",
    revokesAcceptanceId: input.target.id,
    projectId: input.target.projectId,
    phase: input.target.phase,
    evidenceDigest: input.target.evidenceDigest,
    verdict: input.target.verdict,
    criterionId: input.target.criterionId,
    scopeJson: input.target.scopeJson,
    reason,
    actorUserId: input.actor.userId,
    actorAgentId: input.actor.agentId,
    actorUsername: input.actor.username.slice(0, 120),
    actorName: input.actor.name.slice(0, 120),
    createdAt: input.createdAt,
    expiresAt: null,
  }).returning();
  return row;
}
