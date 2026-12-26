import { aiProviderTimeoutMs } from "@/platform/config/ai";
import { readBoundedResponse } from "@/shared/bounded-response";
import type { ProviderErrorCategory } from "./contracts";

/**
 * Map any thrown value (plus an HTTP status when known) onto a wire-level
 * category. Mirrors the telemetry feature's `safeErrorCategory` heuristic
 * exactly — classification never inspects message *content*, only stable
 * markers (abort, fetch failure, JSON parse) — so no provider prose can
 * leak into a stored row. A contract test pins the two classifiers and
 * category unions together; keep them in sync or update both deliberately.
 */
export function classifyProviderError(err: unknown, status?: number | null): ProviderErrorCategory {
  if (typeof status === "number" && Number.isFinite(status)) {
    if (status >= 400 && status < 500) return "http_4xx";
    if (status >= 500 && status < 600) return "http_5xx";
  }
  const record = err !== null && typeof err === "object" && !Array.isArray(err) ? err as Record<string, unknown> : null;
  const name = typeof record?.name === "string" ? record.name : "";
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const code = typeof record?.code === "string" ? record.code : "";

  if (name === "TimeoutError" || name === "AbortError" || /\btimed?\s?out\b/i.test(message)) return "timeout";
  if (/no api key/i.test(message)) return "no_key";
  if (/empty reply/i.test(message)) return "empty_reply";
  if (name === "SyntaxError" || /unexpected (token|end of json)|malformed|invalid json/i.test(message)) return "malformed";
  if (/^(ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR)/.test(code) || /fetch failed|network|socket/i.test(message)) {
    return "network";
  }
  return "network";
}

/**
 * A failed provider attempt, carrying what telemetry needs without exposing it to callers.
 * The message is unchanged from the original implementation so every existing local fallback
 * and log line behaves exactly as before.
 */
export class ProviderCallError extends Error {
  readonly httpStatus: number | null;
  readonly responseHeaders: Record<string, string>;
  readonly responseBody: string | null;
  readonly category: ProviderErrorCategory;

  constructor(
    message: string,
    detail: { httpStatus: number | null; responseHeaders?: Record<string, string>; responseBody?: string | null; category: ProviderErrorCategory },
  ) {
    super(message);
    this.name = "ProviderCallError";
    this.httpStatus = detail.httpStatus;
    this.responseHeaders = detail.responseHeaders ?? {};
    this.responseBody = detail.responseBody ?? null;
    this.category = detail.category;
  }
}

/** Cumulative cap for one provider response body, counted as it streams (WP3 slice 3n). */
export const MAX_PROVIDER_RESPONSE_BYTES = 8 * 1024 * 1024;

interface ProviderResponse {
  json: unknown;
  status: number;
  headers: Record<string, string>;
  bodyText: string;
}

/**
 * Sends an OpenAI-compatible multimodal request and returns the raw response for the media
 * adapter's existing binary/JSON parser and telemetry owner. This transport deliberately
 * shares the text path's configurable deadline (`AI_PROVIDER_TIMEOUT_MS`, default 30 s)
 * and does not consume the body.
 */
export function postProviderMedia(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(aiProviderTimeoutMs()),
  });
}

/**
 * Sends one request and returns the diagnostics alongside the payload.
 *
 * The transport ceiling (`AI_PROVIDER_TIMEOUT_MS`, default 30 s), `no-store` cache and
 * error message shape are unchanged out of the box; what is new is that the status,
 * headers and raw body survive a failure, so a timeout, an HTTP error and a malformed
 * body are all recorded with real evidence instead of only a message.
 */
export async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<ProviderResponse> {
  // Keep the transport ceiling, while also honoring a foreground graph's shorter
  // caller-owned deadline. The text-only path passes no signal and is unchanged.
  const timeoutSignal = AbortSignal.timeout(aiProviderTimeoutMs());
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  // A timeout or a refused connection never produces a response. The thrown value is left
  // exactly as the runtime raised it (same message, same identity), so existing logs and local
  // fallbacks behave as before; `statusForError` classifies it on the way into telemetry.
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: requestSignal,
    cache: "no-store",
  });

  const responseHeaders = Object.fromEntries(response.headers.entries());
  // Stream the body under the transport deadline (through EOF) and a
  // cumulative byte cap: a slow-dripping or endless provider body is
  // cancelled at the cap instead of buffering without bound. An abort or
  // timeout during the read propagates its reason — it must never be
  // swallowed into an empty body that parses as {} — while other read
  // failures keep the historical empty-body handling.
  let bodyText = "";
  let bodyTruncated = false;
  try {
    const bounded = await readBoundedResponse(response, {
      maxBytes: MAX_PROVIDER_RESPONSE_BYTES,
      mode: "truncate",
      signal: requestSignal,
    });
    bodyText = bounded.text;
    bodyTruncated = bounded.truncated;
  } catch (error) {
    if (requestSignal.aborted) throw requestSignal.reason ?? error;
  }
  if (bodyTruncated) {
    const prefix = bodyText.slice(0, 1_000);
    if (!response.ok) {
      throw new ProviderCallError(`Provider responded ${response.status}: ${bodyText.slice(0, 300)}`, {
        httpStatus: response.status,
        responseHeaders,
        responseBody: prefix,
        category: classifyProviderError(null, response.status),
      });
    }
    throw new ProviderCallError(`Provider response exceeded the ${MAX_PROVIDER_RESPONSE_BYTES.toLocaleString("en-US")} byte limit`, {
      httpStatus: response.status,
      responseHeaders,
      responseBody: prefix,
      category: "malformed",
    });
  }
  if (!response.ok) {
    throw new ProviderCallError(`Provider responded ${response.status}: ${bodyText.slice(0, 300)}`, {
      httpStatus: response.status,
      responseHeaders,
      responseBody: bodyText,
      category: classifyProviderError(null, response.status),
    });
  }
  try {
    return { json: bodyText ? JSON.parse(bodyText) : {}, status: response.status, headers: responseHeaders, bodyText };
  } catch {
    throw new ProviderCallError("Provider returned a response that was not valid JSON", {
      httpStatus: response.status,
      responseHeaders,
      responseBody: bodyText,
      category: "malformed",
    });
  }
}
