import { envValue } from "@/platform/config/env";
export interface SessionStateForCheck {
  expiresAt: Date | number;
  revokedAt: Date | number | null;
}

/** The demo escape hatch is exact-match, explicit, and impossible in production. */
export function isAuthDisabled(
  authDisabled: string | undefined = envValue("AUTH_DISABLED"),
  nodeEnv: string | undefined = envValue("NODE_ENV"),
): boolean {
  return authDisabled === "1" && nodeEnv !== "production";
}

const MAX_NEXT_PATH_LENGTH = 2_048;

/**
 * Accept only a same-origin relative path as a post-login destination.
 *
 * Rejects absolute URLs, protocol-relative (`//host`) and backslash (`/\host`) forms, control
 * characters and anything that is not rooted at `/`, so a crafted `next` can never send the
 * operator (or their session) to another origin. Returns the path unchanged when it is safe.
 */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_NEXT_PATH_LENGTH) return null;
  if (!candidate.startsWith("/")) return null;
  if (candidate.startsWith("//") || candidate.startsWith("/\\")) return null;
  if (candidate.includes("\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return null;
  return candidate;
}

export const DEMO_MODE_DESTRUCTIVE_REFUSAL =
  "This destructive action is unavailable in demo mode. Disable AUTH_DISABLED and sign in with a valid staff session.";
export const DEMO_MODE_CAPTURE_REFUSAL =
  "Body capture cannot be enabled in unauthenticated demo mode.";
export const DEMO_MODE_RETENTION_REFUSAL =
  "Retention-policy changes are unavailable in unauthenticated demo mode.";

/** Pure session liveness rule, injectable clock for deterministic tests. */
export function isSessionActive(session: SessionStateForCheck, now = Date.now()): boolean {
  const expiresAt = session.expiresAt instanceof Date ? session.expiresAt.getTime() : session.expiresAt;
  const revokedAt = session.revokedAt instanceof Date ? session.revokedAt.getTime() : session.revokedAt;
  return Number.isFinite(expiresAt) && expiresAt > now && revokedAt === null;
}

export function sessionCookieMaxAge(expiresAt: Date, now = Date.now()): number {
  return Math.max(0, Math.floor((expiresAt.getTime() - now) / 1000));
}
