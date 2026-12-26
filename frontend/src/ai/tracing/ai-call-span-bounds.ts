import type { TraceSpanStatus } from "./record-trace-span";

/**
 * Bounded, allow-listed attribute handling for Design B span rows.
 *
 * Only these keys may ever reach the port; every value is a primitive capped at
 * 120 characters, the key count is capped at 12 and the serialized JSON at 1024
 * bytes. Message, prompt, tool-argument and error content never appears: at most
 * a bounded argument hash (added by the callback writer).
 */

export const MAX_NAME_CHARS = 120;
export const MAX_ATTR_KEYS = 12;
export const MAX_ATTR_VALUE_CHARS = 120;
export const MAX_ATTRS_JSON_BYTES = 1024;

/** Diagnostic metadata keys allowed from callback payloads. */
export const ALLOWED_METADATA_KEYS = [
  "langgraph_node",
  "lc_agent_name",
  "ls_provider",
  "ls_model_type",
  "ls_model_name",
] as const;

/** Additional writer-computed keys (provider family, model id, tool name, arg hash). */
export const ALLOWED_COMPUTED_KEYS = ["provider", "model_id", "tool_name", "argument_hash"] as const;

const ALLOWED_ATTR_KEYS: readonly string[] = [...ALLOWED_METADATA_KEYS, ...ALLOWED_COMPUTED_KEYS];

/** Drops C0/C1 control characters without regex literals. */
function stripControl(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f && !(code >= 0x80 && code <= 0x9f)) out += char;
  }
  return out;
}

export function sanitizeName(raw: unknown, fallback: string): string {
  const text = typeof raw === "string" ? stripControl(raw).trim() : "";
  if (!text) return fallback;
  return text.length > MAX_NAME_CHARS ? text.slice(0, MAX_NAME_CHARS) : text;
}

function boundedValue(raw: unknown): string | number | boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw === "string") {
    const clean = stripControl(raw);
    return clean.length > MAX_ATTR_VALUE_CHARS ? clean.slice(0, MAX_ATTR_VALUE_CHARS) : clean;
  }
  return undefined;
}

/** Keep only allow-listed keys with bounded values, then bound the serialized size. */
export function sanitizeAttrs(candidates: Record<string, unknown>): Record<string, string | number | boolean> | null {
  const attrs: Record<string, string | number | boolean> = {};
  let keys = 0;
  for (const key of ALLOWED_ATTR_KEYS) {
    if (keys >= MAX_ATTR_KEYS) break;
    const value = boundedValue(candidates[key]);
    if (value === undefined) continue;
    attrs[key] = value;
    keys += 1;
  }
  if (!keys) return null;
  // Bound the serialized size deterministically: drop trailing keys until it fits.
  let entries = Object.entries(attrs);
  while (entries.length > 1 && Buffer.byteLength(JSON.stringify(Object.fromEntries(entries)), "utf8") > MAX_ATTRS_JSON_BYTES) {
    entries = entries.slice(0, -1);
  }
  const bounded = Object.fromEntries(entries);
  return Buffer.byteLength(JSON.stringify(bounded), "utf8") > MAX_ATTRS_JSON_BYTES ? null : bounded;
}

export function statusForError(err: unknown): TraceSpanStatus {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  return name === "AbortError" ? "cancelled" : "error";
}

/** Merges callback metadata/extra sources; filtering happens in `sanitizeAttrs`. */
export function mergeSources(...sources: Array<Record<string, unknown> | undefined | null>): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const [key, value] of Object.entries(source)) {
      if (ALLOWED_ATTR_KEYS.includes(key)) merged[key] = value;
    }
  }
  return merged;
}
