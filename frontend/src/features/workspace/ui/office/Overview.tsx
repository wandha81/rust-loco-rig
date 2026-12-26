"use client";

import { ArrowRight, MessageCircle, Network, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { ROOM_MARKERS } from "@/features/workspace";
import type { Activity } from "@/features/workspace";
import type { MeetingDTO } from "@/features/meetings";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import { TIER_LABEL } from "@/features/agents/ui/tier-label";
import { ActionRow, AgentRow, ProjectMini } from "./office-rows";
import { STAFF_TIERS } from "./office-view-shared";

export function Overview({
  staff,
  acts,
  counts,
  ready,
  projects,
  guard,
  concierge,
  onPickAgent,
  onPickRoom,
  onGuard,
  onChat,
  onScrum,
  latestMeeting,
  onReplayMeeting,
  onlineNames,
}: {
  staff: AgentRosterDTO[];
  acts: Map<number, Activity>;
  counts: { working: number; meeting: number; onBreak: number; away: number };
  ready: boolean;
  projects: ProjectDTO[];
  guard: AgentRosterDTO | null;
  concierge: AgentRosterDTO | null;
  onPickAgent: (id: number) => void;
  onPickRoom: (key: string) => void;
  onGuard: () => void;
  onChat: (id: number) => void;
  onScrum: (id: number) => void;
  latestMeeting: MeetingDTO | null;
  onReplayMeeting: () => void;
  onlineNames: string[];
}) {
  const stats: [string, number][] = [
    ["Working", counts.working],
    ["Roaming / meetings", counts.meeting],
    ["On a break", counts.onBreak],
    ["Off shift", counts.away],
  ];
  return (
    <div className="space-y-7 p-5">
      <div>
        <p className="eyebrow">Headquarters</p>
        <h1 className="mt-2 font-display text-[28px] leading-[1.05] font-bold tracking-tight">RIMORA office</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          Pick a room marker or a bot in the scene to look closer. Everyone works nine hours around a one-hour midday
          break.
        </p>
        <dl className="mt-4 grid grid-cols-4 divide-x divide-line rounded-2xl border border-line">
          {stats.map(([label, value]) => (
            <div key={label} className="px-2 py-3 text-center">
              <dd className="font-display text-2xl leading-none font-bold tabular-nums">{ready ? value : "–"}</dd>
              <dt className="mt-1.5 text-[11px] leading-tight font-medium text-ink-3">{label}</dt>
            </div>
          ))}
        </dl>
      </div>

      <section aria-labelledby="front-door">
        <h2 id="front-door" className="eyebrow mb-2.5">
          Front door
        </h2>
        <div className="space-y-2">
          {guard && (
            <ActionRow
              icon={<ShieldCheck size={20} aria-hidden="true" />}
              title="Check in a visitor"
              sub={`${guard.name}, the guard, takes your details at the door`}
              onClick={onGuard}
            />
          )}
          {concierge && (
            <ActionRow
              icon={<MessageCircle size={20} aria-hidden="true" />}
              title={`Ask ${concierge.name}, the concierge`}
              sub="Projects, people, hours and directions"
              onClick={() => onChat(concierge.id)}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="hierarchy">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 id="hierarchy" className="eyebrow">
            Organization
          </h2>
          <Link href="/organization" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-[13px] font-semibold text-mint-800 hover:underline">
            Org chart
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <div className="space-y-2">
          {latestMeeting && (
            <ActionRow
              icon={<Users size={20} aria-hidden="true" />}
              title={latestMeeting.kind === "summon" ? "Replay the urgent meeting" : "Replay the last discussion"}
              sub={`${latestMeeting.callerName} · ${latestMeeting.participantIds.length} bots · ${latestMeeting.topic || "agenda"}`}
              onClick={onReplayMeeting}
            />
          )}
          <ActionRow
            icon={<Network size={20} aria-hidden="true" />}
            title="Convene a discussion"
            sub="Call a colleague or a peer into the Scrum room"
            onClick={() => onPickRoom("scrum")}
          />
        </div>
      </section>

      <section aria-labelledby="rooms">
        <h2 id="rooms" className="eyebrow mb-2.5">
          Rooms
        </h2>
        <ul className="flex flex-wrap gap-1.5">
          {ROOM_MARKERS.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => onPickRoom(r.key)}
                className="min-h-9 rounded-full border border-line-2 px-3 text-[13px] font-medium text-ink hover:border-ink hover:bg-ink hover:text-on-ink"
              >
                {r.name}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="roster">
        <h2 id="roster" className="eyebrow mb-1">
          On the floor
        </h2>
        {onlineNames.length > 0 && (
          <div className="mb-2 rounded-xl border border-line bg-paper px-3 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Employees on the floor</p>
            <ul className="mt-1 space-y-0.5">
              {onlineNames.map((name) => (
                <li key={name} className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <span className="size-1.5 rounded-full bg-lake-500" aria-hidden="true" />
                  {name}
                </li>
              ))}
            </ul>
          </div>
        )}
        {staff.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-2 p-4 text-sm text-ink-2">
            No bots are on the payroll yet. Add agents to the database to staff the office.
          </p>
        ) : (
          STAFF_TIERS.map((tier) => {
            const group = staff.filter((a) => a.tier === tier);
            if (!group.length) return null;
            return (
              <div key={tier} className="mt-3">
                <h3 className="px-2 text-[12px] font-semibold text-ink-2">{TIER_LABEL[tier]}</h3>
                <ul className="mt-1">
                  {group.map((a) => (
                    <li key={a.id}>
                      <AgentRow agent={a} activity={acts.get(a.id)} onClick={() => onPickAgent(a.id)} />
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>

      <section aria-labelledby="health">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 id="health" className="eyebrow">
            Project health
          </h2>
          <Link href="/dashboard" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-[13px] font-semibold text-mint-800 hover:underline">
            Dashboard
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        {projects.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-2 p-4 text-sm text-ink-2">No projects are running yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {projects.map((p) => (
              <ProjectMini key={p.id} project={p} onScrum={onScrum} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ---------- agent card ---------- */
