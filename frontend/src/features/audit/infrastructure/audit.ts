/**
 * The read-only audit trail.
 *
 * The app already keeps append-only records; this module normalises them into one
 * chronological list without editing anything:
 *
 *   project_activity · project_status_requests · scrum_notes · meetings ·
 *   context_documents · finance_entries · revenue_entries · verification_evidence ·
 *   enterprise_resets · approval_requests · remote_execution_jobs · ai_calls
 *
 * A dedicated source, `audit`, carries the retention runs themselves, so the log audits its
 * own archiving.
 *
 * `ai_calls` is harness telemetry, not a governance record, so its entry is a compact summary
 * that links to the diagnostic detail on `/ai-calls`. Its archive state is the row's own
 * `archived_at`, not a mark, so a retention run over telemetry needs no extra table — see
 * `ai-calls.ts`. Only the usage the provider reported is stated. Retention never deletes: a run writes `audit_runs` plus one
 * `audit_archive_marks` row per hidden record, and this module simply honours those marks.
 *
 * Actors are keyed, not named. Every trail row now snapshots the actor's name at write time
 * (so a rename or a deletion cannot rewrite history); rows written before that column
 * existed resolve their name from the roster and say so. `id-7` and `name-Juno` are
 * different keys, so two bots that share a name are never merged.
 *
 * Two honest caveats, both surfaced in the UI: a context document is not versioned, so its
 * row reports the last save; and the query is bounded (the newest rows per source), which
 * is plenty for a simulation but would need real pagination in SQL for a large trail.
 */
