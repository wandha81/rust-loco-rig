import { auditCsv, getAuditEntries } from "@/features/audit/infrastructure/audit";
import { AUDIT_SOURCES, AUDIT_STATES, type AuditQuery, type AuditSource, type AuditState } from "@/features/audit";

import { staffApiAccess } from "@/app/api/helpers/staff-access";
import { createLogger } from "@/platform/logging/logger";

const log = createLogger("app.api.audit.export.route");
export const dynamic = "force-dynamic";

const isSource = (value: string | null): value is AuditSource =>
  typeof value === "string" && (AUDIT_SOURCES as readonly string[]).includes(value);

const isState = (value: string | null): value is AuditState =>
  typeof value === "string" && (AUDIT_STATES as readonly string[]).includes(value);

const dayParam = (value: string | null) => {
  const raw = (value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
};

/**
 * CSV of the current audit filter, generated on the server from the same query builder
 * the page uses. Read-only: the export never writes to a trail.
 */
export async function GET(req: Request) {
  const gate = await staffApiAccess();
  if (!gate.ok) return gate.response;
  const url = new URL(req.url);
  const projectId = Number(url.searchParams.get("project"));
  const query: AuditQuery = {
    projectId: Number.isInteger(projectId) && projectId > 0 ? projectId : null,
    actor: (url.searchParams.get("actor") ?? "").trim().slice(0, 80),
    source: isSource(url.searchParams.get("source")) ? (url.searchParams.get("source") as AuditSource) : "all",
    // The export follows the page's state filter: active by default, archived rows on request.
    state: isState(url.searchParams.get("state")) ? (url.searchParams.get("state") as AuditState) : "active",
    from: dayParam(url.searchParams.get("from")),
    to: dayParam(url.searchParams.get("to")),
    page: 1,
  };

  try {
    const entries = await getAuditEntries(query, 5000);
    const csv = auditCsv(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="rimora-audit-${stamp}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    log.error("audit_export_failed", { error: error });
    return new Response("The audit export could not be generated.", { status: 500 });
  }
}
