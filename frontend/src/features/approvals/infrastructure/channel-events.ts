import "server-only";
import { desc, eq, inArray, lt } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { sha256Hex } from "@/ai/tools/contracts";
import type { ApprovalChannelEventDTO } from "@/features/approvals/application/channel-events";
export type { ApprovalChannelEventDTO } from "@/features/approvals/application/channel-events";

/**
 * Capture of the inbound request that carried an approve/reject decision.
 *
 * The raw body is redacted and bounded before it is stored, and this module never throws: a
 * capture failure must not change the decision it describes. It is diagnostic evidence, not a
 * decision record and not a bearer store.
 */

export const APPROVAL_CAPTURE_MAX_BODY = 16_384;
export const CAPTURE_REDACTED = "[redacted]";

const SENSITIVE_HEADER = /authorization|cookie|token|secret|api[-_]?key|password|passwd|csrf/i;
const SENSITIVE_KEY =
  /^(token|access_token|refresh_token|csrf|csrf_token|secret|password|passwd|authorization|cookie|set-cookie|api_?key|x-api-key|x-telegram-bot-api-secret-token)$/i;

function headerEntries(headers: Headers | Record<string, string>): [string, string][] {
  if (headers instanceof Headers) return [...headers.entries()];
  return Object.entries(headers);
}

/** Keep header names, mask credential values, cap each value. */
export function redactApprovalHeaders(
  headers: Headers | Record<string, string> | null | undefined,
): Record<string, string> {
  if (!headers) return {};
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of headerEntries(headers)) {
    const name = rawName.trim().toLowerCase();
    if (!name) continue;
    const value = String(rawValue ?? "");
    out[name] = SENSITIVE_HEADER.test(name) ? CAPTURE_REDACTED : value.slice(0, 300);
  }
  return out;
}

function redactValue(value: unknown, path: string[]): unknown {
  if (Array.isArray(value)) return value.map((item, index) => redactValue(item, [...path, String(index)]));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) out[key] = redactValue(child, [...path, key]);
    return out;
  }
  const key = path[path.length - 1] ?? "";
  const parent = path[path.length - 2] ?? "";
  // Telegram user/chat/callback ids are personal identifiers the ingress never logs.
  if (key === "id" && (parent === "from" || parent === "chat" || parent === "callback_query")) {
    return typeof value === "number" ? -1 : CAPTURE_REDACTED;
  }
  if (typeof value === "string") {
    if (SENSITIVE_KEY.test(key)) return CAPTURE_REDACTED;
    if (/^[a-f\d]{32}$/i.test(value)) return CAPTURE_REDACTED; // opaque Telegram callback reference
    if (/^(approve|reject|execute):/i.test(value)) return `${value.split(":")[0]}:${CAPTURE_REDACTED}`;
    if (/^bearer\s+/i.test(value)) return `Bearer ${CAPTURE_REDACTED}`;
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  return value;
}

