import "server-only";
import { createPublicKey, verify as cryptoVerify, constants as cryptoConstants } from "node:crypto";
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from "@modelcontextprotocol/server";
import { activeMcpAgent, type McpAgentIdentity } from "./mcp-agent-identity";
import { envIsLiteral } from "@/platform/config/env";
import { envValue } from "@/platform/config/env";

/**
 * Optional, fail-closed OAuth 2.1 resource-server verification for the MCP HTTP endpoints
 * (ADR-0008). RIMORA never issues tokens: it verifies access tokens an external authorization
 * server issued, binds every token to an active, non-retired RIMORA agent principal, and stays
 * inert unless `MCP_OAUTH_ENABLED` is exactly "true" with a full issuer configuration.
 */

const JWKS_CACHE_TTL_MS = 300_000;
const JWKS_FETCH_TIMEOUT_MS = 5_000;
const JWKS_MAX_KEYS = 32;
const MAX_TOKEN_CHARS = 8_192;
/** Acceptable clock skew for `exp`/`nbf` checks; deliberately small (fail closed). */
const CLOCK_LEEWAY_SECONDS = 30;

export const MCP_OAUTH_AGENT_CLAIM_DEFAULT = "sub";

export interface McpOAuthRuntimeConfig {
  issuerUrl: string;
  jwksUri: string;
  agentClaim: string;
}

/** Exact-literal gate: anything but the string "true" keeps OAuth verification off. */
export function mcpOAuthEnabled(): boolean {
  return envIsLiteral("MCP_OAUTH_ENABLED", "true");
}

/** Resolve the runtime config, or null when the operator configuration is incomplete (fail closed). */
export function mcpOAuthConfig(): McpOAuthRuntimeConfig | null {
  if (!mcpOAuthEnabled()) return null;
  const issuerUrl = envValue("MCP_OAUTH_ISSUER_URL")?.trim();
  if (!issuerUrl || !/^https?:\/\//i.test(issuerUrl) || issuerUrl.includes("#") || issuerUrl.includes("?")) return null;
  const configuredJwks = envValue("MCP_OAUTH_JWKS_URI")?.trim();
  const jwksUri = configuredJwks && /^https?:\/\//i.test(configuredJwks) ? configuredJwks : new URL("/.well-known/jwks.json", issuerUrl).href;
  const agentClaim = envValue("MCP_OAUTH_AGENT_CLAIM")?.trim() || MCP_OAUTH_AGENT_CLAIM_DEFAULT;
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(agentClaim)) return null;
  return { issuerUrl, jwksUri, agentClaim };
}

/** Scopes a token must carry; empty means no scope requirement beyond a valid token. */
export function mcpOauthRequiredScopes(): string[] {
  return (envValue("MCP_OAUTH_REQUIRED_SCOPES") ?? "")
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter((scope) => /^[\x21\x23-\x5B\x5D-\x7E]+$/.test(scope))
    .slice(0, 16);
}

type JwkWithMeta = JsonWebKey & { kid?: string; alg?: string; use?: string };
interface JwksEntry { jwk: JwkWithMeta }

const jwksCache = new Map<string, { fetchedAt: number; keys: JwksEntry[] }>();

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
  if (!response.ok) throw new Error(`JWKS fetch failed with status ${response.status}`);
  return response.json();
}

async function jwksKeys(config: McpOAuthRuntimeConfig): Promise<JwksEntry[]> {
  const cached = jwksCache.get(config.jwksUri);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < JWKS_CACHE_TTL_MS) return cached.keys;
  const fetched = await fetchJson(config.jwksUri, JWKS_FETCH_TIMEOUT_MS);
  const keys: JwksEntry[] = (fetched && typeof fetched === "object" && Array.isArray((fetched as { keys?: unknown }).keys) ? (fetched as { keys: unknown[] }).keys : [])
    .filter((entry): entry is JwkWithMeta => !!entry && typeof entry === "object" && !Array.isArray(entry))
    .slice(0, JWKS_MAX_KEYS)
    .map((jwk) => ({ jwk }));
  jwksCache.set(config.jwksUri, { fetchedAt: now, keys });
  if (jwksCache.size > 8) {
    for (const [key, value] of jwksCache) if (now - value.fetchedAt >= JWKS_CACHE_TTL_MS) jwksCache.delete(key);
  }
  return keys;
}

const EC_CURVE_HASH: Record<string, string> = { "P-256": "sha256", "P-384": "sha384", "P-521": "sha512" };
const RSA_HASH: Record<string, string> = { RS256: "sha256", RS384: "sha384", RS512: "sha512", PS256: "sha256", PS384: "sha384", PS512: "sha512" };

