import { Rank } from "@/shared/rank";;

/**
 * Shared leaves for the chat tool-gates console: tool/rank/config
 * shapes, the builtin direct ranks, and grant-map conversions.
 * Extracted verbatim (slice 4av).
 */
export type ToolInfo = { name: string; capability: string; risk: string; description: string };
export type RankInfo = { rank: Rank; label: string; blurb: string };
export type ChatToolGateGrant = { rank: Rank; toolNames: string[] };
export type ChatToolGateConfig = { grants: ChatToolGateGrant[] };
export type ToolGroup = { capability: string; tools: ToolInfo[] };

export const BUILTIN_DIRECT_RANKS = new Set<Rank>(["ceo", "cto"]);

export function grantMap(config: ChatToolGateConfig): Map<Rank, Set<string>> {
  const map = new Map<Rank, Set<string>>();
  for (const grant of config.grants) {
    map.set(grant.rank, new Set(grant.toolNames));
  }
  return map;
}

export function configFromMap(ranks: RankInfo[], map: Map<Rank, Set<string>>): ChatToolGateConfig {
  const grants = ranks
    .filter((r) => !BUILTIN_DIRECT_RANKS.has(r.rank))
    .map((r) => ({ rank: r.rank, toolNames: [...(map.get(r.rank) ?? [])].sort() }))
    .filter((g) => g.toolNames.length > 0);
  return { grants };
}

export function groupTools(tools: ToolInfo[]): ToolGroup[] {
  const groups = new Map<string, ToolInfo[]>();
  for (const tool of tools) {
    const bucket = groups.get(tool.capability) ?? [];
    bucket.push(tool);
    groups.set(tool.capability, bucket);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([capability, entries]) => ({
      capability,
      tools: [...entries].sort((left, right) => left.name.localeCompare(right.name)),
    }));
}
