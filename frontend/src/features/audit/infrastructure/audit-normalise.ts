/**
 * Audit trail normalisation (extracted from `audit.ts`): raw per-source
 * rows -> chronological AuditEntryDTOs, plus actor keying. Pure
 * transformation over the loaded trail; no database access here.
 */
import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import * as s from "@/platform/db/schema/index";
import type { AuditActorPageDTO, AuditActorOptionDTO, AuditEntryDTO, AuditQuery, AuditPageDTO, AuditSource } from "../domain/audit-dto";
import { TOOL_REQUEST_STATUS_LABEL } from "@/shared/tooling";
import { AUDIT_SOURCES, AUDIT_SOURCE_LABEL, retentionLabel } from "../domain/audit-dto";
import { AI_CALL_STATUS_LABEL, AI_CALL_WORKFLOW_LABEL, isAiCallStatus, isAiCallWorkflow } from "@/features/telemetry";

const actionText = (action: string) => action.replace(/_/g, " ");

export type NameSource = AuditEntryDTO["actorNameSource"];

export type RosterAgent = { id: number; name: string; title: string; rank: string; department: string };

export interface RawTrail {
  activity: (typeof s.projectActivity.$inferSelect)[];
  requests: (typeof s.projectStatusRequests.$inferSelect)[];
  standups: (typeof s.scrumNotes.$inferSelect)[];
  meetings: (typeof s.meetings.$inferSelect)[];
  contexts: (typeof s.contextDocuments.$inferSelect)[];
  finance: (typeof s.financeEntries.$inferSelect)[];
  revenue: (typeof s.revenueEntries.$inferSelect)[];
  enterpriseResets: (typeof s.enterpriseResets.$inferSelect)[];
  runs: (typeof s.auditRuns.$inferSelect)[];
  links: (typeof s.verificationLinks.$inferSelect)[];
  verification: (typeof s.verificationSnapshots.$inferSelect)[];
  aiCalls: (typeof s.aiCalls.$inferSelect)[];
  toolRequests: (typeof s.toolExecutionRequests.$inferSelect)[];
  agents: RosterAgent[];
  projects: { id: number; code: string; name: string; leadId: number | null }[];
}

export function actorKeyFor(actorId: number | null, actorName: string): string {
  return actorId !== null ? `id-${actorId}` : `name-${encodeURIComponent(actorName)}`;
}

/** Parses an actor key from a URL. Returns null for anything that is not a key. */

export function parseActorKey(raw: string): { kind: "id"; id: number } | { kind: "name"; name: string } | null {
  const value = (raw ?? "").trim();
  if (value.startsWith("id-")) {
    const id = Number(value.slice(3));
    return Number.isInteger(id) && id > 0 ? { kind: "id", id } : null;
  }
  if (value.startsWith("name-")) {
    const encoded = value.slice(5);
    let name = encoded;
    try {
      name = decodeURIComponent(encoded);
    } catch {
      name = encoded;
    }
    return name ? { kind: "name", name } : null;
  }
  return null;
}

