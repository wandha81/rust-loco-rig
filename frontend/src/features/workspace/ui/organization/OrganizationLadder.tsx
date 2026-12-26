"use client";

import { Chip } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { rankLabel } from "@/shared/rank";;
import type { OrganizationViewModel } from "./use-organization-view";

/**
 The ladder: one card per hierarchy level with its members.
 */
export function OrganizationLadder({ panel }: { panel: OrganizationViewModel }) {
  const { selectedId, setSelectedId, byId, levels, managerOf } = panel;
  return (
    <section className="card p-5" aria-labelledby="ladder-title">
      <h2 id="ladder-title" className="font-display text-lg font-bold">
        The ladder
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
        Who sits on each rung. Select a bot to highlight its place in the hierarchy; the meeting caller is the bot the current acting view speaks as (CTO or IT Management), resolved on the server — never a request field.
      </p>
      <ol className="mt-4 space-y-2">
        {levels.map((level) => (
          <li key={level.level} className="rounded-2xl border border-line p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold">
                <span className="mr-2 font-mono text-[11px] font-medium text-ink-3">{level.level}</span>
                {level.ranks.map(rankLabel).join(" / ")}
              </p>
              <Chip tone={level.members.length ? "mint" : "neutral"}>{level.members.length}</Chip>
            </div>
            {level.members.length ? (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {level.members.map((member) => {
                  const agent = byId.get(member.id);
                  if (!agent) return null;
                  const managerId = managerOf.get(member.id) ?? null;
                  const manager = managerId === null ? null : byId.get(managerId);
                  return (
                    <li key={member.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(member.id)}
                        aria-pressed={member.id === selectedId}
                        className={`flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                          member.id === selectedId
                            ? "border-ink bg-paper"
                            : "border-line hover:border-mint-600 hover:bg-mint-50"
                        }`}
                      >
                        <BotAvatar agent={agent} size={26} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold">{member.name}</span>
                          <span className="block truncate text-[11px] text-ink-3">
                            {manager ? `reports to ${manager.name}` : member.department || "unassigned"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-[12px] text-ink-3">Nobody on this rung yet.</p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