/** Redact a JSON body by structure, or mask token-like text when it is not JSON. */
export function redactApprovalBody(raw: string): string {
  if (!raw) return "";
  let parsed: unknown;
  let isJson = true;
  try {
    parsed = JSON.parse(raw);
  } catch {
    isJson = false;
  }
  if (isJson) {
    try {
      return JSON.stringify(redactValue(parsed, []), null, 2);
    } catch {
      return CAPTURE_REDACTED;
    }
  }
  return raw
    .replace(/(bearer\s+)[^\s"']+/gi, `$1${CAPTURE_REDACTED}`)
    .replace(/((?:token|secret|password|csrf)[^=:\s]*[=:]\s*)["']?[^&\s"']+/gi, `$1${CAPTURE_REDACTED}`);
}

export interface ApprovalChannelEventInput {
  channel: "telegram" | "email";
  surface: "tool_harness" | "legacy_remote";
  toolRequestId?: string | null;
  approvalRequestId?: number | null;
  remoteExecutionJobId?: number | null;
  decision?: "approved" | "rejected" | "execute" | null;
  outcome?: string | null;
  httpStatus?: number | null;
  method: string;
  path: string;
  headers?: Headers | Record<string, string> | null;
  body?: string | null;
  /** The reply this exchange produced (ack text or JSON). */
  responseStatus?: number | null;
  responseHeaders?: Headers | Record<string, string> | null;
  responseBody?: string | null;
}

/** Best-effort insert. Never throws and never changes the caller's outcome. */
export async function recordApprovalChannelEvent(input: ApprovalChannelEventInput): Promise<void> {
  try {
    const rawBody = typeof input.body === "string" ? input.body : "";
    const full = redactApprovalBody(rawBody);
    const body = full.slice(0, APPROVAL_CAPTURE_MAX_BODY);
    const rawResponse = typeof input.responseBody === "string" ? input.responseBody : "";
    const fullResponse = redactApprovalBody(rawResponse);
    const responseBody = fullResponse.slice(0, APPROVAL_CAPTURE_MAX_BODY);
    await db.insert(s.approvalChannelEvents).values({
      channel: input.channel,
      surface: input.surface,
      toolRequestId: input.toolRequestId ?? null,
      approvalRequestId: input.approvalRequestId ?? null,
      remoteExecutionJobId: input.remoteExecutionJobId ?? null,
      decision: input.decision ?? null,
      outcome: input.outcome ? input.outcome.slice(0, 80) : null,
      httpStatus: input.httpStatus ?? null,
      method: input.method.slice(0, 16),
      path: input.path.slice(0, 500),
      requestHeadersJson: redactApprovalHeaders(input.headers),
      requestBody: body || null,
      responseStatus: input.responseStatus ?? null,
      responseHeadersJson: redactApprovalHeaders(input.responseHeaders),
      responseBody: responseBody || null,
      bodyHash: rawBody ? sha256Hex(rawBody) : "",
      bodyTruncated:
        full.length > APPROVAL_CAPTURE_MAX_BODY || fullResponse.length > APPROVAL_CAPTURE_MAX_BODY,
    });
  } catch {
    // Diagnostic capture only.
  }
}

const LIST_COLUMNS = {
  id: s.approvalChannelEvents.id,
  channel: s.approvalChannelEvents.channel,
  surface: s.approvalChannelEvents.surface,
  toolRequestId: s.approvalChannelEvents.toolRequestId,
  approvalRequestId: s.approvalChannelEvents.approvalRequestId,
  remoteExecutionJobId: s.approvalChannelEvents.remoteExecutionJobId,
  decision: s.approvalChannelEvents.decision,
  outcome: s.approvalChannelEvents.outcome,
  httpStatus: s.approvalChannelEvents.httpStatus,
  method: s.approvalChannelEvents.method,
  path: s.approvalChannelEvents.path,
  requestHeadersJson: s.approvalChannelEvents.requestHeadersJson,
  requestBody: s.approvalChannelEvents.requestBody,
  responseStatus: s.approvalChannelEvents.responseStatus,
  responseHeadersJson: s.approvalChannelEvents.responseHeadersJson,
  responseBody: s.approvalChannelEvents.responseBody,
  bodyHash: s.approvalChannelEvents.bodyHash,
  bodyTruncated: s.approvalChannelEvents.bodyTruncated,
  createdAt: s.approvalChannelEvents.createdAt,
} as const;

interface ApprovalChannelRow {
  id: number;
  channel: string;
  surface: string;
  toolRequestId: string | null;
  approvalRequestId: number | null;
  remoteExecutionJobId: number | null;
  decision: string | null;
  outcome: string | null;
  httpStatus: number | null;
  method: string;
  path: string;
  requestHeadersJson: Record<string, string> | null;
  requestBody: string | null;
  responseStatus: number | null;
  responseHeadersJson: Record<string, string> | null;
  responseBody: string | null;
  bodyHash: string;
  bodyTruncated: boolean;
  createdAt: Date;
}

function toDTO(row: ApprovalChannelRow): ApprovalChannelEventDTO {
  return {
    id: row.id,
    channel: row.channel,
    surface: row.surface,
    toolRequestId: row.toolRequestId,
    approvalRequestId: row.approvalRequestId,
    remoteExecutionJobId: row.remoteExecutionJobId,
    decision: row.decision,
    outcome: row.outcome,
    httpStatus: row.httpStatus,
    method: row.method,
    path: row.path,
    requestHeaders: row.requestHeadersJson ?? {},
    requestBody: row.requestBody,
    responseStatus: row.responseStatus,
    responseHeaders: row.responseHeadersJson ?? {},
    responseBody: row.responseBody,
    bodyHash: row.bodyHash,
    bodyTruncated: row.bodyTruncated,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Captured requests for one harness tool request, newest first. */
export async function listApprovalChannelEvents(toolRequestId: string): Promise<ApprovalChannelEventDTO[]> {
  if (typeof toolRequestId !== "string" || !toolRequestId) return [];
  const rows = await db
    .select(LIST_COLUMNS)
    .from(s.approvalChannelEvents)
    .where(eq(s.approvalChannelEvents.toolRequestId, toolRequestId))
    .orderBy(desc(s.approvalChannelEvents.createdAt), desc(s.approvalChannelEvents.id))
    .limit(50)
    .catch(() => []);
  return rows.map(toDTO);
}

/**
 * Delete captures older than the audit retention window. The decision itself lives in
 * `tool_approvals` / `remote_provider_events`, so this removes only the redacted diagnostic
 * copy. Returns how many rows were removed.
 */
export async function pruneApprovalChannelEvents(now: Date = new Date()): Promise<number> {
  const { getRetentionDays, retentionCutoff, RETENTION_RUN_CAP } = await import("@/features/audit/server/retention-actions");
  const cutoff = retentionCutoff(await getRetentionDays(), now);
  if (!cutoff) return 0;
  const rows = await db
    .select({ id: s.approvalChannelEvents.id })
    .from(s.approvalChannelEvents)
    .where(lt(s.approvalChannelEvents.createdAt, cutoff))
    .limit(RETENTION_RUN_CAP);
  if (!rows.length) return 0;
  await db.delete(s.approvalChannelEvents).where(inArray(s.approvalChannelEvents.id, rows.map((row) => row.id)));
  return rows.length;
}

/** Recent captures across both surfaces, for the legacy approval boundary. */
export async function listRecentApprovalChannelEvents(limit = 100): Promise<ApprovalChannelEventDTO[]> {
  const rows = await db
    .select(LIST_COLUMNS)
    .from(s.approvalChannelEvents)
    .orderBy(desc(s.approvalChannelEvents.createdAt), desc(s.approvalChannelEvents.id))
    .limit(Math.min(Math.max(limit, 1), 200))
    .catch(() => []);
  return rows.map(toDTO);
}