export function normalise(trail: RawTrail, marks: Set<string>): AuditEntryDTO[] {
  const roster = new Map(trail.agents.map((agent) => [agent.id, agent.name]));
  const projectCode = new Map(trail.projects.map((project) => [project.id, project.code]));
  const projectName = new Map(trail.projects.map((project) => [project.id, project.name]));
  const projectLead = new Map(trail.projects.map((project) => [project.id, project.leadId]));
  const linkFor = new Map(trail.links.map((link) => [link.id, link]));
  const hrefFor = (projectId: number | null, fallback: string) =>
    projectId === null ? fallback : `/dashboard?project=${projectId}`;
  const codeFor = (projectId: number | null) => (projectId === null ? null : projectCode.get(projectId) ?? null);

  /** The name as recorded, else resolved from the roster now; the source travels with it. */
  const who = (actorId: number | null, recorded: string, fallback = "System"): { name: string; source: NameSource } => {
    const snapshot = (recorded ?? "").trim();
    if (snapshot) return { name: snapshot, source: "recorded" };
    if (actorId === null) return { name: fallback, source: "none" };
    const live = roster.get(actorId);
    return live ? { name: live, source: "resolved" } : { name: "Removed bot", source: "none" };
  };

  const entries: AuditEntryDTO[] = [];
  /** Every entry carries its trail row id, so a mark can hide the whole record. */
  const push = (entry: Omit<AuditEntryDTO, "archived" | "actorKey"> & { archivedOverride?: boolean }) => {
    const { archivedOverride, ...rest } = entry;
    entries.push({
      ...rest,
      actorKey: actorKeyFor(rest.actorId, rest.actorName),
      // A trail that archives itself (telemetry) states its own flag; everything else uses a mark.
      archived: archivedOverride ?? marks.has(`${rest.source}:${rest.sourceId}`),
    });
  };

  for (const row of trail.activity) {
    const actor = who(row.actorId, row.actorName);
    push({
      key: `activity-${row.id}`,
      source: "project_activity",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.actorId,
      actorName: actor.name,
      actorNameSource: actor.source,
      projectId: row.projectId,
      projectCode: codeFor(row.projectId),
      action: actionText(row.action),
      detail: row.detail || `${actionText(row.action)} on ${projectName.get(row.projectId) ?? "a project"}.`,
      href: hrefFor(row.projectId, "/dashboard"),
    });
  }

  for (const row of trail.requests) {
    const requester = who(row.requestedById, row.requestedByName);
    push({
      key: `request-${row.id}-open`,
      source: "status_request",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.requestedById,
      actorName: requester.name,
      actorNameSource: requester.source,
      projectId: row.projectId,
      projectCode: codeFor(row.projectId),
      action: "status request opened",
      detail: `${row.note || "Refresh the project status."} Addressed to ${who(row.targetId, row.targetName, "a manager").name}.`,
      href: hrefFor(row.projectId, "/dashboard"),
    });
    if (row.resolvedAt) {
      const resolver = who(row.resolvedById, row.resolvedByName);
      push({
        key: `request-${row.id}-${row.status}`,
        source: "status_request",
        sourceId: row.id,
        at: row.resolvedAt.toISOString(),
        actorId: row.resolvedById,
        actorName: resolver.name,
        actorNameSource: resolver.source,
        projectId: row.projectId,
        projectCode: codeFor(row.projectId),
        action: `status request ${row.status === "cancelled" ? "cancelled" : "answered"}`,
        detail: `Request from ${requester.name} closed.`,
        href: hrefFor(row.projectId, "/dashboard"),
      });
    }
  }

  for (const row of trail.standups) {
    const leadId = projectLead.get(row.projectId) ?? null;
    const lead = who(leadId, row.leadName, "Project lead");
    push({
      key: `standup-${row.id}`,
      source: "standup",
      sourceId: row.id,
      at: row.heldAt.toISOString(),
      actorId: leadId,
      actorName: lead.name,
      actorNameSource: lead.source,
      projectId: row.projectId,
      projectCode: codeFor(row.projectId),
      action: "stand-up held",
      detail: `${row.entries.length} updates · ${row.summary.slice(0, 160)}${row.summary.length > 160 ? "…" : ""}`,
      href: hrefFor(row.projectId, "/dashboard"),
    });
  }

  for (const row of trail.meetings) {
    const participants = Array.isArray(row.participantIds) ? row.participantIds.length : 0;
    const caller = who(row.callerId, row.callerName);
    push({
      key: `meeting-${row.id}`,
      source: "meeting",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.callerId,
      actorName: caller.name,
      actorNameSource: caller.source,
      projectId: null,
      projectCode: null,
      action: row.kind === "summon" ? "urgent meeting summoned" : row.kind === "smallTalk" ? "small talk held" : "meeting held",
      detail: `“${row.topic}” with ${participants} ${participants === 1 ? "participant" : "participants"} · written by ${row.sourceLabel || row.source}.`,
      href: "/organization",
    });
  }

  for (const row of trail.contexts) {
    const author = who(row.authorId, row.authorName);
    push({
      key: `context-${row.id}`,
      source: "context",
      sourceId: row.id,
      at: row.updatedAt.toISOString(),
      actorId: row.authorId,
      actorName: author.name,
      actorNameSource: author.source,
      projectId: null,
      projectCode: null,
      action: "context document saved",
      detail: `“${row.title}” for ${row.audience} and above · last save (documents are not versioned).`,
      href: "/contexts",
    });
  }

  for (const row of trail.finance) {
    const creator = who(row.createdById, row.createdByName);
    push({
      key: `finance-${row.id}`,
      source: "finance",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.createdById,
      actorName: creator.name,
      actorNameSource: creator.source,
      projectId: row.projectId,
      projectCode: codeFor(row.projectId),
      action: `cost recorded (${row.category})`,
      detail: `${row.description} · ${(row.amountMinor / 1).toLocaleString("id-ID")} IDR incurred ${row.incurredOn}.`,
      href: "/finance",
    });
  }

  for (const row of trail.revenue) {
    const creator = who(row.createdById, row.createdByName);
    push({
      key: `revenue-${row.id}`,
      source: "revenue",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.createdById,
      actorName: creator.name,
      actorNameSource: creator.source,
      projectId: row.projectId,
      projectCode: codeFor(row.projectId),
      action: `revenue recognised (${row.stream})`,
      detail: `${row.description} · ${(row.amountMinor / 1).toLocaleString("id-ID")} IDR recognised ${row.recognisedOn}.`,
      href: "/finance",
    });
  }

  for (const row of trail.verification) {
    const link = linkFor.get(row.linkId);
    const actorName = (row.actorName ?? "").trim() || "System";
    const truncatedJson = row.truncatedJson as { runs?: boolean; workflows?: boolean } | null;
    const truncated = Boolean(truncatedJson?.runs || truncatedJson?.workflows);
    push({
      key: `verification-${row.id}`,
      source: "verification",
      sourceId: row.id,
      at: row.fetchedAt.toISOString(),
      actorId: row.actorId,
      actorName,
      actorNameSource: "recorded",
      projectId: link?.projectId ?? null,
      projectCode: codeFor(link?.projectId ?? null),
      action: "verification evidence pulled",
      detail: `${row.verdict} under ${row.verdictMethod} for “${link?.targetName ?? row.targetName}”${truncated ? " · partial pull" : ""}`,
      href: hrefFor(link?.projectId ?? null, "/dashboard"),
    });
  }

  for (const row of trail.enterpriseResets) {
    push({
      key: `enterprise-reset-${row.id}`,
      source: "enterprise_reset",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.actorId,
      actorName: row.actorName,
      actorNameSource: row.actorName ? "recorded" : "none",
      projectId: null,
      projectCode: null,
      action: `clean start (${row.scope.replaceAll("_", " ")})`,
      detail: row.note,
      href: "/agents",
    });
  }

  /**
   * Harness telemetry. One line per provider attempt: what ran, whether it worked, and the
   * usage the provider reported. The row's own `archived_at` is its archive state, so no mark
   * lookup is involved. Token figures are stated only when the provider reported them.
   */
  for (const row of trail.aiCalls) {
    const usage =
      row.usageSource === "provider" && (row.inputTokens !== null || row.outputTokens !== null)
        ? ` · ${row.inputTokens ?? "?"}+${row.outputTokens ?? "?"} tokens`
        : " · no usage reported";
    push({
      key: `ai-call-${row.id}`,
      source: "ai_call",
      sourceId: row.id,
      at: row.createdAt.toISOString(),
      actorId: row.actorId,
      actorName: who(row.actorId, row.actorName).name,
      actorNameSource: (row.actorName ?? "").trim() ? "recorded" : row.actorId === null ? "none" : "resolved",
      projectId: null,
      projectCode: null,
      action: `AI call (${AI_CALL_WORKFLOW_LABEL[isAiCallWorkflow(row.workflow) ? row.workflow : "chat"]})`,
      detail: `${row.provider}/${row.modelId} · ${AI_CALL_STATUS_LABEL[isAiCallStatus(row.status) ? row.status : "error"]}${usage} · ${row.latencyMs} ms`,
      href: `/ai-calls?call=${encodeURIComponent(row.callId)}`,
      // Telemetry is archived by its own column; the mark set never carries an `ai_call` key.
      archivedOverride: row.archivedAt !== null,
    });
  }

  /** Terminal harness outcomes only. The projection intentionally excludes arguments, results and token hashes. */
  for (const row of trail.toolRequests) {
    const actorName = row.principalNameSnapshot.trim() || "System";
    const reason = row.errorCategory ? ` · ${row.errorCategory}` : "";
    push({
      key: `tool-execution-${row.id}`,
      source: "tool_execution",
      sourceId: row.id,
      at: row.updatedAt.toISOString(),
      actorId: row.principalAgentId,
      actorName,
      actorNameSource: row.principalNameSnapshot.trim() ? "recorded" : "none",
      projectId: null,
      projectCode: null,
      action: `${row.toolName} ${row.status}`,
      detail: `${row.toolName} v${row.toolVersion} · ${TOOL_REQUEST_STATUS_LABEL[row.status]} · ${actorName}${reason}`,
      // Every execution has a read-only detail page with its stored arguments and result.
      href: `/audit/tool/${encodeURIComponent(row.requestId)}`,
    });
  }

  // Retention runs are part of the trail, never hidden by it.
  for (const run of trail.runs) {
    const cutoff = run.cutoffAt.toISOString().slice(0, 10);
    const actor = who(run.actorId, run.actorName);
    push({
      key: `audit-${run.id}`,
      source: "audit",
      sourceId: run.id,
      at: run.createdAt.toISOString(),
      actorId: run.actorId,
      actorName: actor.name,
      actorNameSource: actor.source,
      projectId: null,
      projectCode: null,
      action: run.kind === "window" ? "retention window changed" : "retention run",
      detail:
        run.kind === "window"
          ? `Window set to ${retentionLabel(run.windowDays)}${run.windowDays > 0 ? ` · cutoff ${cutoff}` : ""}. No row was deleted.`
          : `${run.rowCount} ${run.rowCount === 1 ? "record" : "records"} older than ${cutoff} hidden from the default list (${retentionLabel(run.windowDays)} window). Nothing was deleted.`,
      href: run.kind === "window" ? "/audit#retention" : "/audit?state=archived",
    });
  }

  return entries.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}
