export const RANKS = [
  "ceo",
  "cfo",
  "cto",
  "coo",
  "director",
  "vp",
  "gm",
  "manager",
  "officer",
  "staff",
] as const;

export type Rank = (typeof RANKS)[number];

export interface RankMeta {
  key: Rank;
  label: string;
  /** 1 is the top of the ladder; larger numbers are more junior. */
  level: number;
  blurb: string;
}

export const RANK_META: Record<Rank, RankMeta> = {
  ceo: { key: "ceo", label: "CEO", level: 1, blurb: "Chief Executive Officer — the top of the company." },
  cfo: { key: "cfo", label: "CFO", level: 2, blurb: "Chief Financial Officer in the C-suite." },
  cto: { key: "cto", label: "CTO", level: 2, blurb: "Chief Technology Officer in the C-suite." },
  coo: { key: "coo", label: "COO", level: 2, blurb: "Chief Operating Officer in the C-suite." },
  director: { key: "director", label: "Director", level: 3, blurb: "Runs a function and reports to the C-suite." },
  vp: { key: "vp", label: "Vice President", level: 4, blurb: "Leads a portfolio of teams under a director." },
  gm: { key: "gm", label: "General Manager", level: 5, blurb: "Owns delivery for a business unit." },
  manager: { key: "manager", label: "Manager", level: 6, blurb: "Leads a team day to day." },
  officer: { key: "officer", label: "Officer", level: 7, blurb: "Owns a specialism and reports to a manager." },
  staff: { key: "staff", label: "Staff", level: 8, blurb: "Individual contributor." },
};

export const RANK_ORDER: Rank[] = [...RANKS];

/** Any rank at or above General Manager counts as higher management. */
export const HIGHER_MANAGEMENT_MAX_LEVEL = RANK_META.gm.level;

export const isRank = (value: unknown): value is Rank => typeof value === "string" && (RANKS as readonly string[]).includes(value);

export const rankLevel = (rank: Rank): number => RANK_META[rank].level;

export const rankLabel = (rank: Rank): string => RANK_META[rank].label;

export const isHigherManagement = (rank: Rank): boolean => rankLevel(rank) <= HIGHER_MANAGEMENT_MAX_LEVEL;

/** Two bots sit on the same rung when their ranks have the same level (CFO and CTO, for example). */
export const sameLevel = (a: Rank, b: Rank): boolean => rankLevel(a) === rankLevel(b);

/** Next rank up the ladder, or `null` at the top. */
export function reportsToRank(rank: Rank): Rank | null {
  const level = rankLevel(rank) - 1;
  if (level < 1) return null;
  return RANK_ORDER.find((r) => rankLevel(r) === level) ?? null;
}

/**
 * Falls back to a sensible rank when a bot has none saved: the CEO/owner bot is
 * `ceo`, and everything else is mapped from the coarse `tier` column.
 */
export function deriveRank(tier: string, isOwner: boolean): Rank {
  if (isOwner) return "ceo";
  if (tier === "c_level") return "cfo";
  if (tier === "management") return "manager";
  return "staff";
}

/** Meeting discussion kinds (hierarchy conversation modes). */
export type DiscussionKind = "discussion" | "summon" | "smallTalk";

/**
 * Reporting-line resolution over a roster (`HierarchyAgent`): who each bot reports to,
 * by rung, then organisation unit, then function. Extracted from `src/lib/hierarchy`
 * (which re-exports these names) so pure consumers such as knowledge context
 * composition can resolve reporting lines without importing the legacy module.
 */
export interface HierarchyAgent {
  id: number;
  name: string;
  title: string;
  rank: Rank;
  department: string;
  isOwner: boolean;
}

export const toHierarchyAgent = (agent: {
  id: number;
  name: string;
  title: string;
  rank: Rank;
  department: string;
  isOwner: boolean;
}): HierarchyAgent => ({
  id: agent.id,
  name: agent.name,
  title: agent.title,
  rank: agent.rank,
  department: agent.department,
  isOwner: agent.isOwner,
});

export function chainOfCommand(agents: HierarchyAgent[]): Map<number, number | null> {
  const out = new Map<number, number | null>();
  for (const agent of agents) {
    const level = rankLevel(agent.rank);
    const seniors = agents.filter((other) => other.id !== agent.id && rankLevel(other.rank) < level);
    if (!seniors.length) {
      out.set(agent.id, null);
      continue;
    }
    // The nearest rung above wins first, then the bot's own organization, then its function.
    const nearestLevel = Math.max(...seniors.map((s) => rankLevel(s.rank)));
    const nearest = seniors.filter((s) => rankLevel(s.rank) === nearestLevel);
    const inTeam = nearest.filter((s) => s.department === agent.department);
    const inFunction = nearest.filter((s) => s.department === agent.department || relatedFunction(s, agent));
    const pool = inTeam.length ? inTeam : inFunction.length ? inFunction : nearest;
    const manager = [...pool].sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name))[0];
    out.set(agent.id, manager?.id ?? null);
  }
  return out;
}

/** Finance and Technology both roll up under a finance- or technology-flavoured senior when one exists. */
function relatedFunction(senior: HierarchyAgent, agent: HierarchyAgent): boolean {
  const finance = /finance|account|audit|ledger/i;
  const tech = /engineer|data|product|technology|delivery/i;
  const a = `${agent.department} ${agent.title}`;
  const s = `${senior.department} ${senior.title}`;
  return (finance.test(a) && finance.test(s)) || (tech.test(a) && tech.test(s));
}
