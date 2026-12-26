/**
 * Operator CLI DTO allowlists (extracted from `cli-format.ts`): every DTO
 * is built by naming its fields explicitly — never by spreading a row —
 * so a new column cannot leak by accident. Pure: no I/O.
 */

import { MAX_IDENTITY_CHARS, MAX_SUMMARY_CHARS, boundedHash, boundedIdentity, redactCliText, toIsoString } from "./cli-redact";

export interface CliHealthDTO {
  harness: boolean;
  aiToolCalls: boolean;
  files: boolean;
  database: boolean;
  telegramConfigured: boolean;
  telegramReason: string | null;
}

/** `health` prints booleans and the safe reason code only — never an id, URL, path or value. */

export function safeHealthDTO(
  flags: { harness: boolean; aiToolCalls: boolean; files: boolean; database: boolean },
  telegram: { ok: boolean; reason?: string },
): CliHealthDTO {
  return {
    harness: Boolean(flags.harness),
    aiToolCalls: Boolean(flags.aiToolCalls),
    files: Boolean(flags.files),
    database: Boolean(flags.database),
    telegramConfigured: Boolean(telegram.ok),
    telegramReason: telegram.ok ? null : (telegram.reason ?? null),
  };
}

export interface CliToolDTO {
  name: string;
  version: number;
  capability: string;
  risk: string;
  requiresApproval: boolean;
  advertised: boolean;
  reason: string;
}

/**
 * `advertised` is the policy projection for a principal with no identity, which is the only
 * principal this CLI can honestly present. Per-agent authorization is deliberately not evaluated:
 * the CLI has no caller identity and must never invent one.
 */

export function safeToolDTO(
  tool: { name: string; version: number; capability: string; risk: string },
  decision: { allowed: boolean; requiresApproval: boolean; reason: string },
): CliToolDTO {
  return {
    name: String(tool.name),
    version: Number(tool.version),
    capability: String(tool.capability),
    risk: String(tool.risk),
    requiresApproval: Boolean(decision.requiresApproval),
    advertised: Boolean(decision.allowed),
    reason: redactCliText(String(decision.reason ?? "")).slice(0, MAX_SUMMARY_CHARS),
  };
}

export interface CliRequestListDTO {
  requestId: string;
  toolName: string;
  toolVersion: number;
  requester: string;
  status: string;
  createdAt: string | null;
  expiresAt: string | null;
  challengeIssued: boolean;
}

export function safeRequestListDTO(row: {
  requestId: string;
  toolName: string;
  toolVersion: number;
  principalName?: string | null;
  status: string;
  createdAt: Date | string;
  expiresAt?: Date | string | null;
  challengeIssued?: boolean;
}): CliRequestListDTO {
  return {
    requestId: redactCliText(String(row.requestId)).slice(0, MAX_IDENTITY_CHARS),
    toolName: String(row.toolName),
    toolVersion: Number(row.toolVersion),
    requester: boundedIdentity(row.principalName),
    status: String(row.status),
    createdAt: toIsoString(row.createdAt),
    expiresAt: toIsoString(row.expiresAt),
    challengeIssued: Boolean(row.challengeIssued),
  };
}

export interface CliRequestShowDTO {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  requester: string;
  argumentsHash: string;
  createdAt: string | null;
  updatedAt: string | null;
  completedAt: string | null;
  errorCategory: string | null;
}

/**
 * The narrow projection of a request row. `argumentsJson`, `resultJson`, `errorDetail`, the token
 * hashes, the Telegram callback reference, the approval channel and the numeric principal id are
 * all absent by construction, not by redaction.
 */

export function safeRequestShowDTO(row: {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  principalNameSnapshot?: string | null;
  argumentsHash: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  completedAt?: Date | string | null;
  errorCategory?: string | null;
}): CliRequestShowDTO {
  return {
    requestId: redactCliText(String(row.requestId)).slice(0, MAX_IDENTITY_CHARS),
    toolName: String(row.toolName),
    toolVersion: Number(row.toolVersion),
    status: String(row.status),
    requester: boundedIdentity(row.principalNameSnapshot),
    argumentsHash: boundedHash(row.argumentsHash),
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
    completedAt: toIsoString(row.completedAt),
    errorCategory: row.errorCategory ? String(row.errorCategory) : null,
  };
}

export interface CliEventDTO {
  fromStatus: string | null;
  toStatus: string;
  actorName: string;
  summary: string;
  createdAt: string | null;
}

/** One audit row: the bounded summary is redacted and cut, and no hash is printed at all. */

export function safeEventDTO(row: {
  fromStatus?: string | null;
  toStatus: string;
  /** The persistence reader's field name; `actorNameSnapshot` is accepted for the raw column. */
  actorName?: string | null;
  actorNameSnapshot?: string | null;
  summary?: string | null;
  createdAt: Date | string;
}): CliEventDTO {
  return {
    fromStatus: row.fromStatus ? String(row.fromStatus) : null,
    toStatus: String(row.toStatus),
    actorName: boundedIdentity(row.actorName ?? row.actorNameSnapshot),
    summary: redactCliText(String(row.summary ?? "")).slice(0, MAX_SUMMARY_CHARS),
    createdAt: toIsoString(row.createdAt),
  };
}

/* ------------------------------------------------------------------ text mode */
