import type { ActionResult } from "@/shared/result";
import { chainOfCommand, rankLabel, toHierarchyAgent, type Rank } from "@/shared/rank";
import { fmtDay } from "@/features/projects";
import { formatEnterpriseOrganizationContext, selectContextDocuments, visibleContexts } from "../domain/context";
import type { AgentRosterDTO } from "@/features/agents";
import type { MeetingDTO } from "@/features/meetings";
import type { ProjectDTO } from "@/features/projects";
import type { ContextDocumentDTO, SharedContextDTO } from "../domain/knowledge-dto";

/** The part of the read model this use case needs; the rest of the workspace is irrelevant. */
export interface ContextWorkspace {
  agents: readonly unknown[];
  contexts: readonly { id: number }[];
}

export interface ContextDraft {
  title: string;
  body: string;
  audience: string;
}

export interface ContextSaveInput extends ContextDraft {
  id: number | null;
}

export interface SharedContextInput {
  notes: string;
  includeProjects: unknown;
  includeActivity: unknown;
  includeMeetings: unknown;
}

export interface ContextPorts<W extends ContextWorkspace = ContextWorkspace> {
  workspace(): Promise<W>;
  /** The workspace owner-CEO snapshot that signs the document; never a request field. */
  author(workspace: W): { id: number; name: string } | null;
  validate(input: ContextDraft): Record<string, string>;
  insert(input: ContextDraft & { authorId: number | null; authorName: string; updatedAt: Date }): Promise<number>;
  update(id: number, input: ContextDraft & { updatedAt: Date }): Promise<void>;
  /** Announces a newly published document to the ranks that may read it. */
  notify(workspace: W, event: { contextId: number; title: string; audience: string }): Promise<unknown>;
  remove(id: number): Promise<void>;
  saveShared(value: string): Promise<void>;
}

export const CONTEXT_FIELDS_REFUSAL = "Check the highlighted fields.";
export const CONTEXT_MISSING_REFUSAL = "That context no longer exists.";
export const UNKNOWN_CONTEXT_REFUSAL = "Unknown context.";

/**
 * Creates or updates one Markdown context document, scoped to a minimum rank. A new document is
 * announced once, before the page is invalidated; an update announces nothing.
 */
export async function saveContextDocument<W extends ContextWorkspace>(
  input: ContextSaveInput,
  ports: ContextPorts<W>,
): Promise<ActionResult<{ id: number }>> {
  const fields = ports.validate({ title: input.title, body: input.body, audience: input.audience });
  if (Object.keys(fields).length) return { ok: false, error: CONTEXT_FIELDS_REFUSAL, fields };

  const workspace = await ports.workspace();
  const author = ports.author(workspace);
  const now = new Date();
  if (input.id === null) {
    const id = await ports.insert({
      title: input.title,
      body: input.body,
      audience: input.audience,
      authorId: author?.id ?? null,
      authorName: author?.name ?? "",
      updatedAt: now,
    });
    // Everyone who can read the new document hears about it once, in their own inbox.
    await ports.notify(workspace, { contextId: id, title: input.title, audience: input.audience });
    return { ok: true, data: { id } };
  }

  if (!workspace.contexts.some((context) => context.id === input.id)) {
    return { ok: false, error: CONTEXT_MISSING_REFUSAL };
  }
  await ports.update(input.id, { title: input.title, body: input.body, audience: input.audience, updatedAt: now });
  return { ok: true, data: { id: input.id } };
}

/** Removes one context document. The id check is the caller's; this only writes. */
export async function removeContextDocument<W extends ContextWorkspace>(
  id: number,
  ports: ContextPorts<W>,
): Promise<ActionResult> {
  await ports.remove(id);
  return { ok: true, data: null };
}

/**
 * Saves the one shared context every bot receives: the CEO's Markdown preamble and which live
 * sections to append. Stored as a single `assistant_settings` row; an absent switch means on.
 */
export async function saveSharedContext<W extends ContextWorkspace>(
  input: SharedContextInput,
  ports: ContextPorts<W>,
): Promise<ActionResult> {
  const value = JSON.stringify({
    notes: input.notes,
    includeProjects: input.includeProjects !== false,
    includeActivity: input.includeActivity !== false,
    includeMeetings: input.includeMeetings !== false,
    updatedAt: new Date().toISOString(),
  });
  await ports.saveShared(value);
  return { ok: true, data: null };
}

/**
 * Context composition: rendering the shared workspace document and the rank-scoped
 * prompt block the bots receive. Pure text over DTOs (the rules they read live in
 * `../domain/context`); the persistence ports above own the writes.
 */

/** The department facts context composition reads; the workspace `DepartmentDTO` satisfies it. */
export interface ContextDepartmentInput {
  name: string;
  requiredBots: number;
}

export interface ComposeInput {
  shared: SharedContextDTO;
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  departments?: readonly ContextDepartmentInput[];
  meetings: MeetingDTO[];
  now?: Date;
}

const nameOf = (agents: AgentRosterDTO[], id: number | null) =>
  (id == null ? null : agents.find((agent) => agent.id === id)?.name ?? null) ;

