import "server-only";
import { requireStaffAccess, type StaffAccess } from "../infrastructure/session";
import { NextResponse } from "next/server";
import { staffGuards } from "@/platform/actions/access";

// Bind the reader, never its result. Every invocation re-runs the existing server guard.
export const { staff: staffAccess, sessionOnly } = staffGuards(requireStaffAccess);

/** Next.js implements redirect()/notFound() by throwing errors tagged with a digest. */
function isNextRedirect(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

/**
 * Staff/demo access guard for API routes. Unlike page guards, unauthenticated API callers get a
 * JSON 401 — never an HTML redirect to /login — so MCP tools, workers and curl can handle the
 * response. Any other failure (e.g. the database is unreachable) is rethrown for the route's own
 * error handling instead of being misreported as 401.
 */
export async function staffApiAccess(): Promise<
  | { ok: true; access: StaffAccess }
  | { ok: false; response: NextResponse }
> {
  try {
    return { ok: true, access: await requireStaffAccess() };
  } catch (error) {
    if (isNextRedirect(error)) {
      return { ok: false, response: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
    }
    throw error;
  }
}
