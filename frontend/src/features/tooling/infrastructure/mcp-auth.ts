import "server-only";
import { activeMcpAgent, type McpAgentIdentity } from "./mcp-agent-identity";

export { activeMcpAgent } from "./mcp-agent-identity";
export type { McpAgentIdentity } from "./mcp-agent-identity";
import {
  bearerAuthChallengeResponse,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { mcpAuthSecretConfigured, verifyMcpAgentToken } from "./mcp-token";
import { createMcpOAuthVerifier, mcpOAuthConfig, mcpOauthRequiredScopes } from "./mcp-oauth";
import { envValue } from "@/platform/config/env";


export type McpAuthentication =
  | { ok: true; agent: McpAgentIdentity }
  | { ok: false; reason: "not_configured" | "unauthorized" };


/** HTTP and stdio both resolve bot identity from a signed server-issued credential. */
export async function authenticateMcpAgentToken(token: unknown): Promise<McpAuthentication> {
  const secret = envValue("MCP_AUTH_SECRET");
  if (!mcpAuthSecretConfigured(secret)) return { ok: false, reason: "not_configured" };
  const agentId = verifyMcpAgentToken(token, secret);
  if (agentId === null) return { ok: false, reason: "unauthorized" };
  const agent = await activeMcpAgent(agentId).catch(() => null);
  if (!agent) return { ok: false, reason: "unauthorized" };
  return { ok: true, agent };
}

export async function authenticateMcpAuthorizationHeader(header: string | null): Promise<McpAuthentication> {
  const secret = envValue("MCP_AUTH_SECRET");
  if (!mcpAuthSecretConfigured(secret)) return { ok: false, reason: "not_configured" };
  if (typeof header !== "string" || header.length > 512) return { ok: false, reason: "unauthorized" };
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  if (!match) return { ok: false, reason: "unauthorized" };
  return authenticateMcpAgentToken(match[1]);
}

/**
 * The public origin used for RFC 9728 metadata URLs and RFC 8707 resource identifiers.
 * APP_URL wins when it is a valid absolute http(s) origin; otherwise the request's own origin.
 */
export function mcpPublicOrigin(request: Request): string {
  const configured = envValue("APP_URL")?.trim() || envValue("NEXT_PUBLIC_APP_URL")?.trim();
  if (configured && URL.canParse(configured)) {
    const parsed = new URL(configured);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.search && !parsed.hash) {
      return parsed.origin;
    }
  }
  return new URL(request.url).origin;
}

/** Path-aware RFC 9728 Protected Resource Metadata URL for one MCP endpoint. */
export function mcpResourceMetadataUrl(origin: string, endpointPath: string): string {
  return `${origin}/.well-known/oauth-protected-resource${endpointPath === "/" ? "" : endpointPath}`;
}

export interface McpHttpRequestAuth {
  agent: McpAgentIdentity;
  authInfo: AuthInfo;
}

export type McpHttpRequestAuthentication =
  | { ok: true; auth: McpHttpRequestAuth }
  | { ok: false; response: Response };

function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

function oauthFailure(error: unknown, resourceMetadataUrl: string): Response {
  return noStore(bearerAuthChallengeResponse(error, { resourceMetadataUrl }));
}

/**
 * Authenticate one MCP HTTP request (ADR-0008 §3). When OAuth verification is enabled and
 * fully configured it is the only accepted credential path (OAuth 2.1 bearer + RFC 8707
 * resource binding + scopes); otherwise the HMAC bot bearer (`rdb1.<agentId>.<sig>`) is the
 * only path. Both paths re-read the agent row on every request and refuse retired bots.
 */
export async function authenticateMcpHttpRequest(
  request: Request,
  endpointPath: string,
): Promise<McpHttpRequestAuthentication> {
  const origin = mcpPublicOrigin(request);
  const resourceMetadataUrl = mcpResourceMetadataUrl(origin, endpointPath);
  const oauthConfig = mcpOAuthConfig();

  if (oauthConfig) {
    const expectedResource = new URL(endpointPath, origin);
    const verifier = createMcpOAuthVerifier({ config: oauthConfig, expectedResource });
    const gate = requireBearerAuth({
      verifier,
      requiredScopes: mcpOauthRequiredScopes(),
      resourceMetadataUrl,
      expectedResource,
    });
    const outcome = await gate(request).catch((error) => error);
    if (outcome instanceof Response) return { ok: false, response: noStore(outcome) };
    if (outcome instanceof Error) return { ok: false, response: oauthFailure(outcome, resourceMetadataUrl) };
    const agent = verifier.agentFor(outcome);
    if (!agent) return { ok: false, response: oauthFailure(new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token."), resourceMetadataUrl) };
    return { ok: true, auth: { agent, authInfo: outcome } };
  }

  const authentication = await authenticateMcpAuthorizationHeader(request.headers.get("authorization"));
  if (!authentication.ok) {
    if (authentication.reason === "not_configured") {
      return {
        ok: false,
        response: Response.json({ error: "MCP authentication is not configured." }, { status: 503, headers: { "Cache-Control": "no-store" } }),
      };
    }
    return {
      ok: false,
      response: oauthFailure(new OAuthError(OAuthErrorCode.InvalidToken, "A valid MCP bearer token is required."), resourceMetadataUrl),
    };
  }
  const authInfo: AuthInfo = {
    token: "",
    clientId: `rimora-agent-${authentication.agent.id}`,
    scopes: [],
    extra: { agentId: authentication.agent.id, agentName: authentication.agent.name, agentRank: authentication.agent.rank, tokenType: "rimora-hmac-v1" },
  };
  return { ok: true, auth: { agent: authentication.agent, authInfo } };
}
