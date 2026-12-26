"use client";

import { useMemo, useState } from "react";
import { Users } from "lucide-react";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { discussionCandidates } from "@/features/meetings";
import { rankLabel, toHierarchyAgent } from "@/shared/rank";;
import type { OfficeBotMovement } from "@/features/workspace";
import type { LiveWalk } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import { PanelHeader } from "./panel-shared";

const WALK_STAFF_TIERS = ["c_level", "management", "employee"] as const;

export function WalkPanel({
  caller,
  agents,
  availableIds,
  movement = "full",
  liveWalk,
  active,
  onStart,
  onBack,
  onEnd,
}: {
  caller: AgentRosterDTO | null;
  agents: AgentRosterDTO[];
  availableIds: number[];
  /** Ambient movement preset. `off` keeps every bot at its desk, so walks are unavailable. */
  movement?: OfficeBotMovement;
  liveWalk: LiveWalk | null;
  active: boolean;
  onStart: (inviteeIds: number[]) => void;
  onBack: () => void;
  onEnd: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const candidates = useMemo(() => {
    if (!caller) return [];
    const available = new Set(availableIds);
    return discussionCandidates(toHierarchyAgent(caller), agents.map(toHierarchyAgent))
      .filter((agent) => available.has(agent.id) && agents.find((item) =>
        item.id === agent.id && WALK_STAFF_TIERS.some((tier) => item.tier === tier)));
  }, [caller, agents, availableIds]);

  return (
    <div>
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">{caller ? rankLabel(caller.rank) : "Office walk"}</p>
        <h2 className="truncate font-display text-lg leading-tight font-bold">{caller ? `Walk with ${caller.name}` : "Bot unavailable"}</h2>
      </PanelHeader>
      <div className="space-y-4 p-5">
        {!caller ? (
          <p className="text-sm text-ink-2">That bot is no longer in the office.</p>
        ) : liveWalk && (active || liveWalk.returning) ? (
          <section className="rounded-2xl border border-lake-500 bg-lake-100/40 p-3">
            <p className="text-[13px] font-semibold">
              {liveWalk.returning
                ? "Returning to workstations"
                : liveWalk.source === "autonomous"
                  ? "Autonomous office walk in progress"
                  : "Office walk in progress"}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
              {liveWalk.returning
                ? "All participants are walking back to their own workstations."
                : `${liveWalk.label} · ${liveWalk.participantIds.length} bots are following the same safe office route.`}
            </p>
            {!liveWalk.returning && liveWalk.source === "user" && (
              <button type="button" className="btn btn-sm btn-outline mt-2" onClick={onEnd}>Stop walk</button>
            )}
          </section>
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-ink-2">
              Invite available peers or more-junior staff to meet outside your office, then take a short walk together.
              Routes avoid walls, windows, furniture, and use door openings.
            </p>
            {movement === "off" ? (
              <p role="status" className="rounded-xl border border-line bg-paper p-3 text-[13px] leading-relaxed text-ink-2">
                Bot movement is off for this workspace. Set{" "}
                <code className="font-mono text-[12px]">NEXT_PUBLIC_OFFICE_BOT_MOVEMENT=full</code> and rebuild the app to enable office walks.
              </p>
            ) : (
              <>
              <p className="text-[11px] leading-relaxed text-ink-3">
                Bots may also initiate up to one autonomous invitation per workday; the office allows at most two autonomous walks per day, with up to two invitees each.
              </p>
              {candidates.length ? (
                <ul className="space-y-2">
                  {candidates.map((candidate) => {
                    const agent = agents.find((item) => item.id === candidate.id)!;
                    const checked = picked.includes(agent.id);
                    return (
                      <li key={agent.id}>
                        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line px-3 py-2.5 hover:border-mint-600">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && picked.length >= 8}
                            onChange={() => setPicked((current) => checked ? current.filter((id) => id !== agent.id) : [...current, agent.id])}
                          />
                          <BotAvatar agent={agent} size={30} />
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{agent.name}</span>
                          <span className="shrink-0 text-[11px] text-ink-3">{rankLabel(agent.rank)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-xl bg-paper p-3 text-[13px] text-ink-2">No peers or junior staff are currently available to walk.</p>
              )}
              <button type="button" className="btn btn-primary w-full" disabled={!picked.length || !availableIds.includes(caller.id)} onClick={() => onStart(picked)}>
                <Users size={16} aria-hidden="true" />
                Start office walk{picked.length ? ` · ${picked.length} invited` : ""}
              </button>
              {!availableIds.includes(caller.id) && <p role="status" className="text-[12px] text-ink-3">The caller must be working or already on an office walk.</p>}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
