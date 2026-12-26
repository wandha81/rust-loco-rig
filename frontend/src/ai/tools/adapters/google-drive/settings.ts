import "server-only";
import { type HttpEgressDependencies } from "@/features/tooling";

/**
 * Every tunable lives in the environment; these are only the fallbacks used when a variable is
 * unset. An explicit value outside its documented range falls back to the default, so a typo can
 * never widen a guard silently; `.env.example` documents each range.
 */
export const DRIVE_DEFAULTS = Object.freeze({
  apiBaseUrl: "https://www.googleapis.com",
  tokenUrl: "https://oauth2.googleapis.com/token",
  scope: "https://www.googleapis.com/auth/drive",
  timeoutMs: 15_000,
  tokenTimeoutMs: 10_000,
  maxResponseBytes: 64 * 1024,
  maxResultBytes: 50_000,
  maxContentBytes: 48 * 1024,
  pageSize: 25,
  maxPageSize: 100,
  readChars: 20_000,
  maxAncestryNodes: 20,
  maxPermissions: 100,
  tokenRefreshSkewSeconds: 60,
  jwtTtlSeconds: 3600,
  shareRoles: ["reader", "commenter", "writer"] as readonly ShareRole[],
});

/** Ranges accepted for the numeric tunables. Anything else falls back to the default. */
export const GOOGLE_DRIVE_LIMITS = Object.freeze({
  timeoutMs: { min: 1_000, max: 120_000 },
  tokenTimeoutMs: { min: 1_000, max: 60_000 },
  maxResponseBytes: { min: 4_096, max: 1_048_576 },
  maxResultBytes: { min: 4_096, max: 1_048_576 },
  maxContentBytes: { min: 1_024, max: 262_144 },
  pageSize: { min: 1, max: 100 },
  maxPageSize: { min: 1, max: 100 },
  readChars: { min: 1_000, max: 48_000 },
  maxAncestryNodes: { min: 1, max: 100 },
  maxPermissions: { min: 1, max: 1_000 },
  tokenRefreshSkewSeconds: { min: 0, max: 900 },
  jwtTtlSeconds: { min: 300, max: 3600 },
});

export type ShareRole = "reader" | "commenter" | "writer";

export interface GoogleDriveSettings {
  apiBaseUrl: string;
  tokenUrl: string;
  scope: string;
  timeoutMs: number;
  tokenTimeoutMs: number;
  maxResponseBytes: number;
  maxResultBytes: number;
  maxContentBytes: number;
  pageSize: number;
  maxPageSize: number;
  readChars: number;
  maxAncestryNodes: number;
  maxPermissions: number;
  tokenRefreshSkewMs: number;
  jwtTtlSeconds: number;
  shareRoles: readonly ShareRole[];
}

function envInt(env: NodeJS.ProcessEnv, name: string, fallback: number, range: { min: number; max: number }): number {
  const raw = (env[name] ?? "").trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= range.min && value <= range.max ? value : fallback;
}

function envHttpUrl(env: NodeJS.ProcessEnv, name: string, fallback: string, httpsOnly: boolean): string {
  const raw = (env[name] ?? "").trim();
  if (!raw) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return fallback;
  }
  if (parsed.username || parsed.password) return fallback;
  if (parsed.protocol !== "https:" && (httpsOnly || parsed.protocol !== "http:")) return fallback;
  return parsed.toString().replace(/\/+$/, "");
}

function envShareRoles(env: NodeJS.ProcessEnv): readonly ShareRole[] {
  const raw = (env.GOOGLE_DRIVE_ALLOWED_SHARE_ROLES ?? "").trim();
  if (!raw) return DRIVE_DEFAULTS.shareRoles;
  const roles = raw.split(",").map((role) => role.trim().toLowerCase());
  if (!roles.length || roles.some((role) => role !== "reader" && role !== "commenter" && role !== "writer")) {
    return DRIVE_DEFAULTS.shareRoles;
  }
  return [...new Set(roles)] as ShareRole[];
}

