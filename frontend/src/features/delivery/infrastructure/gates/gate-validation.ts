/**
 * Gate input validation (extracted from `ledger.ts`): scope parsing and
 * coverage, bounded identifiers/reasons/digests, secret-field screening,
 * and the bounded evaluation snapshot stored with a human decision.
 * Pure - no persistence; the ledger writes call these before inserting.
 */
import { GATE_MAX_SCOPE_REFS } from "../../domain/gate-constants";
import type { GateEvaluation, GateFinding } from "./evaluate";

export const GATE_REASON_MAX_CHARS = 1_000;

export const GATE_SCOPE_MAX_BYTES = 4_096;

export const GATE_EVALUATION_MAX_BYTES = 16_384;
/** Owner Decision 3 (2026-12-03): a gate decision may live at most 48 h beyond creation. */

export const GATE_DIGEST_PATTERN = /^[a-f0-9]{64}$/;

export type GateScope = {
  linkIds?: number[];
  runRefs?: string[];
  artifactIds?: number[];
  /**
   * Reserved state references for findings that have no link/run/artifact row
   * (for example `not-configured` or `unlinked`). They are still bound to the
   * exact project/phase/digest/criterion/verdict, never a wildcard.
   */
  stateRefs?: string[];
};

export const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/[\r\n\u2028\u2029]+/g, " ").trim().slice(0, max) : "";

export function isValidGateDigest(value: unknown): value is string {
  return typeof value === "string" && GATE_DIGEST_PATTERN.test(value);
}

export function boundedGateReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const reason = value.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  // Oversized input is rejected, never silently truncated into a valid reason.
  return reason.length > 0 && reason.length <= GATE_REASON_MAX_CHARS ? reason : null;
}

function uniquePositiveIntegers(value: unknown, max: number): number[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const ids = value.map((entry) => (typeof entry === "number" && Number.isSafeInteger(entry) && entry > 0 ? entry : null));
  if (ids.some((entry) => entry === null)) return null;
  return [...new Set(ids as number[])].sort((a, b) => a - b);
}

function uniqueRefs(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const refs = value.map((entry) => (typeof entry === "string" && entry.length > 0 && entry.length <= 200 ? entry : null));
  if (refs.some((entry) => entry === null)) return null;
  return [...new Set(refs as string[])].sort();
}

/** Validate and canonicalize a bounded scope. Unknown keys and empty scopes are rejected. */

export function parseGateScope(input: unknown): GateScope | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const allowed = new Set(["linkIds", "runRefs", "artifactIds", "stateRefs"]);
  if (Object.keys(source).some((key) => !allowed.has(key))) return null;
  const scope: GateScope = {};
  if (source.linkIds !== undefined) {
    const ids = uniquePositiveIntegers(source.linkIds, GATE_MAX_SCOPE_REFS);
    if (!ids) return null;
    scope.linkIds = ids;
  }
  if (source.runRefs !== undefined) {
    const refs = uniqueRefs(source.runRefs, GATE_MAX_SCOPE_REFS);
    if (!refs) return null;
    scope.runRefs = refs;
  }
  if (source.artifactIds !== undefined) {
    const ids = uniquePositiveIntegers(source.artifactIds, GATE_MAX_SCOPE_REFS);
    if (!ids) return null;
    scope.artifactIds = ids;
  }
  if (source.stateRefs !== undefined) {
    if (!Array.isArray(source.stateRefs) || source.stateRefs.length > GATE_MAX_SCOPE_REFS) return null;
    const states = source.stateRefs.map((entry) => (
      typeof entry === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(entry) ? entry : null
    ));
    if (states.some((entry) => entry === null)) return null;
    scope.stateRefs = [...new Set(states as string[])].sort();
  }
  const count = (scope.linkIds?.length ?? 0) + (scope.runRefs?.length ?? 0)
    + (scope.artifactIds?.length ?? 0) + (scope.stateRefs?.length ?? 0);
  if (count === 0 || count > GATE_MAX_SCOPE_REFS) return null;
  const serialized = JSON.stringify(scope);
  if (Buffer.byteLength(serialized, "utf8") > GATE_SCOPE_MAX_BYTES) return null;
  return scope;
}

export function scopeReferences(scope: GateScope): string[] {
  return [
    ...(scope.linkIds ?? []).map((id) => `verification-link:${id}`),
    ...(scope.runRefs ?? []).map((ref) => `verification-run:${ref}`),
    ...(scope.artifactIds ?? []).map((id) => `sdlc-artifact:${id}`),
    ...(scope.stateRefs ?? []).map((state) => `gate-state:${state}`),
  ];
}

/** Scope must be non-empty and wholly contained in the finding's stable refs. */

export function scopeCoversFinding(scope: GateScope, finding: GateFinding): boolean {
  const requested = scopeReferences(scope);
  if (requested.length === 0) return false;
  const available = new Set(finding.evidenceRefs);
  return requested.every((ref) => available.has(ref));
}

export function assertBoundedJson(value: unknown, maxBytes: number, label: string): void {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${label} is not serializable.`);
  }
  if (typeof serialized !== "string" || Buffer.byteLength(serialized, "utf8") > maxBytes) {
    throw new Error(`${label} exceeds its bound.`);
  }
}

export function assertNoSecretFields(value: unknown, depth = 0): void {
  if (depth > 12 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecretFields(item, depth + 1);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[^a-z]/g, "");
    if (["apikey", "secret", "token", "password", "authorization", "credential", "keyvalue", "privatekey"].includes(normalized)) {
      throw new Error("Gate ledger payload contains secret-shaped fields.");
    }
    assertNoSecretFields(child, depth + 1);
  }
}

/** Deterministic, bounded evaluation snapshot stored with a human decision. */

export function decisionEvaluationJson(
  evaluation: GateEvaluation,
  reviewer?: { authorIds: number[]; implementerIds: number[]; reviewerAgentId: number | null; reviewerName: string | null; slotCompared: boolean },
): Record<string, unknown> {
  const value = {
    method: evaluation.method,
    evidenceDigest: evaluation.evidenceDigest,
    evaluatedAt: evaluation.evaluatedAt,
    eligible: evaluation.eligible,
    findings: evaluation.findings.map((finding) => ({
      criterionId: finding.criterionId,
      ok: finding.ok,
      verdict: finding.verdict ?? null,
      reason: finding.reason.slice(0, 500),
      evidenceRefs: finding.evidenceRefs.slice(0, GATE_MAX_SCOPE_REFS),
      requiresHumanRiskAcceptance: finding.requiresHumanRiskAcceptance,
    })),
    reviewer: reviewer
      ? {
          authorIds: reviewer.authorIds.slice(0, 64),
          implementerIds: reviewer.implementerIds.slice(0, 64),
          authorCount: reviewer.authorIds.length,
          implementerCount: reviewer.implementerIds.length,
          reviewerAgentId: reviewer.reviewerAgentId,
          reviewerName: reviewer.reviewerName,
          slotCompared: reviewer.slotCompared,
        }
      : null,
  };
  assertBoundedJson(value, GATE_EVALUATION_MAX_BYTES, "Gate evaluation");
  assertNoSecretFields(value);
  return value;
}
