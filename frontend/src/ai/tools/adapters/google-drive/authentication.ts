import "server-only";
import { createHash, createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { ToolExecutionError } from "@/features/tooling";
import { withEgressGuard } from "@/features/tooling";
import { readBoundedResponse } from "@/shared/bounded-response";
import { DRIVE_DEFAULTS, googleDriveSettings, EMAIL_RE, type GoogleDriveDependencies } from "./settings";
import { envTrimmed } from "@/platform/config/env";

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

// ---------------------------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------------------------

interface TokenCache {
  key: string;
  token: string;
  expiresAt: number;
}

/**
 * One process-wide cache. Google tokens live for an hour; the key includes the credential
 * identity so rotating the env var cannot serve a stale token to the new account.
 */
let tokenCache: TokenCache | null = null;

function base64url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function authMode(): "service_account" | "refresh_token" {
  const explicit = envTrimmed("GOOGLE_DRIVE_AUTH_MODE").toLowerCase();
  if (explicit === "service_account" || explicit === "refresh_token") return explicit;
  const hasServiceAccount = Boolean(
    envTrimmed("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON") ||
    envTrimmed("GOOGLE_APPLICATION_CREDENTIALS"),
  );
  return hasServiceAccount ? "service_account" : "refresh_token";
}

async function serviceAccountCredentials(): Promise<ServiceAccountCredentials> {
  const inline = envTrimmed("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON");
  const path = envTrimmed("GOOGLE_APPLICATION_CREDENTIALS");
  let text: string;
  if (inline.startsWith("{")) {
    text = inline;
  } else if (inline || path) {
    const file = inline || path;
    try {
      text = await readFile(file, "utf8");
    } catch {
      throw new ToolExecutionError("denied", "The Google service account key file could not be read.");
    }
  } else {
    throw new ToolExecutionError(
      "denied",
      "Google service account credentials are not configured (GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS).",
    );
  }
  let parsed: { client_email?: unknown; private_key?: unknown };
  try {
    parsed = JSON.parse(text) as { client_email?: unknown; private_key?: unknown };
  } catch {
    throw new ToolExecutionError("validation", "The Google service account JSON is not valid JSON.");
  }
  if (typeof parsed.client_email !== "string" || !EMAIL_RE.test(parsed.client_email)) {
    throw new ToolExecutionError("validation", "The Google service account JSON has no usable client_email.");
  }
  if (typeof parsed.private_key !== "string" || !parsed.private_key.includes("PRIVATE KEY")) {
    throw new ToolExecutionError("validation", "The Google service account JSON has no usable private_key.");
  }
  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

function cacheKeyFor(mode: string): string {
  const subject = envTrimmed("GOOGLE_DRIVE_SUBJECT");
  const material = mode === "service_account"
    ? [subject, envTrimmed("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON"), envTrimmed("GOOGLE_APPLICATION_CREDENTIALS")]
    : [
      subject,
      envTrimmed("GOOGLE_OAUTH_CLIENT_ID"),
      envTrimmed("GOOGLE_OAUTH_CLIENT_SECRET"),
      envTrimmed("GOOGLE_OAUTH_REFRESH_TOKEN"),
    ];
  // Only a digest is retained: rotating any credential value yields a new cache key, and no
  // secret ever sits in a second in-process structure.
  return `${mode}:${createHash("sha256").update(material.join("\u0000"), "utf8").digest("hex")}`;
}

function formBody(fields: Record<string, string>): string {
  return new URLSearchParams(fields).toString();
}

async function requestToken(body: string, dependencies?: GoogleDriveDependencies): Promise<{ token: string; expiresIn: number }> {
  const settings = googleDriveSettings();
  const response = await withEgressGuard(settings.tokenUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": "rimora-google-drive-mcp/1.0",
    },
    body,
    timeoutMs: settings.tokenTimeoutMs,
  }, async (res) => {
    const text = (await readBoundedResponse(res, { maxBytes: settings.maxResponseBytes, mode: "truncate" })).text;
    return { status: res.status, text };
  }, dependencies);

  let parsed: { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown } = {};
  if (response.text.trim()) {
    try {
      parsed = JSON.parse(response.text) as typeof parsed;
    } catch {
      parsed = {};
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const detail = typeof parsed.error_description === "string"
      ? parsed.error_description.slice(0, 160)
      : typeof parsed.error === "string"
        ? parsed.error.slice(0, 160)
        : `HTTP ${response.status}`;
    throw new ToolExecutionError("denied", `Google rejected the credential exchange: ${detail}`);
  }
  if (typeof parsed.access_token !== "string" || !parsed.access_token) {
    throw new ToolExecutionError("internal", "Google returned no access token.");
  }
  const expiresIn = typeof parsed.expires_in === "number" && parsed.expires_in > 0 ? parsed.expires_in : DRIVE_DEFAULTS.jwtTtlSeconds;
  return { token: parsed.access_token, expiresIn };
}

async function mintServiceAccountToken(dependencies?: GoogleDriveDependencies): Promise<{ token: string; expiresIn: number }> {
  const settings = googleDriveSettings();
  const credentials = await serviceAccountCredentials();
  const subject = envTrimmed("GOOGLE_DRIVE_SUBJECT");
  if (subject && !EMAIL_RE.test(subject)) {
    throw new ToolExecutionError("validation", "GOOGLE_DRIVE_SUBJECT must be a valid user email.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: credentials.client_email,
    scope: settings.scope,
    aud: settings.tokenUrl,
    iat: now,
    exp: now + settings.jwtTtlSeconds,
    ...(subject ? { sub: subject } : {}),
  }));
  const signingInput = `${header}.${claims}`;
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(signingInput).sign(credentials.private_key).toString("base64")
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    throw new ToolExecutionError("validation", "The Google service account private key could not sign the token request.");
  }
  return requestToken(formBody({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: `${signingInput}.${signature}`,
  }), dependencies);
}

async function mintRefreshToken(dependencies?: GoogleDriveDependencies): Promise<{ token: string; expiresIn: number }> {
  const clientId = envTrimmed("GOOGLE_OAUTH_CLIENT_ID");
  const clientSecret = envTrimmed("GOOGLE_OAUTH_CLIENT_SECRET");
  const refreshToken = envTrimmed("GOOGLE_OAUTH_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new ToolExecutionError(
      "denied",
      "Google OAuth refresh-token credentials are not configured (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REFRESH_TOKEN).",
    );
  }
  return requestToken(formBody({
    grant_type: "refresh_token",
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  }), dependencies);
}

export async function driveAccessToken(dependencies?: GoogleDriveDependencies): Promise<string> {
  if (dependencies?.accessToken) return dependencies.accessToken();
  const mode = authMode();
  const settings = googleDriveSettings();
  const key = cacheKeyFor(mode);
  const now = Date.now();
  if (tokenCache && tokenCache.key === key && tokenCache.expiresAt - settings.tokenRefreshSkewMs > now) return tokenCache.token;
  const minted = mode === "service_account"
    ? await mintServiceAccountToken(dependencies)
    : await mintRefreshToken(dependencies);
  tokenCache = { key, token: minted.token, expiresAt: now + minted.expiresIn * 1000 };
  return minted.token;
}
