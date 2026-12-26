/**
 * AI-call redaction and body bounds (extracted from `ai-call-format.ts`):
 * credential-header masking, error categorisation, body hashing/truncation.
 * The security boundary for telemetry. Pure.
 */

import { AI_CALL_HEADER_VALUE_MAX } from "./ai-call-vocab";
import type { AiCallErrorCategory } from "./ai-call-vocab";
import { isObject } from "./ai-call-usage";

export const CREDENTIAL_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "api-key",
  "cookie",
  "set-cookie",
]);

/** Request headers whose value carries no secret and helps diagnose a call. */

export const REQUEST_ALLOWED = new Set(["content-type", "user-agent", "anthropic-version", "x-opencode-session", "accept"]);

/** Response headers worth keeping; rate-limit headers are matched by prefix below. */

export const RESPONSE_ALLOWED = new Set(["content-type", "x-request-id", "request-id", "date", "server"]);

export const AI_CALL_REDACTED = "[redacted]";

/**
 * Reduces a header map to what is safe to persist and display.
 *
 * Credential names are always redacted even if they somehow reach the allowlist. Custom
 * request headers are redacted by default: a stored header can carry a token, and the
 * allowlist is the only way a value survives. A blank value stays blank rather than claiming
 * to have redacted something.
 */

export function redactHeaders(
  headers: Record<string, string> | null | undefined,
  side: "request" | "response",
): Record<string, string> | null {
  if (!headers) return null;
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(headers)) {
    const name = rawName.trim().toLowerCase();
    if (!name) continue;
    const value = typeof rawValue === "string" ? rawValue : String(rawValue ?? "");
    const allowed =
      side === "request"
        ? REQUEST_ALLOWED.has(name)
        : RESPONSE_ALLOWED.has(name) || name.startsWith("x-ratelimit-");
    out[name] =
      CREDENTIAL_HEADERS.has(name) || !allowed
        ? AI_CALL_REDACTED
        : value.slice(0, AI_CALL_HEADER_VALUE_MAX);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/* ---------- failure classification ---------- */

/**
 * Maps any thrown value (plus an HTTP status when one is known) onto a safe category.
 *
 * Classification never inspects the provider's message text for its *content* — only for
 * stable markers (abort, fetch failure, JSON parse) — so no provider prose can leak into a
 * stored row. An unrecognised failure is reported as `network`: the call never produced a
 * usable provider response, which is what that category means here.
 */

export function safeErrorCategory(err: unknown, status?: number | null): AiCallErrorCategory {
  if (typeof status === "number" && Number.isFinite(status)) {
    if (status >= 400 && status < 500) return "http_4xx";
    if (status >= 500 && status < 600) return "http_5xx";
  }
  const name = isObject(err) && typeof err.name === "string" ? err.name : "";
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const code = isObject(err) && typeof err.code === "string" ? err.code : "";

  if (name === "TimeoutError" || name === "AbortError" || /\btimed?\s?out\b/i.test(message)) return "timeout";
  if (/no api key/i.test(message)) return "no_key";
  if (/empty reply/i.test(message)) return "empty_reply";
  if (name === "SyntaxError" || /unexpected (token|end of json)|malformed|invalid json/i.test(message)) return "malformed";
  if (/^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR)/.test(code) || /fetch failed|network|socket/i.test(message)) {
    return "network";
  }
  return "network";
}

/* ---------- bodies ---------- */

/**
 * SHA-256, implemented here in plain JavaScript.
 *
 * A hash identifies a request without storing it, so it is needed even when body capture is
 * off — but it must not drag `node:crypto` into a module the tests and the DTO layer both
 * import. This is the standard FIPS 180-4 construction, verified against the published
 * `"abc"` vector in `tests/ai-calls.test.mjs`.
 */

export const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));

export function sha256Bytes(input: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLength = input.length * 8;
  // Message + 0x80 + zero padding + 64-bit big-endian length, rounded to 64-byte blocks.
  const paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  const message = new Uint8Array(paddedLength);
  message.set(input);
  message[input.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const digest = new Uint8Array(32);
  const outView = new DataView(digest.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i], false);
  return digest;
}

/** SHA-256 hex of the serialised request body, so identical prompts can be compared. */

export function hashBody(body: string): string {
  const bytes = new TextEncoder().encode(body);
  return Array.from(sha256Bytes(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function byteSize(text: string | null | undefined): number {
  return text ? Buffer.byteLength(text, "utf8") : 0;
}

/**
 * Applies the operator's cap. `truncated` is true whenever anything was dropped, including the
 * `maxChars = 0` case, so a reader can never mistake a cut body for a complete one.
 */

export function truncateBody(
  body: string | null | undefined,
  maxChars: number,
): { text: string | null; truncated: boolean } {
  if (body === null || body === undefined) return { text: null, truncated: false };
  const cap = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 0;
  if (cap === 0) return { text: "", truncated: body.length > 0 };
  if (body.length <= cap) return { text: body, truncated: false };
  return { text: body.slice(0, cap), truncated: true };
}

/* ---------- settings ---------- */

/**
 * Returns a readable problem, or null when the input is fine. Bounds are enforced here and
 * again by the server action, never only in the UI.
 */

export const asInt = (raw: string): number | null => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Turns raw query parameters into a validated filter. Unknown or malformed values fall back to
 * "any" instead of throwing, so a hand-edited URL only ever narrows what it names.
 */
