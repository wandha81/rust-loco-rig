"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import MeetingComposer, { type MeetingPlaceOption } from "@/features/meetings/ui/MeetingComposer";
import { rankLabel } from "@/shared/rank";;
import { MeetingCallerView } from "@/features/meetings";
import type { AgentRosterDTO } from "@/features/agents";

export function MeetingRoom({
  meetingCaller,
  agents,
  managers,
  places,
}: {
  /** Server-resolved convenor for the current acting view, plus its refusal copy when there is none. */
  meetingCaller: MeetingCallerView;
  agents: AgentRosterDTO[];
  managers: Map<number, number | null>;
  places: MeetingPlaceOption[];
}) {
  const caller = meetingCaller.caller;
  const byId = new Map(agents.map((a) => [a.id, a]));
  const manager = caller ? managers.get(caller.id) ?? null : null;
  const managerAgent = manager === null ? null : byId.get(manager) ?? null;

  if (!caller || !meetingCaller.source) {
    return (
      <div className="card p-5">
        <h2 className="font-display text-lg font-bold">Meeting caller unavailable</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          {meetingCaller.error ??
            "No bot can convene from this acting view right now. Normal mode requires a valid shared-login session and a bot of the acting view on the roster."}
        </p>
        <Link href="/agents" className="btn btn-outline mt-3">Review the roster</Link>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line p-4">
        <BotAvatar agent={caller} size={44} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">
            {rankLabel(caller.rank)}
            {caller.department ? ` · ${caller.department}` : ""}
          </p>
          <h2 className="truncate font-display text-xl leading-tight font-bold">{caller.name}</h2>
        </div>
      </div>

      <div className="space-y-5 p-4">
        <div className="rounded-2xl border border-line bg-paper p-3 text-[13px] leading-relaxed text-ink-2">
          <p>
            <span className="font-semibold text-ink">Reports to:</span>{" "}
            {managerAgent ? `${managerAgent.name} (${rankLabel(managerAgent.rank)})` : "nobody — this is the top of the ladder"}
          </p>
          <p className="mt-1">
            <span className="font-semibold text-ink">Sits in:</span>{" "}
            {(places.find((option) => option.key === caller.room)?.name ?? caller.department) || "the office"}
          </p>
        </div>

        <p className="text-[12px] leading-relaxed text-ink-3">
          In normal mode the convenor is the bot this acting view speaks as, resolved on the server from the acting
          role and the live roster — never from a request field. The shared login does not identify an individual
          person. Demo mode has no acting view, so the owner-CEO convenes and the CEO gate is advisory.
        </p>
        <MeetingComposer caller={caller} callerSource={meetingCaller.source} callerNote={meetingCaller.note} agents={agents} places={places} />

        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Link href="/" className="btn btn-sm btn-outline">
            <ArrowUpRight size={14} aria-hidden="true" />
            Watch in the office
          </Link>
          <Link href="/floorplan" className="btn btn-sm btn-ghost">
            Edit the floor plan
          </Link>
        </div>
      </div>
    </div>
  );
}
