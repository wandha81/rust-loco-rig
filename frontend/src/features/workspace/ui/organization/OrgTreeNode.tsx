"use client";

import { ChevronRight, CornerDownRight } from "lucide-react";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { rankLabel, rankLevel } from "@/shared/rank";
import { type HierarchyNode } from "../../domain/hierarchy";;
import { type AgentRosterDTO } from "@/features/agents";
import { RANK_TONE } from "./organization-helpers";

/**
 * One node of the hierarchy tree: avatar, rank chip, and children.
 * Extracted verbatim (slice 4ba).
 */
export function TreeNode({
  node,
  byId,
  selectedId,
  onSelect,
  depth,
}: {
  node: HierarchyNode;
  byId: Map<number, AgentRosterDTO>;
  selectedId: number | null;
  onSelect: (id: number) => void;
  depth: number;
}) {
  const agent = byId.get(node.agent.id);
  if (!agent || depth > 6) return null;
  const active = agent.id === selectedId;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(agent.id)}
        aria-pressed={active}
        className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors ${
          active ? "bg-paper ring-1 ring-line" : "hover:bg-paper"
        }`}
        style={{ paddingLeft: `${depth * 18 + 8}px` }}
      >
        {depth > 0 && <CornerDownRight size={13} className="shrink-0 text-ink-3" aria-hidden="true" />}
        <BotAvatar agent={agent} size={28} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold">{agent.name}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${RANK_TONE[rankLevel(agent.rank)] ?? RANK_TONE[8]}`}>
              {rankLabel(agent.rank)}
            </span>
          </span>
          <span className="block truncate text-[11px] text-ink-3">
            {agent.title}
            {agent.department ? ` · ${agent.department}` : ""} · {node.reports.length} direct
          </span>
        </span>
        <ChevronRight size={15} className="shrink-0 text-ink-3" aria-hidden="true" />
      </button>
      {node.reports.length > 0 && (
        <ul className="space-y-1">
          {node.reports.map((child) => (
            <TreeNode key={child.agent.id} node={child} byId={byId} selectedId={selectedId} onSelect={onSelect} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
