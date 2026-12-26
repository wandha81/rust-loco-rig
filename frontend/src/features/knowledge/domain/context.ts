/**
 * Knowledge context rules: who may read which rank-scoped document, how the shared
 * context setting is parsed and validated, and the enterprise-organization projection
 * rendered into it. Pure functions over roster/document DTOs — client-safe.
 *
 * The document composition that consumes these rules (`composeSharedContext`,
 * `contextPromptBlock`) lives in `../application/contexts`.
 */
import { RANK_META, RANKS, rankLabel, type Rank } from "@/shared/rank";
import type { ContextDocumentDTO, SharedContextDTO } from "./knowledge-dto";

export const SHARED_CONTEXT_KEY = "shared_context";

/** 600 × 40 = 24 000 characters of CEO preamble, more than any model needs. */
export const NOTES_MAX = 20_000;
export const CONTEXT_TITLE_MAX = 120;
export const CONTEXT_BODY_MAX = 20_000;

export const DEFAULT_SHARED_CONTEXT: SharedContextDTO = {
  notes: "",
  includeProjects: true,
  includeActivity: true,
  includeMeetings: true,
  updatedAt: null,
};

/** The audience choices, most senior first — the order the CEO console lists them. */
export const AUDIENCE_RANKS: Rank[] = [...RANKS];

/** Documents a bot of `rank` may read: its own rung and every rung above it. */
export function visibleContexts(documents: ContextDocumentDTO[], rank: Rank): ContextDocumentDTO[] {
  const viewer = RANK_META[rank].level;
  return documents.filter((document) => RANK_META[document.audience].level >= viewer);
}

/** Context docs grouped by audience, senior rungs first, for display. */
export function groupContexts(documents: ContextDocumentDTO[]): { rank: Rank; label: string; documents: ContextDocumentDTO[] }[] {
  return AUDIENCE_RANKS.map((rank) => ({
    rank,
    label: rankLabel(rank),
    documents: documents.filter((document) => document.audience === rank),
  })).filter((group) => group.documents.length > 0);
}

const slug = (document: ContextDocumentDTO) => document.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Titles only, for the Guide and the console summary. */
export function contextIndex(documents: ContextDocumentDTO[]): string[] {
  return documents.map((document) => `${rankLabel(document.audience)} · ${document.title} (#${slug(document)})`);
}

/**
 * Characters of context one chat request may carry: the shared notes plus the rank-scoped
 * bodies selected for the current question. Mirrors `getContextPrompt`'s default budget so
 * every prompt path bounds context the same way.
 */
export const CHAT_CONTEXT_MAX_CHARS = 7_000;

/**
 * The rank-visible documents that mention the question, most relevant first — the same
 * term-overlap approach `relevantWorkspaceFacts` uses for workspace records. A document whose
 * title or body shares no term with the question costs no tokens; ties break newest-first so
 * the selection is deterministic. An empty question selects nothing (a greeting needs no
 * document bodies); callers that want every document pass `undefined` instead of a question.
 */
export function selectContextDocuments(
  documents: ContextDocumentDTO[],
  rank: Rank,
  question: string,
): ContextDocumentDTO[] {
  const terms = question.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 3);
  return visibleContexts(documents, rank)
    .map((document) => {
      const haystack = `${document.title}\n${document.body}`.toLowerCase();
      const score = terms.reduce((n, term) => n + (haystack.includes(term) ? 1 : 0), 0);
      return { document, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.document.updatedAt.localeCompare(a.document.updatedAt))
    .map(({ document }) => document);
}

/** Create/update payload validation shared by the server action and the page form. */
export function validateContext(input: { title: string; body: string; audience: string }): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!input.title.trim()) fields.title = "A title is required.";
  else if (input.title.trim().length > CONTEXT_TITLE_MAX) fields.title = `Keep the title under ${CONTEXT_TITLE_MAX} characters.`;
  if (!input.body.trim()) fields.body = "The Markdown body cannot be empty.";
  else if (input.body.length > CONTEXT_BODY_MAX) fields.body = `Keep the body under ${CONTEXT_BODY_MAX} characters.`;
  if (!(RANKS as readonly string[]).includes(input.audience)) fields.audience = "Choose an audience rank.";
  return fields;
}

/**
 * Reads the stored `shared_context` setting. A missing or corrupt row falls back to the
 * default rather than failing a page render; the section switches default to on.
 */
export function parseSharedContext(value: unknown): SharedContextDTO {
  if (typeof value !== "string" || !value.trim()) return { ...DEFAULT_SHARED_CONTEXT };
  try {
    const parsed = JSON.parse(value) as Partial<SharedContextDTO>;
    return {
      notes: typeof parsed.notes === "string" ? parsed.notes.slice(0, NOTES_MAX) : "",
      includeProjects: parsed.includeProjects !== false,
      includeActivity: parsed.includeActivity !== false,
      includeMeetings: parsed.includeMeetings !== false,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return { ...DEFAULT_SHARED_CONTEXT };
  }
}

export interface EnterprisePerson {
  id: number;
  name: string;
  title: string;
  rank: string;
  department: string;
  isOwner: boolean;
  /** Retired bots never resolve as the CEO (mirrors `resolveCeo`). */
  isRetired?: boolean;
}

export interface EnterpriseUnit {
  name: string;
  requiredBots: number;
}

export const ENTERPRISE_RANK_LABEL: Record<string, string> = {
  ceo: "CEO", cfo: "CFO", cto: "CTO", coo: "COO", director: "Director", vp: "Vice President",
  gm: "General Manager", manager: "Manager", officer: "Officer", staff: "Staff",
};

export function formatEnterpriseOrganizationContext(
  agents: EnterprisePerson[],
  departments: readonly EnterpriseUnit[],
  managerNames: Map<number, string | null>,
): string {
  // Mirrors `resolveCeo` (@/platform/auth/ceo): the active owner at CEO rank.
  const ceo = agents.find((agent) => agent.isRetired !== true && agent.isOwner && agent.rank === "ceo") ?? null;
  const staff = [...agents]
    .sort((a, b) => (enterpriseRankLevel(a.rank) - enterpriseRankLevel(b.rank)) || a.name.localeCompare(b.name))
    .map((agent) => {
      const manager = managerNames.get(agent.id) ?? null;
      const department = agent.department ? ` · Department: ${agent.department}` : "";
      const reportsTo = agent.isOwner ? " · reports to nobody (owner)" : manager ? ` · reports to ${manager}` : " · no manager assigned";
      return `- ${agent.name} — ${agent.title} (${ENTERPRISE_RANK_LABEL[agent.rank] ?? agent.rank})${department}${reportsTo}`;
    });
  const units = departments.length
    ? departments.map((department) => `- ${department.name}: planned headcount ${department.requiredBots}`).join("\n")
    : "_No departments are configured._";
  return [
    "## Enterprise organization (authoritative live workspace records)",
    ceo
      ? `Current CEO: ${ceo.name}, ${ceo.title}${ceo.department ? `, ${ceo.department}` : ""}. This is the active bot whose workspace record is both owner and rank CEO.`
      : "Current CEO: no active owner at CEO rank is recorded; do not guess a name.",
    `Active roster (${agents.length}):\n${staff.join("\n") || "- No active staff are recorded."}`,
    `Department units (planned headcount, not actual roster count):\n${units}`,
  ].join("\n\n");
}

function enterpriseRankLevel(rank: string): number {
  const order = ["ceo", "cfo", "cto", "coo", "director", "vp", "gm", "manager", "officer", "staff"];
  const index = order.indexOf(rank);
  return index < 0 ? order.length : index;
}