import { and, inArray, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import type { AuditActorPageDTO, AuditActorOptionDTO, AuditEntryDTO, AuditQuery, AuditPageDTO, AuditSource } from "../domain/audit-dto";
import { AUDIT_SOURCES, AUDIT_SOURCE_LABEL } from "../domain/audit-dto";
import { TOOL_TERMINAL_STATUSES } from "@/ai/tools/contracts";

import { normalise, actorKeyFor, parseActorKey } from "./audit-normalise";
import type { NameSource, RosterAgent } from "./audit-normalise";
import { loadTrail, loadArchiveMarks, AUDIT_PAGE_SIZE } from "./audit-trail-load";
export { actorKeyFor, parseActorKey } from "./audit-normalise";
export { AUDIT_PAGE_SIZE, AUDIT_SOURCE_CAP } from "./audit-trail-load";


function applyFilters(entries: AuditEntryDTO[], query: AuditQuery): AuditEntryDTO[] {
  const from = query.from || "";
  const to = query.to || "";
  return entries.filter((entry) => {
    if (query.projectId !== null && entry.projectId !== query.projectId) return false;
    if (query.source !== "all" && entry.source !== query.source) return false;
    if (query.actor && entry.actorKey !== query.actor) return false;
    if (query.state === "active" && entry.archived) return false;
    if (query.state === "archived" && !entry.archived) return false;
    const day = entry.at.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });
}

async function loadEntries(): Promise<{ all: AuditEntryDTO[]; roster: RosterAgent[] }> {
  const trail = await loadTrail();
  const marks = await loadArchiveMarks(trail);
  return { all: normalise(trail, marks), roster: trail.agents };
}

/** Every actor in the trail, keyed by id where one exists, with how many rows each holds. */
function actorOptions(entries: AuditEntryDTO[]): AuditActorOptionDTO[] {
  const seen = new Map<string, AuditActorOptionDTO>();
  for (const entry of entries) {
    const existing = seen.get(entry.actorKey);
    if (existing) {
      existing.count += 1;
      continue;
    }
    seen.set(entry.actorKey, {
      key: entry.actorKey,
      name: entry.actorName,
      count: 1,
      hasId: entry.actorId !== null,
    });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** The full filtered trail, capped for export. */
export async function getAuditEntries(query: AuditQuery, cap = 5000): Promise<AuditEntryDTO[]> {
  const { all } = await loadEntries();
  return applyFilters(all, query).slice(0, cap);
}

/** One page of the trail, plus the actor list for the filter select. */
export async function getAuditPage(query: AuditQuery): Promise<AuditPageDTO> {
  const { all } = await loadEntries();
  const filtered = applyFilters(all, query);
  const pageSize = AUDIT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(Math.max(1, query.page), pages);
  return {
    entries: filtered.slice((page - 1) * pageSize, page * pageSize),
    total: filtered.length,
    page,
    pageSize,
    pages,
    actors: actorOptions(all),
    archived: filtered.filter((entry) => entry.archived).length,
  };
}

/**
 * The focused view for one actor, built from the same normalised trail and caps as the
 * list — there is no second data path. Returns null for a key that cannot resolve to any
 * record or to a bot on the roster.
 */
export async function getAuditActorPage(rawKey: string, query: AuditQuery): Promise<AuditActorPageDTO | null> {
  const parsed = parseActorKey(rawKey);
  if (!parsed) return null;

  const { all, roster } = await loadEntries();
  const key = parsed.kind === "id" ? `id-${parsed.id}` : actorKeyFor(null, parsed.name);
  const actorEntries = all.filter((entry) => entry.actorKey === key);
  const agent = parsed.kind === "id" ? roster.find((entry) => entry.id === parsed.id) ?? null : null;
  if (!actorEntries.length && !agent) return null;

  const display = actorEntries[0] ?? null;
  const name = display?.actorName ?? agent?.name ?? (parsed.kind === "name" ? parsed.name : "Unknown bot");
  const nameSource: NameSource = actorEntries.some((entry) => entry.actorNameSource === "recorded")
    ? "recorded"
    : parsed.kind === "id"
      ? "resolved"
      : "none";

  const trails = AUDIT_SOURCES.map((source) => ({
    source,
    label: AUDIT_SOURCE_LABEL[source],
    count: actorEntries.filter((entry) => entry.source === source).length,
  })).filter((row) => row.count > 0);

  const projectCounts = new Map<number, { id: number; code: string; count: number }>();
  for (const entry of actorEntries) {
    if (entry.projectId === null) continue;
    const existing = projectCounts.get(entry.projectId);
    if (existing) existing.count += 1;
    else projectCounts.set(entry.projectId, { id: entry.projectId, code: entry.projectCode ?? `#${entry.projectId}`, count: 1 });
  }

  const filtered = applyFilters(actorEntries, { ...query, actor: key });
  const pageSize = AUDIT_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(Math.max(1, query.page), pages);
  const newest = actorEntries[0] ?? null;
  const oldest = actorEntries[actorEntries.length - 1] ?? null;

  return {
    key,
    name,
    nameSource,
    actorId: parsed.kind === "id" ? parsed.id : null,
    current: agent ? { name: agent.name, title: agent.title, rank: agent.rank, department: agent.department } : null,
    total: actorEntries.length,
    archived: actorEntries.filter((entry) => entry.archived).length,
    first: oldest ? { at: oldest.at, action: oldest.action } : null,
    last: newest ? { at: newest.at, action: newest.action } : null,
    trails,
    projects: [...projectCounts.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    sameName:
      parsed.kind === "id"
        ? roster.filter((other) => other.id !== parsed.id && other.name === name).map((other) => ({ id: other.id, name: other.name, title: other.title }))
        : [],
    entries: filtered.slice((page - 1) * pageSize, page * pageSize),
    filteredTotal: filtered.length,
    page,
    pageSize,
    pages,
  };
}

/** How many rows each trail contributes, shown on the page so the caps are visible. */
export async function auditSourceCounts(): Promise<Record<AuditSource, number>> {
  const rows = await Promise.all(
    [
      db.select({ n: sql<number>`count(*)` }).from(s.projectActivity),
      db.select({ n: sql<number>`count(*)` }).from(s.projectStatusRequests),
      db.select({ n: sql<number>`count(*)` }).from(s.scrumNotes),
      db.select({ n: sql<number>`count(*)` }).from(s.meetings),
      db.select({ n: sql<number>`count(*)` }).from(s.contextDocuments),
      db.select({ n: sql<number>`count(*)` }).from(s.financeEntries),
      db.select({ n: sql<number>`count(*)` }).from(s.revenueEntries),
      db.select({ n: sql<number>`count(*)` }).from(s.verificationSnapshots),
      db.select({ n: sql<number>`count(*)` }).from(s.auditRuns),
      db.select({ n: sql<number>`count(*)` }).from(s.approvalRequests),
      db.select({ n: sql<number>`count(*)` }).from(s.remoteExecutionJobs),
      db.select({ n: sql<number>`count(*)` }).from(s.enterpriseResets),
      db.select({ n: sql<number>`count(*)` }).from(s.aiCalls),
      db.select({ n: sql<number>`count(*)` }).from(s.toolExecutionRequests)
        .where(inArray(s.toolExecutionRequests.status, [...TOOL_TERMINAL_STATUSES])),
    ],
  );
  const counts = Object.fromEntries(AUDIT_SOURCES.map((source, index) => [source, Number(rows[index][0]?.n ?? 0)]));
  return counts as Record<AuditSource, number>;
}

/**
 * Make a cell safe for spreadsheet consumers: values whose first non-whitespace character
 * is a formula trigger (=, +, -, @) or that begin with a tab/CR are prefixed with an
 * apostrophe so Excel/LibreOffice render them as text instead of evaluating them.
 * Quoting and embedded-quote doubling still apply afterwards.
 */
function csvSafeCell(value: string): string {
  if (/^\s*[=+\-@]/.test(value) || value.startsWith("\t") || value.startsWith("\r")) {
    return `'${value}`;
  }
  return value;
}

/** CSV of the current filter, generated on the server. */
export function auditCsv(entries: AuditEntryDTO[]): string {
  const header = ["id", "timestamp", "source", "actor", "project", "action", "detail", "link", "archived"];
  const escape = (value: string) => `"${csvSafeCell(value).replace(/"/g, '""')}"`;
  const lines = entries.map((entry) =>
    [
      entry.key,
      entry.at,
      entry.source,
      entry.actorName,
      entry.projectCode ?? "",
      entry.action,
      entry.detail,
      entry.href,
      entry.archived ? "yes" : "no",
    ]
      .map((value) => escape(String(value)))
      .join(","),
  );
  return [header.join(","), ...lines].join("\r\n");
}
