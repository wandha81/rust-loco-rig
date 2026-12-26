import {
  buildOAuthProtectedResourceMetadata,
  oauthMetadataResponse,
} from "@modelcontextprotocol/server";
import { mcpOauthRequiredScopes } from "@/features/tooling/infrastructure/mcp-oauth";
import { envValue } from "@/platform/config/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** MCP endpoint paths that have a path-aware RFC 9728 metadata location (ADR-0008 §3). */
const MCP_ENDPOINT_PATHS = ["/api/mcp", "/api/mcp/rimora", "/api/mcp/github", "/api/mcp/jira", "/api/mcp/google_drive"] as const;

const ALLOWED_METHODS = "GET, HEAD, OPTIONS";

function methodNotAllowed(): Response {
  return Response.json({ error: "Method not allowed." }, {
    status: 405,
    headers: { Allow: ALLOWED_METHODS, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}

function metadataResponse(request: Request, metadata: Record<string, unknown>): Response {
  if (request.method === "HEAD") {
    const full = Response.json(metadata, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
    return new Response(null, { status: full.status, headers: full.headers });
  }
  return Response.json(metadata, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
}

/**
 * RFC 9728 Protected Resource Metadata for the MCP endpoints (MCP 2026-07-28 §Authorization;
 * ADR-0008 §3). Serves the bare location for the primary `/api/mcp` resource and the path-aware
 * location for each scoped endpoint. When an OAuth authorization server is configured
 * (`MCP_OAUTH_ISSUER_URL`), the document is built through the SDK helper and advertises the
 * authorization server; without one the document describes the bearer resource itself — the
 * internal HMAC deployment documented in the ADR.
 */
export async function GET(request: Request): Promise<Response> {
  const requestPath = new URL(request.url).pathname.replace(/\/+$/, "") || "/";
  const origin = new URL(request.url).origin;

  let resourcePath: string;
  if (requestPath === "/.well-known/oauth-protected-resource") {
    resourcePath = "/api/mcp";
  } else if (requestPath.startsWith("/.well-known/oauth-protected-resource/")) {
    const suffix = requestPath.slice("/.well-known/oauth-protected-resource".length);
    resourcePath = (MCP_ENDPOINT_PATHS as readonly string[]).find((path) => path === suffix) ?? "";
    if (!resourcePath) return Response.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  } else {
    return Response.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const resourceServerUrl = new URL(resourcePath, origin);
  const scopes = mcpOauthRequiredScopes();
  const issuerUrl = envValue("MCP_OAUTH_ISSUER_URL")?.trim();

  if (issuerUrl && URL.canParse(issuerUrl)) {
    const oauthMetadata = { issuer: issuerUrl } as Parameters<typeof buildOAuthProtectedResourceMetadata>[0]["oauthMetadata"];
    // The SDK serving helper answers the path-aware location (with permissive CORS, 405 and
    // preflight handling); fall through to the direct document for the bare location.
    const served = oauthMetadataResponse(request, {
      oauthMetadata,
      resourceServerUrl,
      scopesSupported: scopes.length ? scopes : undefined,
    });
    if (served) return served;
    return metadataResponse(request, buildOAuthProtectedResourceMetadata({ oauthMetadata, resourceServerUrl, scopesSupported: scopes.length ? scopes : undefined }));
  }

  // Internal HMAC deployment (ADR-0008 §3 exception): describe the bearer resource without an
  // authorization server. RFC 9728 fields beyond `resource` are optional and omitted honestly.
  return metadataResponse(request, {
    resource: resourceServerUrl.href,
    ...(scopes.length ? { scopes_supported: scopes } : {}),
  });
}

export async function HEAD(request: Request): Promise<Response> {
  return GET(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": ALLOWED_METHODS,
      ...(request.headers.get("access-control-request-headers") ? { "Access-Control-Allow-Headers": request.headers.get("access-control-request-headers") as string, Vary: "Access-Control-Request-Headers" } : {}),
    },
  });
}
