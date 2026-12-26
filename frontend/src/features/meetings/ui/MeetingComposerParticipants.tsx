"use client";

import { AlertTriangle, Check } from "lucide-react";
import { Chip } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { rankLabel, sameLevel } from "@/shared/rank";;
import type { MeetingComposerModel } from "./use-meeting-composer";

/**
 The invitee fieldset: candidate bots with invite eligibility.
 */
export function MeetingComposerParticipants({ panel }: { panel: MeetingComposerModel }) {
  const { kind, byId, team, options, selected, toggle, caller } = panel;
  return (
  <fieldset>
    <legend className="label">
      {kind === "smallTalk" ? "Ask over to you" : "Bring into the meeting"}{" "}
      <span className="font-normal text-ink-3">· {selected.length} selected</span>
    </legend>
    {options.length === 0 ? (
      <p className="rounded-xl border border-dashed border-line-2 p-3 text-[13px] leading-relaxed text-ink-2">
        {kind === "summon"
          ? "Nobody reports into this bot, so there is no team to summon."
          : kind === "smallTalk"
            ? "Nobody is junior to this bot, so there is no one to call over."
            : "There are no other bots at or below this level yet."}
      </p>
    ) : (
      <ul className="thin-scroll max-h-[280px] space-y-1 overflow-y-auto pr-1">
        {options.map(({ candidate, ok, error }) => {
          const agent = byId.get(candidate.id);
          if (!agent) return null;
          const on = selected.includes(candidate.id);
          return (
            <li key={candidate.id}>
              <button
                type="button"
                aria-pressed={on}
                disabled={!ok}
                onClick={() => toggle(candidate.id)}
                className={`flex min-h-12 w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed ${
                  on ? "border-ink bg-paper" : ok ? "border-line hover:border-mint-600 hover:bg-mint-50" : "border-dashed border-line-2 opacity-60"
                }`}
              >
                <BotAvatar agent={agent} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold">{candidate.name}</span>
                    <span className="rounded bg-paper px-1.5 py-0.5 text-[10px] font-semibold text-ink-3 ring-1 ring-line ring-inset">
                      {rankLabel(candidate.rank)}
                    </span>
                    {sameLevel(candidate.rank, caller.rank) && <Chip tone="lake">Peer</Chip>}
                  </span>
                  <span className="block truncate text-[11px] text-ink-3">
                    {ok ? `${candidate.title}${candidate.department ? ` · ${candidate.department}` : ""}` : error}
                  </span>
                </span>
                {on ? (
                  <Check size={15} className="shrink-0 text-mint-800" aria-hidden="true" />
                ) : !ok ? (
                  <AlertTriangle size={14} className="shrink-0 text-clay-800" aria-hidden="true" />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    )}
  </fieldset>
  );
}