/** Resolve the live Drive settings. Read per call so tests and restarts see the current env. */
export function googleDriveSettings(env: NodeJS.ProcessEnv = process.env): GoogleDriveSettings {
  const maxPageSize = envInt(env, "GOOGLE_DRIVE_MAX_PAGE_SIZE", DRIVE_DEFAULTS.maxPageSize, GOOGLE_DRIVE_LIMITS.maxPageSize);
  const pageSize = Math.min(
    envInt(env, "GOOGLE_DRIVE_PAGE_SIZE", DRIVE_DEFAULTS.pageSize, GOOGLE_DRIVE_LIMITS.pageSize),
    maxPageSize,
  );
  return {
    apiBaseUrl: envHttpUrl(env, "GOOGLE_DRIVE_API_BASE_URL", DRIVE_DEFAULTS.apiBaseUrl, false),
    tokenUrl: envHttpUrl(env, "GOOGLE_DRIVE_TOKEN_URL", DRIVE_DEFAULTS.tokenUrl, true),
    scope: envHttpUrl(env, "GOOGLE_DRIVE_SCOPE", DRIVE_DEFAULTS.scope, true),
    timeoutMs: envInt(env, "GOOGLE_DRIVE_TIMEOUT_MS", DRIVE_DEFAULTS.timeoutMs, GOOGLE_DRIVE_LIMITS.timeoutMs),
    tokenTimeoutMs: envInt(env, "GOOGLE_DRIVE_TOKEN_TIMEOUT_MS", DRIVE_DEFAULTS.tokenTimeoutMs, GOOGLE_DRIVE_LIMITS.tokenTimeoutMs),
    maxResponseBytes: envInt(env, "GOOGLE_DRIVE_MAX_RESPONSE_BYTES", DRIVE_DEFAULTS.maxResponseBytes, GOOGLE_DRIVE_LIMITS.maxResponseBytes),
    maxResultBytes: envInt(env, "GOOGLE_DRIVE_MAX_RESULT_BYTES", DRIVE_DEFAULTS.maxResultBytes, GOOGLE_DRIVE_LIMITS.maxResultBytes),
    maxContentBytes: envInt(env, "GOOGLE_DRIVE_MAX_CONTENT_BYTES", DRIVE_DEFAULTS.maxContentBytes, GOOGLE_DRIVE_LIMITS.maxContentBytes),
    pageSize,
    maxPageSize,
    readChars: envInt(env, "GOOGLE_DRIVE_READ_CHARS", DRIVE_DEFAULTS.readChars, GOOGLE_DRIVE_LIMITS.readChars),
    maxAncestryNodes: envInt(env, "GOOGLE_DRIVE_MAX_ANCESTRY_NODES", DRIVE_DEFAULTS.maxAncestryNodes, GOOGLE_DRIVE_LIMITS.maxAncestryNodes),
    maxPermissions: envInt(env, "GOOGLE_DRIVE_MAX_PERMISSIONS", DRIVE_DEFAULTS.maxPermissions, GOOGLE_DRIVE_LIMITS.maxPermissions),
    tokenRefreshSkewMs: envInt(env, "GOOGLE_DRIVE_TOKEN_REFRESH_SKEW_SECONDS", DRIVE_DEFAULTS.tokenRefreshSkewSeconds, GOOGLE_DRIVE_LIMITS.tokenRefreshSkewSeconds) * 1000,
    jwtTtlSeconds: envInt(env, "GOOGLE_DRIVE_JWT_TTL_SECONDS", DRIVE_DEFAULTS.jwtTtlSeconds, GOOGLE_DRIVE_LIMITS.jwtTtlSeconds),
    shareRoles: envShareRoles(env),
  };
}
export const EMAIL_RE = /^[^\s@,;:<>"'\\]{1,64}@[^\s@,;:<>"'\\]{1,190}\.[A-Za-z]{2,24}$/;
export interface GoogleDriveDependencies extends HttpEgressDependencies {
  /** Test seam: supply a bearer token instead of minting one from credentials. */
  accessToken?: () => Promise<string>;
}
