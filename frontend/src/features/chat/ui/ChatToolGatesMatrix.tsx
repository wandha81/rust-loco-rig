"use client";

import { ChevronRight, Wrench } from "lucide-react";
import { Chip } from "@/components/ui";
import type { ChatToolGatesConsoleModel } from "./use-chat-tool-gates";

/**
 The grants matrix: per-rank expandable tool checklists grouped by capability.
 */
export function ChatToolGatesMatrix({ panel }: { panel: ChatToolGatesConsoleModel }) {
  const { isPending, selected, expandedRanks, collapsedGroups, configurableRanks, toolGroups, toggle, setToolsForRank, toggleRank, toggleGroup, expandAll, collapseAll, tools, isCeo } = panel;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div>
          <h3 className="font-display text-[15px] font-bold">Grants by rank</h3>
          <p className="text-[11px] text-ink-3">
            Expand a rank, then expand a capability group to choose its tools. Select all and Deselect all work
            per rank or per capability.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-ghost btn-sm" onClick={expandAll} disabled={isPending}>
            Expand all
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={collapseAll} disabled={isPending}>
            Collapse all
          </button>
        </div>
      </div>

      <ul className="space-y-2">
        {configurableRanks.map((rank) => {
          const set = selected.get(rank.rank) ?? new Set<string>();
          const expanded = expandedRanks.has(rank.rank);
          return (
            <li key={rank.rank} className="overflow-hidden rounded-xl border border-line bg-surface">
              <div className="flex flex-wrap items-start gap-2 px-3 py-2.5">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleRank(rank.rank)}
                  className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                >
                  <ChevronRight
                    size={16}
                    aria-hidden="true"
                    className={`mt-0.5 shrink-0 text-ink-3 transition-transform ${expanded ? "rotate-90" : ""}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[14px] font-semibold text-ink">{rank.label}</span>
                      <span className="text-[11px] text-ink-3">{rank.blurb}</span>
                    </span>
                    <span className="mt-0.5 block text-[11px] text-ink-3">
                      {set.size} {set.size === 1 ? "tool" : "tools"} granted
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-paper px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-3 ring-1 ring-line">
                    {set.size}/{tools.length}
                  </span>
                </button>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setToolsForRank(rank.rank, tools.map((tool) => tool.name), true)}
                    disabled={!isCeo || isPending}
                    aria-label={`Select all tools for ${rank.label}`}
                    title={`Select all tools for ${rank.label}`}
                    className="rounded-md border border-line bg-surface px-2 py-1 text-[10px] font-semibold whitespace-nowrap text-ink-2 transition-colors hover:border-mint-300 hover:bg-mint-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setToolsForRank(rank.rank, tools.map((tool) => tool.name), false)}
                    disabled={!isCeo || isPending}
                    aria-label={`Deselect all tools for ${rank.label}`}
                    title={`Deselect all tools for ${rank.label}`}
                    className="rounded-md border border-line bg-surface px-2 py-1 text-[10px] font-semibold whitespace-nowrap text-ink-2 transition-colors hover:border-clay-300 hover:bg-clay-50 hover:text-clay-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Deselect all
                  </button>
                </div>
              </div>

              {expanded && (
                <div className="space-y-2 border-t border-line bg-paper/40 p-2.5 sm:p-3">
                  {toolGroups.map((group) => {
                    const groupKey = `${rank.rank}:${group.capability}`;
                    const groupExpanded = !collapsedGroups.has(groupKey);
                    const grantedInGroup = group.tools.filter((tool) => set.has(tool.name)).length;
                    return (
                      <div key={groupKey} className="overflow-hidden rounded-lg border border-line bg-surface">
                        <div className="flex flex-wrap items-center gap-2 px-2.5 py-2">
                          <button
                            type="button"
                            aria-expanded={groupExpanded}
                            onClick={() => toggleGroup(rank.rank, group.capability)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <ChevronRight
                              size={14}
                              aria-hidden="true"
                              className={`shrink-0 text-ink-3 transition-transform ${groupExpanded ? "rotate-90" : ""}`}
                            />
                            <Wrench size={13} className="shrink-0 text-mint-700" aria-hidden="true" />
                            <span className="text-[12px] font-semibold text-ink">{group.capability}</span>
                            <span className="text-[10px] text-ink-3">{group.tools.length} tools</span>
                            <span className="ml-auto font-mono text-[10px] text-ink-3">
                              {grantedInGroup}/{group.tools.length}
                            </span>
                          </button>
                          <div className="flex shrink-0 flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setToolsForRank(rank.rank, group.tools.map((tool) => tool.name), true)}
                              disabled={!isCeo || isPending}
                              aria-label={`Select all ${group.capability} tools for ${rank.label}`}
                              title={`Select all ${group.capability} tools for ${rank.label}`}
                              className="rounded-md border border-line bg-surface px-2 py-1 text-[10px] font-semibold whitespace-nowrap text-ink-2 transition-colors hover:border-mint-300 hover:bg-mint-50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              onClick={() => setToolsForRank(rank.rank, group.tools.map((tool) => tool.name), false)}
                              disabled={!isCeo || isPending}
                              aria-label={`Deselect all ${group.capability} tools for ${rank.label}`}
                              title={`Deselect all ${group.capability} tools for ${rank.label}`}
                              className="rounded-md border border-line bg-surface px-2 py-1 text-[10px] font-semibold whitespace-nowrap text-ink-2 transition-colors hover:border-clay-300 hover:bg-clay-50 hover:text-clay-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Deselect all
                            </button>
                          </div>
                        </div>

                        {groupExpanded && (
                          <ul className="grid gap-1.5 border-t border-line p-2 sm:grid-cols-2">
                            {group.tools.map((tool) => {
                              const checked = set.has(tool.name);
                              return (
                                <li key={tool.name}>
                                  <label
                                    className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                                      checked
                                        ? "border-mint-300 bg-mint-50"
                                        : "border-line bg-paper/60 hover:border-line-2 hover:bg-paper"
                                    } ${!isCeo || isPending ? "cursor-not-allowed opacity-70" : ""}`}
                                  >
                                    <input
                                      type="checkbox"
                                      className="mt-0.5 h-4 w-4 shrink-0 accent-mint-600"
                                      checked={checked}
                                      disabled={!isCeo || isPending}
                                      onChange={() => toggle(rank.rank, tool.name)}
                                    />
                                    <span className="min-w-0 flex-1">
                                      <span className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono text-[11px] font-semibold text-ink">{tool.name}</span>
                                        <Chip tone={tool.risk === "read" ? "mint" : "sun"}>{tool.risk}</Chip>
                                      </span>
                                      <span className="mt-0.5 block text-[10px] leading-snug text-ink-3">
                                        {tool.description}
                                      </span>
                                    </span>
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
