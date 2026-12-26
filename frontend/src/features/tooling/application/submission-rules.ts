/**
 * Tool submission rules (N4.1 slice 1): the pure envelope validation and the idempotency identity
 * check, extracted from `infrastructure/orchestrator.ts`. No database, no framework, no `ai/`
 * import: the source predicate is an injected port, and the request identity is a structural
 * type, so the rules stay testable and the application layer keeps its ports-only boundary.
 */

export const TOOL_IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;

/** Structural view of a submission: the fields the envelope check reads. */
export interface SubmissionEnvelope {
  toolName: unknown;
  toolVersion: unknown;
  principal: { agentId: number | null; source: unknown } | null | undefined;
  source: unknown;
  idempotencyKey: unknown;
}

/** Port: the source-kind predicate (implemented by `ai/tools/policy` at the composition edge). */
export type IsKnownSource = (value: unknown) => boolean;

/** Structural view of a stored request, used for the idempotent-replay identity check. */
export interface StoredRequestIdentity {
  toolName: string;
  toolVersion: number;
  argumentsHash: string;
  principalAgentId: number | null;
  principalSource: string;
  source: string;
}

/** The first failing rule's message, or `null` when the envelope is well formed. */
export function validateSubmissionEnvelope(input: SubmissionEnvelope, isKnownSource: IsKnownSource): string | null {
  if (!input || typeof input !== "object") return "Tool request is invalid.";
  // M1 includes two-level file names and three-level fixed DB names (db.projects.list).
  const name = input.toolName;
  if (typeof name !== "string" || !/^[a-z]+(?:\.[a-z_]+){1,2}$/.test(name) || name.length < 3 || name.length > 40) {
    return "Tool name is invalid.";
  }
  if (!Number.isSafeInteger(input.toolVersion) || (input.toolVersion as number) < 1) return "Tool version is invalid.";
  if (!input.principal || typeof input.principal !== "object") return "Tool principal is invalid.";
  const agentId = input.principal.agentId;
  if (agentId !== null && (!Number.isSafeInteger(agentId) || agentId < 1)) {
    return "Tool principal is invalid.";
  }
  if (!isKnownSource(input.principal.source) || !isKnownSource(input.source) || input.principal.source !== input.source) {
    return "Tool source is invalid.";
  }
  if (typeof input.idempotencyKey !== "string" || !TOOL_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey)) {
    return "Idempotency key is invalid.";
  }
  return null;
}

/** True when a stored request was created by exactly this submission (same tool, arguments and principal). */
export function storedRequestMatches(
  row: StoredRequestIdentity,
  input: { toolName: string; toolVersion: number; principal: { agentId: number | null; source: string }; source: string },
  argumentsHash: string,
): boolean {
  return row.toolName === input.toolName &&
    row.toolVersion === input.toolVersion &&
    row.argumentsHash === argumentsHash &&
    row.principalAgentId === input.principal.agentId &&
    row.principalSource === input.principal.source &&
    row.source === input.source;
}
