import {
  RANK_META, RANK_ORDER, chainOfCommand, rankLevel,
  type HierarchyAgent, type Rank,
} from "@/shared/rank";

/**
 * Organisation-chart projections over the rank ladder: who reports to whom,
 * grouped for rendering. Extracted from `lib/hierarchy.ts` (WP6 slice 6i);
 * the ladder vocabulary lives in `@/shared/rank`.
 */

export interface HierarchyNode {
  agent: HierarchyAgent;
  reports: HierarchyNode[];
}

export interface HierarchyLevel {
  level: number;
  label: string;
  ranks: Rank[];
  /** Bots on this rung, most senior first, then alphabetical. */
  members: HierarchyAgent[];
}

/** Groups the roster by rung, top of the ladder first. Empty rungs are kept so the ladder reads whole. */
export function hierarchyLevels(agents: HierarchyAgent[]): HierarchyLevel[] {
  const byLevel = new Map<number, HierarchyLevel>();
  for (const rank of RANK_ORDER) {
    const level = rankLevel(rank);
    const existing = byLevel.get(level);
    if (existing) existing.ranks.push(rank);
    else byLevel.set(level, { level, label: RANK_META[rank].label, ranks: [rank], members: [] });
  }
  const sorted = [...agents].sort((a, b) => a.name.localeCompare(b.name));
  for (const level of byLevel.values()) {
    level.members = sorted.filter((agent) => rankLevel(agent.rank) === level.level);
  }
  return [...byLevel.values()].sort((a, b) => a.level - b.level);
}

/**
 * Who each bot answers to: the nearest bot above it in its own organisation, falling
 * back to the nearest bot above it anywhere. Top-level bots have no manager.
 */
/** Builds the reporting tree from `chainOfCommand`, ready for a nested render. */
export function hierarchyTree(agents: HierarchyAgent[]): HierarchyNode[] {
  const managerOf = chainOfCommand(agents);
  const nodes = new Map<number, HierarchyNode>(agents.map((agent) => [agent.id, { agent, reports: [] }]));
  const roots: HierarchyNode[] = [];
  for (const agent of agents) {
    const node = nodes.get(agent.id)!;
    const managerId = managerOf.get(agent.id) ?? null;
    const manager = managerId === null ? null : nodes.get(managerId) ?? null;
    if (manager && manager.agent.id !== agent.id) manager.reports.push(node);
    else roots.push(node);
  }
  const sort = (list: HierarchyNode[]) => {
    list.sort((a, b) => rankLevel(a.agent.rank) - rankLevel(b.agent.rank) || a.agent.name.localeCompare(b.agent.name));
    for (const node of list) sort(node.reports);
  };
  sort(roots);
  return roots;
}

