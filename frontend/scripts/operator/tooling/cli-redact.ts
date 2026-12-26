/**
 * Operator CLI redaction (extracted from `cli-format.ts`): secret-shaped
 * text/value masking, bounded hashes/identities, ISO formatting. Pure:
 * no imports beyond relative siblings, no I/O.
 */

export const MAX_SUMMARY_CHARS = 160;

export const MAX_IDENTITY_CHARS = 200;

/** A masked value reveals nothing: not the value, not its length, not its type. */

export const SECRET_SHAPED_KEY = /pass(word|wd|phrase)?|secret|token|key|auth|credential|cookie|bearer/i;

const BEARER_RUN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

const SECRET_PAIR = /\b(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|credential|cookie|bearer)\b\s*[:=]\s*("[^"]*"|'[^']*'|\S+)/gi;

const LONG_HEX = /\b[0-9a-fA-F]{32,}\b/g;

const LONG_BASE64 = /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9+/=])/g;

/**
 * Mask anything secret-shaped inside free text: a bearer credential, a `key: value` pair, or a
 * long hex/base64 run (an API key, a token, a signature). Applied to every free-text field the CLI
 * prints, so a bot name or an event summary cannot smuggle a credential into a terminal.
 */

export function redactCliText(text: string): string {
  if (!text) return text;
  return text
    .replace(BEARER_RUN, `Bearer ${CLI_MASK}`)
    .replace(SECRET_PAIR, (match) => {
      const separator = match.search(/[:=]/);
      return separator < 0 ? CLI_MASK : `${match.slice(0, separator)}: ${CLI_MASK}`;
    })
    .replace(LONG_HEX, CLI_MASK)
    .replace(LONG_BASE64, CLI_MASK);
}

/** Deep-mask an arbitrary value: secret-shaped keys and secret-shaped text, bounded in depth. */

export function redactCliValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return CLI_MASK;
  if (typeof value === "string") return redactCliText(value);
  if (Array.isArray(value)) return value.map((item) => redactCliValue(item, depth + 1));
  if (value && typeof value === "object") {
    const masked: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      masked[key] = SECRET_SHAPED_KEY.test(key) ? CLI_MASK : redactCliValue(item, depth + 1);
    }
    return masked;
  }
  return value;
}

/** Only a well-formed SHA-256 fingerprint is ever printed as a hash; anything else is masked. */

export function boundedHash(value: unknown): string {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : CLI_MASK;
}

export function boundedIdentity(value: unknown): string {
  if (typeof value !== "string") return "";
  return redactCliText(value).slice(0, MAX_IDENTITY_CHARS);
}

/** ISO-8601 for a stored timestamp, or `null` when the field is absent. */

export function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/* ------------------------------------------------------------------ DTOs */

/** A masked value reveals nothing: not the value, not its length, not its type. */
export const CLI_MASK = "[masked]";
