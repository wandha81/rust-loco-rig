import "server-only";
import {
  createMcpHandler,
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { getGrantedChatToolNamesForRank } from "@/features/chat/server/tool-gate-actions";
import { activeMcpAgent, authenticateMcpHttpRequest } from "./mcp-auth";
import { createRimoraMcpServer, MCP_SCOPE_CONFIG, newMcpRequestScope, type McpServerScope, type McpToolAccess } from "./mcp-server";
import { envIsLiteral } from "@/platform/config/env";
import { envValue } from "@/platform/config/env";

export const MAX_MCP_REQUEST_BYTES = 150_000;

/**
 * Streamable HTTP ingress posture (ADR-0008 §2). `stateless` (the default) serves both the
 * 2026-07-28 protocol revision and legacy 2025-era traffic per request; `reject` serves
 * modern clients only and answers legacy traffic with `-32022`.
 */
export function mcpLegacyCompat(): "stateless" | "reject" {
  return envIsLiteral("MCP_LEGACY_COMPAT", "reject") ? "reject" : "stateless";
}

/**
 * Fail-closed DNS-rebinding allowlists (2026-07-28 Streamable HTTP §Security). Defaults are
 * localhost-class hostnames plus the APP_URL host/origin when configured; wildcard entries
 * (`*`, `http://*`, `https://*`) are never honoured — websites must be listed by hostname.
 */
export function parseMcpAllowedEntries(raw: string | undefined, fallback: readonly string[]): string[] {
  const allowed = new Set<string>(fallback);
  for (const entry of (raw ?? "").split(",")) {
    const value = entry.trim().toLowerCase();
    if (!value || value === "*" || value === "http://*" || value === "https://*") continue;
    if (/^[a-z][a-z0-9+.-]*:\/\/\*$/.test(value)) {
      allowed.add(value); // scheme wildcard other than http/https (e.g. moz-extension://*)
      continue;
    }
    if (URL.canParse(value)) {
      const parsed = new URL(value);
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.hostname) allowed.add(parsed.hostname);
      continue;
    }
    const hostname = /^\[[0-9a-f:]+\]/.test(value) ? `${value.split("]")[0]}]` : value.split(":")[0];
    if (/^\[[0-9a-f:]+\]$/.test(hostname) || /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/.test(hostname)) allowed.add(hostname);
  }
  return [...allowed];
}

export function mcpAllowedHostnames(): string[] {
  return parseMcpAllowedEntries(envValue("MCP_ALLOWED_HOSTS"), [
    ...localhostAllowedHostnames(),
    ...appUrlHostnames(),
  ]);
}

export function mcpAllowedOrigins(): string[] {
  return parseMcpAllowedEntries(envValue("MCP_ALLOWED_ORIGINS"), [
    ...localhostAllowedOrigins(),
    ...appUrlHostnames(),
  ]);
}

/** The APP_URL hostname joins the default allowlists so a deployment does not 403 itself. */
function appUrlHostnames(): string[] {
  const raw = (envValue("APP_URL") ?? envValue("NEXT_PUBLIC_APP_URL") ?? "").trim();
  if (!raw || !URL.canParse(raw)) return [];
  const parsed = new URL(raw);
  return parsed.protocol === "https:" || parsed.protocol === "http:" ? [parsed.hostname] : [];
}

function methodNotAllowed(): Response {
  // 405 keeps `Allow: POST` and answers with the standard JSON-RPC code -32600; the legacy
  // -32000..-32019 range is never emitted on this endpoint (MCP 2026-07-28 error hygiene).
  return new Response(JSON.stringify({
    jsonrpc: "2.0",
    error: { code: -32600, message: "This stateless MCP endpoint accepts POST requests only." },
    id: null,
  }), {
    status: 405,
    headers: { "Allow": "POST", "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

function payloadTooLarge(): Response {
  return Response.json({ error: "The MCP request body exceeds the configured size limit." }, {
    status: 413,
    headers: { "Cache-Control": "no-store" },
  });
}

/** The MCP endpoint path a request addressed, for RFC 9728 metadata and RFC 8707 binding. */
function mcpEndpointPath(scope: McpServerScope | undefined): string {
  return scope === undefined ? "/api/mcp" : `/api/mcp/${scope}`;
}

/**
 * Authenticated, stateless Streamable HTTP ingress. The signed token—not a caller ID—selects a
 * bot. Defense order: DNS-rebinding Host/Origin guards first, then method/size checks, then
 * bearer authentication, then JSON-RPC dispatch. One fresh SDK server serves every request, so
 * no session, access, or identity state survives between exchanges.
 */
export async function handleMcpHttpRequest(
  request: Request,
  options?: { scope?: McpServerScope },
): Promise<Response> {
  // 2026-07-28 Streamable HTTP §Security: reject disallowed Host or Origin headers before any
  // authentication or dispatch; a request without an Origin header passes (non-browser clients).
  const rebindingRejection =
    hostHeaderValidationResponse(request, mcpAllowedHostnames()) ??
    originValidationResponse(request, mcpAllowedOrigins());
  if (rebindingRejection) return rebindingRejection;

  if (request.method !== "POST") return methodNotAllowed();

  const contentLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > MAX_MCP_REQUEST_BYTES) return payloadTooLarge();

  const scope = options?.scope ?? "all";
  const authentication = await authenticateMcpHttpRequest(request, mcpEndpointPath(options?.scope));
  if (!authentication.ok) return authentication.response;

  const scopeConfig = MCP_SCOPE_CONFIG[scope];
  const allowedCapabilities = scopeConfig.allowedCapabilities ? new Set(scopeConfig.allowedCapabilities) : undefined;

  const agentId = authentication.auth.agent.id;
  const requestScope = newMcpRequestScope(`http:${scope}:${agentId}`);
  // Rank, retirement and the rank-wide chat grant are re-read for each JSON-RPC request.
  const resolveAccess = async (): Promise<McpToolAccess | null> => {
    const agent = await activeMcpAgent(agentId).catch(() => null);
    if (!agent) return null;
    const allowedToolNames = await getGrantedChatToolNamesForRank(agent.rank).catch(() => new Set<string>());
    return {
      principal: { agentId: agent.id, source: "mcp" as const, trustTier: "standard" as const },
      allowedToolNames,
      ...(allowedCapabilities ? { allowedCapabilities } : {}),
      idempotencyScope: requestScope,
      rateLimitAgentId: agent.id,
    };
  };

  const handler = createMcpHandler(() => createRimoraMcpServer(resolveAccess, { scope }), {
    legacy: mcpLegacyCompat(),
    maxRequestBodySize: MAX_MCP_REQUEST_BYTES,
  });
  try {
    const response = await handler.fetch(request, { authInfo: authentication.auth.authInfo });
    // Tear down the per-request instances unless the response is an open SSE stream
    // (subscriptions and streamed results keep serving after fetch resolves).
    if (!(response.headers.get("content-type") ?? "").includes("text/event-stream")) {
      await handler.close().catch(() => undefined);
    }
    return response;
  } catch {
    return Response.json({ error: "The MCP request could not be processed." }, {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