/** Authoritative current leadership, live roster, department units and reporting lines. */
export function enterpriseOrganizationContext(agents: AgentRosterDTO[], departments: readonly ContextDepartmentInput[] = []): string {
  const hierarchy = agents.map(toHierarchyAgent);
  const managers = chainOfCommand(hierarchy);
  const byId = new Map(hierarchy.map((agent) => [agent.id, agent]));
  const managerNames = new Map(agents.map((agent) => {
    const managerId = managers.get(agent.id) ?? null;
    return [agent.id, managerId === null ? null : byId.get(managerId)?.name ?? null] as const;
  }));
  return formatEnterpriseOrganizationContext(agents, departments, managerNames);
}

/**
 * The shared context document, in Markdown: the CEO's standing notes plus whichever live
 * sections are switched on. Deterministic for a given workspace, so it is safe to cache
 * and diff, and it is the exact text the bots receive.
 */
export function composeSharedContext({ shared, projects, agents, departments = [], meetings, now = new Date() }: ComposeInput): string {
  const live = projects.filter((project) => !project.archivedAt);
  const lines: string[] = ["# RIMORA shared context", ""];
  lines.push(
    `_Workspace-wide context for every bot. Composed ${fmtDay(new Date(now).toISOString().slice(0, 10))} from the live records marked below._`,
  );
  lines.push("");
  lines.push(enterpriseOrganizationContext(agents, departments));
  lines.push("");

  lines.push("## Standing notes");
  lines.push("");
  lines.push(shared.notes.trim() || "_No standing notes have been written yet._");
  lines.push("");

  if (shared.includeProjects) {
    lines.push(`## Projects (${live.length} live)`);
    lines.push("");
    if (!live.length) lines.push("_The board is empty._");
    for (const project of live) {
      const openBlockers = project.tasks.filter((task) => task.status === "blocked").length;
      lines.push(`### ${project.code} — ${project.name}`);
      lines.push(
        [
          `${project.summary}`,
          `- Delivery: ${project.managementStyle} · phase ${project.currentPhase ?? "complete"} (${project.phaseProgress}% of phases)`,
          `- Progress: ${project.progress}% of ${project.tasks.reduce((sum, task) => sum + task.points, 0)} points · due ${fmtDay(project.dueDate)}`,
          `- Lead: ${nameOf(agents, project.leadId)} · team ${project.memberIds.length} · open blockers ${openBlockers}`,
        ].join("\n"),
      );
      lines.push("");
    }
  }

  if (shared.includeActivity) {
    const events = live
      .flatMap((project) =>
        project.activity.map((event) => ({
          at: event.createdAt,
          text: `${project.code} · ${event.action.replace(/_/g, " ")} — ${event.detail} (${event.actorName})`,
        })),
      )
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 20);
    lines.push("## Formal activity (latest 20)");
    lines.push("");
    if (!events.length) lines.push("_Nothing has been recorded on the board yet._");
    for (const event of events) lines.push(`- ${fmtDay(event.at.slice(0, 10))} — ${event.text}`);
    lines.push("");
  }

  if (shared.includeMeetings) {
    const recent = [...meetings].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12);
    lines.push("## Meetings (latest 12)");
    lines.push("");
    if (!recent.length) lines.push("_No meetings have been held yet._");
    for (const meeting of recent) {
      lines.push(
        `- ${fmtDay(meeting.createdAt.slice(0, 10))} — ${meeting.kind} “${meeting.topic}”, hosted by ${meeting.callerName} (${rankLabel(meeting.callerRank)}) in ${meeting.placeLabel} · ${meeting.participantIds.length + 1} attendees`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trim()}\n`;
}

/** Title, body, who wrote it and when — one Markdown block per document. */
export function contextMarkdown(documents: ContextDocumentDTO[]): string {
  return documents
    .map((document) => {
      const header = `### ${document.title}`;
      const meta = `_Audience: ${rankLabel(document.audience)} and above · ${document.authorName || "CEO"} · updated ${fmtDay(document.updatedAt.slice(0, 10))}_`;
      return `${header}\n${meta}\n\n${document.body.trim()}`;
    })
    .join("\n\n---\n\n");
}

/**
 * Everything a bot standing on `rank` should know, as one Markdown block.
 * The shared context and the rank-scoped documents are kept separate on purpose: a staff
 * bot gets the shared context but only the documents written for staff.
 */
export function contextPromptBlock({
  shared,
  documents,
  rank,
  question,
  maxChars,
}: {
  shared: string;
  documents: ContextDocumentDTO[];
  rank: Rank;
  /** When given, only the rank-visible documents mentioning it are rendered (chat requests). */
  question?: string;
  /** Absolute cap on the assembled block; the shared layer keeps at most half of it. */
  maxChars?: number;
}): string {
  const readable = visibleContexts(documents, rank);
  const selected = question === undefined ? readable : selectContextDocuments(documents, rank, question);
  const budget = maxChars ?? Number.POSITIVE_INFINITY;
  const parts = [shared.trim().slice(0, Math.floor(budget / 2))];
  parts.push("## Context for your rank");
  if (!readable.length) {
    parts.push(`_No rank-scoped context has been written for ${rankLabel(rank)} or below._`);
  } else if (!selected.length) {
    parts.push(
      `_None of the ${readable.length} context document${readable.length === 1 ? "" : "s"} for this rank matched the question; their titles are listed after this block._`,
    );
  } else {
    const matching = question === undefined ? "" : " matching the question";
    parts.push(
      `${rankLabel(rank)} and above (${selected.length} document${selected.length === 1 ? "" : "s"}${matching}):\n\n${contextMarkdown(selected)}`,
    );
  }
  return parts.join("\n\n").slice(0, budget);
}
