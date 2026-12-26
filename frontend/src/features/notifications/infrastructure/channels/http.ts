import type { ChannelSendResult } from "./base";
import { envValue } from "@/platform/config/env";

const PROVIDER_TIMEOUT_MS = 10_000;

/** Never persist or return a provider response body, URL, or credential. */
export function redactProviderError(channel: string, message: unknown): string {
  let safe = typeof message === "string" ? message : "Provider request failed";
  for (const name of ["TELEGRAM_BOT_TOKEN", "DISCORD_WEBHOOK_URL", "WHATSAPP_TOKEN", "WHATSAPP_APP_SECRET", "TWILIO_AUTH_TOKEN", "RESEND_API_KEY", "SENDGRID_API_KEY", "POSTMARK_API_KEY"]) {
    const secret = envValue(name) ?? "";
    if (secret.length >= 4) safe = safe.split(secret).join("[redacted]");
  }
  safe = safe
    .replace(/bot\d+:[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/https?:\/\/\S+/g, "[redacted-url]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b[A-Za-z0-9_+/=-]{28,}\b/g, "[redacted]");
  return `${channel} send failed: ${safe}`.slice(0, 300);
}

export function providerStatusError(provider: string, status: number): string {
  return redactProviderError(provider, `HTTP ${Number.isInteger(status) ? status : 502}`);
}

/** Abort the actual request so a timed-out fetch cannot continue consuming the worker. */
export async function providerFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
}

export function providerFailure(error: unknown, channel: string): ChannelSendResult {
  const aborted = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  return { ok: false, error: redactProviderError(channel, aborted ? "request timed out" : error) };
}
