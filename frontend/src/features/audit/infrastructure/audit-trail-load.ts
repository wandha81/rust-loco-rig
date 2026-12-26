/**
 * Audit trail loading (extracted from `audit.ts`): bounded per-source
 * reads plus archive-mark resolution. Read-only.
 */
import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { TOOL_TERMINAL_STATUSES } from "@/ai/tools/contracts";
import type { RawTrail } from "./audit-normalise";

/** Newest rows read per source before filtering. Documented in the page footer. */
export const AUDIT_SOURCE_CAP = 1000;
export const AUDIT_PAGE_SIZE = 25;

export async function loadTrail(): Promise<RawTrail> {
  const [
    activity,
    requests,
    standups,
    meetings,
    contexts,
    finance,
    revenue,
    enterpriseResets,
    runs,
    links,
    verification,
    aiCalls,
    toolRequests,
    agents,
    projects,
  ] = await Promise.all([
    db.select().from(s.projectActivity).orderBy(desc(s.projectActivity.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.projectStatusRequests).orderBy(desc(s.projectStatusRequests.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.scrumNotes).orderBy(desc(s.scrumNotes.heldAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.meetings).orderBy(desc(s.meetings.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.contextDocuments).orderBy(desc(s.contextDocuments.updatedAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.financeEntries).orderBy(desc(s.financeEntries.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.revenueEntries).orderBy(desc(s.revenueEntries.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.enterpriseResets).orderBy(desc(s.enterpriseResets.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.auditRuns).orderBy(desc(s.auditRuns.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.verificationLinks).orderBy(desc(s.verificationLinks.createdAt)),
    db.select().from(s.verificationSnapshots).orderBy(desc(s.verificationSnapshots.fetchedAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.aiCalls).orderBy(desc(s.aiCalls.createdAt)).limit(AUDIT_SOURCE_CAP),
    db.select().from(s.toolExecutionRequests)
      .where(inArray(s.toolExecutionRequests.status, [...TOOL_TERMINAL_STATUSES]))
      .orderBy(desc(s.toolExecutionRequests.updatedAt))
      .limit(AUDIT_SOURCE_CAP),
    db
      .select({ id: s.agents.id, name: s.agents.name, title: s.agents.title, rank: s.agents.rank, department: s.agents.department })
      .from(s.agents),
    db.select({ id: s.projects.id, code: s.projects.code, name: s.projects.name, leadId: s.projects.leadId }).from(s.projects),
  ]);
  return { activity, requests, standups, meetings, contexts, finance, revenue, enterpriseResets, runs, links, verification, aiCalls, toolRequests, agents, projects };
}

/**
 * Fetch marks only for the bounded source rows being normalised. This keeps the work capped
 * at AUDIT_SOURCE_CAP per trail without silently dropping recent clean-start marks behind an
 * arbitrary global mark limit.
 */

export async function loadArchiveMarks(trail: RawTrail): Promise<Set<string>> {
  const sources: [string, number[]][] = [
    ["project_activity", trail.activity.map((row) => row.id)],
    ["status_request", trail.requests.map((row) => row.id)],
    ["standup", trail.standups.map((row) => row.id)],
    ["meeting", trail.meetings.map((row) => row.id)],
    ["context", trail.contexts.map((row) => row.id)],
    ["finance", trail.finance.map((row) => row.id)],
    ["revenue", trail.revenue.map((row) => row.id)],
  ];
  const rows = await Promise.all(sources.map(async ([source, ids]) => {
    if (!ids.length) return [];
    return db.select({ source: s.auditArchiveMarks.source, sourceId: s.auditArchiveMarks.sourceId })
      .from(s.auditArchiveMarks)
      .where(and(eq(s.auditArchiveMarks.source, source), inArray(s.auditArchiveMarks.sourceId, ids)))
      .limit(ids.length);
  }));
  return new Set(rows.flat().map((row) => `${row.source}:${row.sourceId}`));
}

/** The identity key for a trail row: the id when recorded, otherwise the recorded name. */
