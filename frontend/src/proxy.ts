import { NextResponse, type NextRequest } from "next/server";
import { isAuthDisabled } from "./platform/auth/session-rules";

const STAFF_SESSION_COOKIE = "rimora-session";

/** Delivery mapping only: protected API callers get a JSON 401; page navigation keeps its redirect. */
export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** Public or self-authenticating ingress paths; every other path requires a staff session. */
function isPublicPath(pathname: string): boolean {
  return pathname === "/login" ||
    pathname === "/tour" ||
    pathname === "/tour/gate" ||
    pathname === "/api/health" ||
    pathname === "/api/ready" ||
    pathname === "/api/mcp" ||
    pathname === "/api/mcp/rimora" ||
    pathname === "/api/mcp/github" ||
    pathname === "/api/mcp/jira" ||
    pathname === "/api/mcp/google_drive" ||
    // RFC 9728 protected-resource metadata for the MCP endpoints (self-describing discovery).
    pathname === "/.well-known/oauth-protected-resource" ||
    pathname.startsWith("/.well-known/oauth-protected-resource/") ||
    pathname.startsWith("/api/notify/") ||
    // OTLP ingest is self-authenticating via its bearer token (the route enforces; 503 when unset).
    pathname === "/api/otel/v1/traces" ||
    // Employee view: the pages self-guard with the employee session; the API returns JSON 401s.
    pathname === "/employee" ||
    pathname.startsWith("/employee/") ||
    pathname.startsWith("/api/employee/") ||
    pathname === "/smart-workstation" ||
    pathname.startsWith("/smart-workstation/") ||
    pathname === "/mod-workspace" ||
    pathname === "/mods-workspace" ||
    pathname.startsWith("/api/smart-workstation/");
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (isPublicPath(pathname) || isAuthDisabled()) return NextResponse.next();

  if (!request.cookies.get(STAFF_SESSION_COOKIE)?.value) {
    if (isApiPath(pathname)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    // Path only: the query string may carry an approval bearer, which must never travel in
    // `next`. The console can decide a request without it.
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  // Let the staff layout resume at this path after a sign-in (e.g. a forced password change).
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|.*\\.(?:avif|css|gif|glb|ico|jpg|jpeg|js|map|png|svg|webp|woff|woff2|ttf|otf)$).*)"],
};
