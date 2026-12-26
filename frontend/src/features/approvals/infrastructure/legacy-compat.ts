import "server-only";
import { createHash } from "node:crypto";
import type { RemoteChannel } from "@/shared/remote-execution";
import { envIsLiteral } from "@/platform/config/env";

/** Exact-literal, default-off gate for the pre-harness external approval/execution surface. */
export function legacyRemoteApprovalsEnabled(): boolean {
  return envIsLiteral("LEGACY_REMOTE_APPROVALS_ENABLED", "true");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Normalize only provider identity syntax; never lowercase arbitrary display names. */
export function normalizeActorRef(channel: RemoteChannel, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 320) return null;
  if (channel === "email") {
    const match = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.exec(trimmed);
    return match ? trimmed.toLowerCase() : null;
  }
  if (channel === "telegram" || channel === "discord") {
    return /^[1-9]\d{0,19}$/.test(trimmed) ? trimmed : null;
  }
  if (channel === "whatsapp") {
    const digits = trimmed.replace(/[+\s()-]/g, "");
    return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
  }
  return null;
}

/** Bound anything persisted or returned from a token-bearing execution path. */
export function boundedJson(value: unknown, maxBytes = 16_384): Record<string, unknown> {
  let json: string;
  try {
    json = JSON.stringify(value ?? null);
  } catch {
    return { ok: false, error: "result_unavailable" };
  }
  if (json.length > maxBytes) return { ok: true, truncated: true, bytes: Buffer.byteLength(json) };
  return (JSON.parse(json) as Record<string, unknown>) ?? { ok: true };
}