/** Convert a JWS raw r||s ECDSA signature into DER for node:crypto verification. */
function ecSignatureToDer(raw: Uint8Array): Buffer {
  if (raw.length % 2 !== 0) throw new Error("Malformed ECDSA signature length.");
  const half = raw.length / 2;
  const trim = (part: Uint8Array): Buffer => {
    let start = 0;
    while (start < part.length - 1 && part[start] === 0) start++;
    return Buffer.from(part.subarray(start));
  };
  const r = trim(raw.subarray(0, half));
  const s = trim(raw.subarray(half));
  const pad = (value: Buffer): Buffer => (value[0] & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
  const rPadded = pad(r);
  const sPadded = pad(s);
  return Buffer.concat([
    Buffer.from([0x30, 2 + rPadded.length + 2 + sPadded.length, 0x02, rPadded.length]),
    rPadded,
    Buffer.from([0x02, sPadded.length]),
    sPadded,
  ]);
}

function verifyJwtSignature(header: { alg?: string; kid?: string }, signingInput: string, signature: Uint8Array, keys: JwksEntry[]): boolean {
  const candidates = keys.filter(({ jwk }) => (!header.kid || jwk.kid === header.kid) && (!jwk.alg || jwk.alg === header.alg));
  for (const { jwk } of candidates.slice(0, JWKS_MAX_KEYS)) {
    try {
      const key = createPublicKey({ key: jwk as unknown as import("node:crypto").JsonWebKey, format: "jwk" });
      const data = Buffer.from(signingInput, "ascii");
      if (header.alg === "none") return false;
      if (header.alg?.startsWith("ES")) {
        const hash = EC_CURVE_HASH[(jwk as { crv?: string }).crv ?? ""];
        if (!hash) continue;
        return cryptoVerify(hash, data, key, ecSignatureToDer(signature));
      }
      const hash = RSA_HASH[header.alg ?? ""];
      if (!hash) continue;
      if (header.alg?.startsWith("PS")) {
        return cryptoVerify(hash, data, {
          key,
          padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
          saltLength: cryptoConstants.RSA_PSS_SALTLEN_DIGEST,
        }, signature);
      }
      return cryptoVerify(hash, data, key, signature);
    } catch {
      // Try the next matching key; a malformed candidate never authenticates the token.
    }
  }
  return false;
}

const decodeSegment = (segment: string): unknown => {
  const decoded = Buffer.from(segment, "base64url");
  if (decoded.length > MAX_TOKEN_CHARS) throw new Error("JWT segment too large.");
  return JSON.parse(decoded.toString("utf8"));
};

const audienceMatchesResource = (audience: unknown, resource: URL | undefined): URL | undefined => {
  const entries = Array.isArray(audience) ? audience : audience === undefined ? [] : [audience];
  for (const entry of entries) {
    if (typeof entry !== "string" || !URL.canParse(entry)) continue;
    const parsed = new URL(entry);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
    if (!resource || parsed.origin === resource.origin) return parsed;
  }
  return undefined;
};

/**
 * The verifier handed to the SDK's `requireBearerAuth` gate (ADR-0008 §3). Verifies the JWT
 * against the authorization server's JWKS, then binds the configured agent claim to an active,
 * non-retired RIMORA agent — the only identity a token can ever obtain.
 */
export function createMcpOAuthVerifier(input: {
  config: McpOAuthRuntimeConfig;
  expectedResource: URL | undefined;
}): OAuthTokenVerifier & { agentFor(authInfo: AuthInfo): McpAgentIdentity | null } {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      if (typeof token !== "string" || !token || token.length > MAX_TOKEN_CHARS || token.split(".").length !== 3) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
      let header: { alg?: string; kid?: string };
      let claims: Record<string, unknown>;
      let signature: Uint8Array;
      try {
        header = decodeSegment(encodedHeader) as { alg?: string; kid?: string };
        claims = decodeSegment(encodedPayload) as Record<string, unknown>;
        signature = new Uint8Array(Buffer.from(encodedSignature, "base64url"));
      } catch {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      const keys = await jwksKeys(input.config).catch(() => {
        throw new OAuthError(OAuthErrorCode.ServerError, "Token verification is temporarily unavailable.");
      });
      if (!verifyJwtSignature(header, `${encodedHeader}.${encodedPayload}`, signature, keys)) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      const now = Math.floor(Date.now() / 1000);
      if (typeof claims.exp !== "number" || claims.exp + CLOCK_LEEWAY_SECONDS < now) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      if (typeof claims.nbf === "number" && claims.nbf - CLOCK_LEEWAY_SECONDS > now) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      if (claims.iss !== input.config.issuerUrl) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      const resource = audienceMatchesResource(claims.aud, input.expectedResource);
      if (input.expectedResource && (!resource || resource.toString().replace(/\/$/, "") !== input.expectedResource.toString().replace(/\/$/, ""))) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      const rawScopes = claims.scope;
      const scopes = (Array.isArray(rawScopes) ? rawScopes : typeof rawScopes === "string" ? rawScopes.split(" ") : [])
        .filter((scope): scope is string => typeof scope === "string" && scope.length > 0)
        .slice(0, 32);
      const agentClaimValue = claims[input.config.agentClaim];
      const agentId = typeof agentClaimValue === "number" ? agentClaimValue : typeof agentClaimValue === "string" && /^\d{1,16}$/.test(agentClaimValue) ? Number(agentClaimValue) : null;
      const agent = agentId === null ? null : await activeMcpAgent(agentId).catch(() => null);
      if (!agent) {
        // The token itself may be valid, but it does not resolve to an active RIMORA bot.
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token.");
      }
      return {
        token,
        clientId: typeof claims.client_id === "string" && claims.client_id.length <= 128 ? claims.client_id : `rimora-agent-${agent.id}`,
        scopes,
        expiresAt: claims.exp,
        ...(resource ? { resource } : {}),
        extra: { agentId: agent.id, agentName: agent.name, agentRank: agent.rank },
      };
    },
    agentFor(authInfo: AuthInfo): McpAgentIdentity | null {
      const agentId = authInfo.extra?.agentId;
      return typeof agentId === "number" ? { id: agentId, name: String(authInfo.extra?.agentName ?? ""), rank: authInfo.extra?.agentRank as McpAgentIdentity["rank"] } : null;
    },
  };
}
