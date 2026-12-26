/**
 * Redaction primitives shared across features and platform (extracted from
 * `features/approvals/application/preview.ts` and
 * `features/delivery/infrastructure/versioned.ts`): the preview mask and
 * secret-shaped-key test, plus free-form memory-text redaction. Pure and
 * dependency-free so `platform/ai` may import it without crossing layers.
 */

/** A masked key reveals nothing: not the value, not its length, not its type. */
export const PREVIEW_MASK = "[masked]";

/** Keys whose value is treated as a secret regardless of what it looks like. */
export const SECRET_SHAPED_KEY = /pass(word)?|secret|token|key|auth|credential|cookie/i;

export function isSecretShapedKey(key: string): boolean {
  return SECRET_SHAPED_KEY.test(key);
}

/** Redact keyed secrets, recognizable standalone credential formats, and sensitive filenames. */
export function redactMemory(text: string): string {
  const maskValue = (value: string) => value.replace(/\b(?:Bearer\s+\S+|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/gi, PREVIEW_MASK);
  const walk = (value: unknown, depth: number): unknown => {
    if (depth > 12) return PREVIEW_MASK;
    if (typeof value === "string") return maskValue(value);
    if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [maskValue(key), isSecretShapedKey(key) ? PREVIEW_MASK : walk(item, depth + 1)]));
    return value;
  };
  try { return JSON.stringify(walk(JSON.parse(text), 0)); } catch { /* Plain markdown/text. */ }
  // Free-form secret assignments can span lines (for example YAML block scalars).
  // Mask the complete value rather than guessing where an assignment ends.
  if (/[\w.-]*(?:password|passphrase|secret|token|key|auth|credential|cookie)[\w.-]*["']?\s*[:=]/i.test(text)
    || /-----BEGIN [^-\r\n]*PRIVATE KEY-----/i.test(text)) return PREVIEW_MASK;
  return maskValue(text);
}
