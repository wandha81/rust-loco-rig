import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { rateLimitBuckets } from "@/platform/db/schema/index";
import { withProcessWriteLock } from "@/platform/db/process-lock";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { envValue } from "@/platform/config/env";

const DEFAULT_WINDOW_MS = 60_000;
const MAX_BUCKET_AGE_MS = 24 * 60 * 60 * 1000;

export type TrustedProxyRule = { cidr: string; hops: number };

type ParsedIp = { bytes: number[]; family: 4 | 6 };

function parseIp(value: string): ParsedIp | null {
  const candidate = value.replace(/^\[/, "").replace(/\](?::\d+)?$/, "");
  const v4 = candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = v4.slice(1).map(Number);
    if (octets.some((part) => part > 255)) return null;
    return { bytes: octets, family: 4 };
  }
  const normalized = candidate.toLowerCase();
  if (!normalized.includes(":") || normalized.includes("%")) return null;
  const compressed = normalized.indexOf("::");
  if (compressed >= 0 && normalized.indexOf("::", compressed + 2) >= 0) return null;
  const [head, tail] = compressed >= 0 ? normalized.split("::") : [normalized, ""];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const withIpv4 = [...left, ...right].find((part) => part.includes("."));
  let suffix: number[] = [];
  if (withIpv4) {
    const v4Suffix = parseIp(withIpv4);
    if (!v4Suffix || v4Suffix.family !== 4) return null;
    suffix = v4Suffix.bytes.slice(0, 4);
    const index = [...left, ...right].indexOf(withIpv4);
    (index < left.length ? left : right).splice(index - (index < left.length ? 0 : left.length), 1);
  }
  const groups = [...left, ...right];
  if (compressed < 0 && groups.length !== 8 || groups.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  const expanded = groups.map((part) => Number.parseInt(part, 16));
  if (compressed < 0) return { bytes: expanded.flatMap((part) => [part >> 8, part & 255]), family: 6 };
  const missing = 8 - expanded.length;
  if (missing < 1 || expanded.length + missing !== 8) return null;
  const parts = [...left.map((part) => Number.parseInt(part, 16)), ...Array(missing).fill(0), ...right.map((part) => Number.parseInt(part, 16))];
  return { bytes: [...parts.flatMap((part) => [part >> 8, part & 255]), ...suffix], family: 6 };
}

function cidrMatches(ip: ParsedIp, cidr: string): boolean {
  const [base, prefixRaw] = cidr.split("/");
  const network = parseIp(base);
  const prefix = Number(prefixRaw);
  if (!network || network.family !== ip.family || !Number.isInteger(prefix) || prefix < 0 || prefix > (ip.family === 4 ? 32 : 128)) return false;
  const full = Math.floor(prefix / 8);
  const remaining = prefix % 8;
  for (let index = 0; index < full; index++) {
    if (ip.bytes[index] !== network.bytes[index]) return false;
  }
  if (remaining === 0) return true;
  const mask = 0xff << (8 - remaining) & 0xff;
  return (ip.bytes[full] & mask) === (network.bytes[full] & mask);
}

/** Only configured trusted hops contribute to the identity. The closest hop is never client-forgeable. */
export function requestIp(requestHeaders: Headers, rules: TrustedProxyRule[]): string {
  const remote = requestHeaders.get("x-real-ip")?.trim() || "direct";
  if (!parseIp(remote)) return "direct";
  const entries = (requestHeaders.get("x-forwarded-for") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  let hops = 0;
  for (const rule of rules) if (cidrMatches(parseIp(remote)!, rule.cidr)) hops = Math.max(hops, rule.hops);
  if (hops === 0) return remote;
  const index = entries.length - hops;
  const selected = index >= 0 && parseIp(entries[index]) ? entries[index] : remote;
  return selected.toLowerCase().slice(0, 64);
}

export function parseTrustedProxyRules(value: string | undefined): TrustedProxyRule[] {
  return (value ?? "").split(",").map((part) => part.trim()).filter(Boolean).flatMap((part) => {
    const [host, prefix, hopsRaw, ...extra] = part.split("/");
    const hops = Number(hopsRaw);
    if (extra.length || !parseIp(host) || !/^\d{1,3}$/.test(prefix) || !Number.isInteger(hops) || hops < 1 || hops > 16) return [];
    if (Number(prefix) > (host.includes(":") ? 128 : 32)) return [];
    return [{ cidr: `${host}/${prefix}`, hops }];
  });
}

/** Hash at the limiter boundary so raw emails, session ids and IP addresses never enter the table. */
export function rateLimitKey(scope: string, identity: string): string {
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(scope) || identity.length > 512) throw new Error("Invalid rate-limit key");
  return createHash("sha256").update(`${scope}\0${identity}`, "utf8").digest("hex");
}

/** Atomic fixed-window counter. Any storage failure denies the protected operation. */
export async function takeRateLimitSlot(options: {
  scope: string;
  identity: string;
  limit: number;
  windowMs?: number;
  now?: number;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const { scope, limit } = options;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options.now ?? Date.now();
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1 || !Number.isFinite(now)) {
    throw new Error("Invalid rate-limit policy");
  }
  const keyHash = rateLimitKey(scope, options.identity);
  const startedAt = new Date(Math.floor(now / windowMs) * windowMs);
  const expiresAt = new Date(startedAt.getTime() + windowMs);
  const result = await withSqliteBusyRetry(() => withProcessWriteLock(() => db.insert(rateLimitBuckets).values({ keyHash, windowStartedAt: startedAt, count: 1, updatedAt: new Date(now) })
    .onConflictDoUpdate({
      target: rateLimitBuckets.keyHash,
      set: {
        windowStartedAt: sql`case when ${rateLimitBuckets.windowStartedAt} = ${startedAt.getTime()} then ${rateLimitBuckets.windowStartedAt} else ${startedAt.getTime()} end`,
        count: sql`case when ${rateLimitBuckets.windowStartedAt} = ${startedAt.getTime()} then min(${limit} + 1, ${rateLimitBuckets.count} + 1) else 1 end`,
        updatedAt: new Date(now),
      },
    })
    .returning({ count: rateLimitBuckets.count, windowStartedAt: rateLimitBuckets.windowStartedAt })));
  const row = result[0];
  if (!row) throw new Error("Rate limiter did not return a counter");
  const currentStart = row.windowStartedAt.getTime() === startedAt.getTime() ? startedAt : expiresAt;
  return {
    allowed: row.count <= limit,
    remaining: Math.max(0, limit - row.count),
    retryAfterSeconds: Math.max(1, Math.ceil((currentStart.getTime() + windowMs - now) / 1000)),
  };
}

/** Request identity from the trusted proxy chain; unknown/malformed peers share one conservative bucket. */
export async function requestRateLimitIdentity(scope: string): Promise<string> {
  const requestHeaders = await headers();
  return rateLimitKey(scope, requestIp(requestHeaders, parseTrustedProxyRules(envValue("TRUSTED_PROXY_CIDRS"))));
}

/** Opportunistic housekeeping; an unavailable cleanup must never weaken the authoritative counter. */
export async function pruneRateLimitBuckets(): Promise<void> {
  await db.delete(rateLimitBuckets).where(and(
    sql`${rateLimitBuckets.updatedAt} < ${new Date(Date.now() - MAX_BUCKET_AGE_MS).getTime()}`,
    sql`${rateLimitBuckets.windowStartedAt} < ${new Date(Date.now() - MAX_BUCKET_AGE_MS).getTime()}`,
  ));
}
