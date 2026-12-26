"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import MeetingComposer, { type MeetingPlaceOption } from "@/features/meetings/ui/MeetingComposer";
import { rankLabel } from "@/shared/rank";;
import { MeetingCallerView } from "@/features/meetings";
import type { LiveMeeting, MeetingDTO } from "@/features/meetings";
import type { AgentRosterDTO } from "@/features/agents";
import { PanelHeader } from "./panel-shared";

export function MeetingPanel({
  meetingCaller,
  agents,
  places,
  defaultRoom,
  live,
  active,
  onHeld,
  onBack,
  onEnd,
}: {
  /** Server-resolved convenor for the acting view, plus its refusal copy when there is none. */
  meetingCaller: MeetingCallerView;
  agents: AgentRosterDTO[];
  places: MeetingPlaceOption[];
  defaultRoom?: string;
  live: LiveMeeting | null;
  active: boolean;
  onHeld: (meeting: MeetingDTO, guests: number[]) => void;
  onBack: () => void;
  onEnd: () => void;
}) {
  const caller = meetingCaller.caller;
  const callerSource = meetingCaller.source;
  return (
    <div>
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">
          {caller ? rankLabel(caller.rank) : "Meeting"}
          {caller?.department ? ` · ${caller.department}` : ""}
        </p>
        <h2 className="truncate font-display text-lg leading-tight font-bold">
          {caller ? `Convene as ${caller.name}` : "Meeting caller unavailable"}
        </h2>
      </PanelHeader>

      <div className="space-y-5 p-5">
        {!caller || !callerSource ? (
          <div className="space-y-2 text-[13px] leading-relaxed text-ink-2">
            <p>
              {meetingCaller.error ??
                "No bot can convene from this acting view right now. Normal mode requires a valid shared-login session and a bot of the acting view on the roster."}
            </p>
            <Link href="/agents" className="btn btn-sm btn-outline">Review the roster</Link>
          </div>
        ) : (
          <>
            {live && (
              <div className={`rounded-2xl border p-3 ${active ? "border-lake-500 bg-lake-100/40" : "border-line bg-paper"}`}>
                <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <Users size={15} aria-hidden="true" />
                  {live.kind === "summon" ? "Urgent meeting" : live.kind === "smallTalk" ? "Small talk" : "Discussion"} in progress
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-2">
                  {live.label} · {live.participantIds.length} bots {active ? "are walking in now." : "attended."}
                </p>
                <button type="button" className="btn btn-sm btn-outline mt-2" onClick={onEnd}>
                  Send everyone back
                </button>
              </div>
            )}
            <MeetingComposer
              caller={caller}
              callerSource={callerSource}
              callerNote={meetingCaller.note}
              agents={agents}
              places={places}
              variant="panel"
              defaultRoom={defaultRoom}
              onHeld={onHeld}
            />
          </>
        )}
      </div>
    </div>
  );
}
