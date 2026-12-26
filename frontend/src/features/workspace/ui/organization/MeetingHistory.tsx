"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarClock, ChevronRight, ExternalLink, Users } from "lucide-react";
import { Chip } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { rankLabel } from "@/shared/rank";;
import { type MeetingDTO } from "@/features/meetings";
import { type AgentRosterDTO } from "@/features/agents";

export function MeetingHistory({
  meetings,
  byId,
  runIdByMeetingId,
}: {
  meetings: MeetingDTO[];
  byId: Map<number, AgentRosterDTO>;
  runIdByMeetingId: Record<number, string>;
}) {
  const [openId, setOpenId] = useState<number | null>(null);
  if (!meetings.length) {
    return (
      <p className="m-3 rounded-2xl border border-dashed border-line-2 p-4 text-sm leading-relaxed text-ink-2">
        No meetings yet. Pick a bot on the ladder, choose who to bring in and set the agenda.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {meetings.map((meeting) => {
        const open = openId === meeting.id;
        const caller = byId.get(meeting.callerId);
        return (
          <li key={meeting.id} className="px-3 py-3">
            <button
              type="button"
              onClick={() => setOpenId(open ? null : meeting.id)}
              aria-expanded={open}
              className="flex w-full items-center gap-3 text-left"
            >
              {caller ? <BotAvatar agent={caller} size={32} /> : <span className="size-8 shrink-0 rounded-lg bg-paper" aria-hidden="true" />}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-[14px] font-semibold">{meeting.topic || meeting.agenda.slice(0, 40)}</span>
                  {meeting.kind === "summon" ? (
                    <Chip tone="clay">Urgent</Chip>
                  ) : meeting.kind === "smallTalk" ? (
                    <Chip tone="mint">Small talk</Chip>
                  ) : (
                    <Chip tone="lake">Discussion</Chip>
                  )}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-3">
                  <CalendarClock size={12} aria-hidden="true" />
                  {meeting.callerName} · {rankLabel(meeting.callerRank)} · {meeting.participantIds.length} bots · {meeting.placeLabel || "Scrum room"}
                </span>
              </span>
              <ChevronRight size={16} className={`shrink-0 text-ink-3 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
            </button>
            {open && (
              <div className="mt-3 rounded-2xl border border-line bg-paper p-3">
                <p className="eyebrow">Agenda</p>
                <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-line text-ink-2">{meeting.agenda}</p>
                {meeting.transcript.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {meeting.transcript.map((line, i) => (
                      <li key={`${line.agentId}-${i}`} className="text-[13px] leading-relaxed">
                        <span className="font-semibold">{line.name}</span>
                        <span className="ml-1.5 rounded bg-surface px-1 py-0.5 text-[10px] font-semibold text-ink-3 ring-1 ring-line ring-inset">
                          {rankLabel(line.rank)}
                        </span>
                        <span className="mt-0.5 block text-ink-2">{line.text}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[13px] text-ink-2">No transcript was recorded for this meeting.</p>
                )}
                <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
                  <Users size={12} aria-hidden="true" />
                  {meeting.source === "model" ? meeting.sourceLabel : "Local assistant"} · stored in the workspace
                  {runIdByMeetingId[meeting.id] && (
                    <Link
                      href={`/meetings/${runIdByMeetingId[meeting.id]}`}
                      className="ml-auto inline-flex items-center gap-1 font-semibold text-lake-800 hover:underline"
                    >
                      Run detail <ExternalLink size={11} aria-hidden="true" />
                    </Link>
                  )}
                </p>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
