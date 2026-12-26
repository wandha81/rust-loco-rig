import "server-only";
import { getToolRequest } from "./persistence/tool-requests";

/**
 * Read-only inspection of what one harness tool actually received and returned.
 *
 * `tool_execution_requests` already persists the validated arguments, the result (or the safe
 * error category/detail) and the principal. This module exposes that record to the audit detail
 * page, deliberately narrowly:
 *
 *   - credential-bearing headers, token-like JSON fields and URL userinfo/query secrets are
 *     masked before display;
 *   - the rendered JSON is capped, and the stored values are already bounded by the adapters;
 *   - it never returns approval token hashes or any column the caller does not render.
 *
 * It never writes.
 */

export const TOOL_INSPECTION_MAX_CHARS = 60_000;
export const REDACTED = "[redacted]";

const SENSITIVE_HEADER = /authorization|cookie|token|secret|api[-_]?key|password|passwd|auth/i;
const SENSITIVE_KEY =
  /^(token|access_token|refresh_token|csrf|csrf_token|secret|password|passwd|authorization|cookie|set-cookie|api_?key|x-api-key)$/i;
const SENSITIVE_QUERY = /^(access_?token|api[-_]?key|auth|authorization|code|key|password|passwd|secret|sig|signature|token)$/i;

function redactHeaders(headers: unknown): Record<string, string> {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return {};
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(headers as Record<string, unknown>)) {
    const name = rawName.trim();
    if (!name) continue;
    const value = typeof rawValue === "string" ? rawValue : String(rawValue ?? "");
    out[name] = SENSITIVE_HEADER.test(name) ? REDACTED : value.slice(0, 300);
  }
  return out;
}

/** Mask userinfo and sensitive query values so a URL can be shown without its credentials. */
export function maskUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return typeof raw === "string" ? raw : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.slice(0, 2_000);
  }
  if (url.username) url.username = REDACTED;
  if (url.password) url.password = REDACTED;
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE_QUERY.test(key)) url.searchParams.set(key, REDACTED);
  }
  return url.toString().slice(0, 2_000);
}

function redactJson(value: unknown, path: string[]): unknown {
  if (Array.isArray(value)) return value.map((item, index) => redactJson(item, [...path, String(index)]));
  if (value && typeof value === "object") {
    const key = path[path.length - 1] ?? "";
    if (key === "headers") return redactHeaders(value);
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(value)) out[childKey] = redactJson(child, [...path, childKey]);
    return out;
  }
  const key = path[path.length - 1] ?? "";
  if (typeof value === "string") {
    if (SENSITIVE_KEY.test(key)) return REDACTED;
    if (key === "url" || key === "finalUrl") return maskUrl(value);
    if (/^bearer\s+/i.test(value)) return `Bearer ${REDACTED}`;
    return value;
  }
  return value;
}

/** Pretty JSON, bounded, and never failing on an unserialisable value. */
function boundedJson(value: unknown): { text: string; truncated: boolean } {
  let text: string;
  try {
    text = JSON.stringify(redactJson(value, []), null, 2) ?? "null";
  } catch {
    text = String(value);
  }
  if (text.length <= TOOL_INSPECTION_MAX_CHARS) return { text, truncated: false };
  return { text: text.slice(0, TOOL_INSPECTION_MAX_CHARS), truncated: true };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** The field that carries the actual payload, whichever name the tool uses. */
function primaryBody(value: Record<string, unknown>): string | null {
  for (const key of ["body", "content", "text", "message"]) {
    if (typeof value[key] === "string") return value[key] as string;
  }
  return null;
}

export interface ToolCallInspection {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  principalName: string;
  principalSource: string;
  createdAt: string;
  completedAt: string | null;
  approvalChannel: string | null;
  errorCategory: string | null;
  errorDetail: string | null;
  request: { json: { text: string; truncated: boolean }; body: string | null };
  response: { json: { text: string; truncated: boolean }; body: string | null; truncated: boolean } | null;
}

export async function getToolCallInspection(requestId: string): Promise<ToolCallInspection | null> {
  if (typeof requestId !== "string" || requestId.length > 64) return null;
  const row = await getToolRequest(requestId).catch(() => null);
  if (!row) return null;

  const args = asRecord(row.argumentsJson);
  const result = asRecord(row.resultJson);
  const hasResult = row.resultJson !== null && row.resultJson !== undefined;

  return {
    requestId: row.requestId,
    toolName: row.toolName,
    toolVersion: row.toolVersion,
    status: row.status,
    principalName: row.principalNameSnapshot,
    principalSource: row.principalSource,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    approvalChannel: row.approvalChannel ?? null,
    errorCategory: row.errorCategory ?? null,
    errorDetail: row.errorDetail ?? null,
    request: { json: boundedJson(args), body: primaryBody(args) },
    response: hasResult
      ? {
          json: boundedJson(result),
          body: primaryBody(result),
          truncated: result.truncated === true,
        }
      : null,
  };
}
