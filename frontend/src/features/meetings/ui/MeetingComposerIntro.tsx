"use client";

import { Coffee, MessagesSquare, Siren } from "lucide-react";
import { meetingCallerLabel } from "../application/caller";
import { type DiscussionKind } from "@/shared/rank";;
import { KIND_COPY } from "./meeting-composer-helpers";
import type { MeetingComposerModel } from "./use-meeting-composer";

/**
 The composer intro: convenor banner, meeting-kind switcher, and kind hint.
 */
export function MeetingComposerIntro({ panel }: { panel: MeetingComposerModel }) {
  const { kind, team, canSummon, switchKind, caller, callerSource, callerNote } = panel;
  return (
    <>
  <div className="rounded-xl border border-line bg-paper px-3 py-2">
    <p className="text-[12px] font-semibold text-ink">{meetingCallerLabel(caller)}</p>
    {callerSource === "owner_ceo" && callerNote && (
      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{callerNote}</p>
    )}
  </div>

  <div role="group" aria-label="Meeting type" className="flex rounded-xl bg-paper p-1 ring-1 ring-line ring-inset">
    {(["smallTalk", "discussion", "summon"] as DiscussionKind[]).map((option) => {
      const disabled = option === "summon" && !canSummon;
      return (
        <button
          key={option}
          type="button"
          aria-pressed={kind === option}
          disabled={disabled}
          onClick={() => switchKind(option)}
          title={disabled ? "Only General Manager and above with a team can summon" : undefined}
          className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[12px] font-semibold disabled:opacity-45 ${
            kind === option ? (option === "summon" ? "bg-clay-800 text-white" : "bg-ink text-on-ink") : "text-ink-2 hover:text-ink"
          }`}
        >
          {option === "summon" ? <Siren size={14} aria-hidden="true" /> : option === "smallTalk" ? <Coffee size={14} aria-hidden="true" /> : <MessagesSquare size={14} aria-hidden="true" />}
          {KIND_COPY[option].label}
        </button>
      );
    })}
  </div>

  <p className="text-[13px] leading-relaxed text-ink-2">
    {kind === "summon"
      ? `${KIND_COPY.summon.hint} This pulls in ${team.length} bot${team.length === 1 ? "" : "s"}.`
      : KIND_COPY[kind].hint}
  </p>
    </>
  );
}
