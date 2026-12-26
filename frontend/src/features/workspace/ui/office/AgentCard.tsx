"use client";

import { LocateFixed, MessageCircle, SlidersHorizontal, Users } from "lucide-react";
import Link from "next/link";
import { Chip } from "@/components/ui"; import { BotAvatar } from "@/features/agents/ui/BotAvatar"; import { ACTIVITY_META } from "@/features/workspace/ui/activity-meta";
import { ToolsLauncher } from "@/features/tooling/ui/ToolsLauncher";
import { dayBlocks, fmtMin, planShift, type Activity } from "@/features/workspace";
import { rankLabel } from "@/shared/rank";;
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";
import { TIER_LABEL } from "@/features/agents/ui/tier-label";
import { DAY_END, DAY_START } from "./office-view-shared";
import { PanelHeader } from "./panel-shared";

const BLOCK_COLOR = {
  breakfast: "bg-sun-500/55",
  work: "bg-mint-500",
  break: "bg-sun-500",
  dinner: "bg-sun-500/55",
  overtime: "bg-plum-500",
} as const;

function ScheduleBar({ agent, minute }: { agent: AgentRosterDTO; minute: number | null }) {
  const span = DAY_END - DAY_START;
  const pct = (m: number) => Math.max(0, Math.min(100, ((m - DAY_START) / span) * 100));
  const s = planShift(agent);
  return (
    <div>
      <div className="relative">
        <div className="relative h-3 overflow-hidden rounded-full bg-line">
          {dayBlocks(agent).map((b) => (
            <span
              key={`${b.kind}-${b.from}`}
              className={`absolute inset-y-0 ${BLOCK_COLOR[b.kind]}`}
              style={{ left: `${pct(b.from)}%`, width: `${pct(b.to) - pct(b.from)}%` }}
            />
          ))}
        </div>
        {minute !== null && minute >= DAY_START && minute <= DAY_END && (
          <span className="absolute -top-1 h-5 w-0.5 rounded-full bg-ink" style={{ left: `calc(${pct(minute)}% - 1px)` }} aria-hidden="true" />
        )}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10px] text-ink-3" aria-hidden="true">
        {["06", "10", "14", "18", "22"].map((h) => (
          <span key={h}>{h}</span>
        ))}
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
        <span className="font-mono font-semibold text-ink">
          {fmtMin(s.start)}–{fmtMin(s.end)}
        </span>{" "}
        · 9h work + 1h break at {fmtMin(s.breakStart)}
        {agent.breakfast ? ` · breakfast from ${fmtMin(s.arrive)}` : ""}
        {agent.overtimeMinutes > 0 ? ` · dinner, then overtime until ${fmtMin(s.leave)}` : ""}
      </p>
    </div>
  );
}

export function AgentCard({
  agent,
  activity,
  minute,
  modelLabel,
  providerLabel,
  connected,
  skills,
  projects,
  canWalk,
  conveneAs,
  onBack,
  onChat,
  onLocate,
  onConvene,
  onWalk,
}: {
  agent: AgentRosterDTO;
  activity: Activity | undefined;
  minute: number | null;
  modelLabel: string | null;
  providerLabel: string | null;
  connected: boolean;
  skills: string[];
  projects: ProjectDTO[];
  canWalk: boolean;
  /** The bot the acting view will actually convene as, so the button never implies another. */
  conveneAs: { id: number; name: string } | null;
  onBack: () => void;
  onChat: () => void;
  onLocate: () => void;
  onConvene: () => void;
  onWalk: () => void;
}) {
  const meta = activity ? ACTIVITY_META[activity.kind] : null;
  return (
    <div>
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">
          {rankLabel(agent.rank)} · {TIER_LABEL[agent.tier]}
          {agent.department ? ` · ${agent.department}` : ""}
        </p>
      </PanelHeader>
      <div className="space-y-6 p-5">
        <div className="flex items-center gap-4">
          <BotAvatar agent={agent} size={60} />
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-2xl leading-tight font-bold">
              <span className="truncate">{agent.name}</span>
              {agent.isOwner && <span className="rounded bg-[#f3e7c4] px-1.5 py-0.5 font-sans text-[10px] font-bold tracking-wide text-[#6b5210]">YOU</span>}
            </h2>
            <p className="text-sm text-ink-2">{agent.title}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-paper p-3.5">
          <p className="eyebrow">Right now</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {meta && activity ? (
              <>
                <Chip tone={meta.tone} dot>
                  {meta.short}
                </Chip>
                <span className="text-sm text-ink-2">{activity.label}</span>
              </>
            ) : (
              <span className="h-6 w-40 animate-pulse rounded-full bg-line" aria-hidden="true" />
            )}
          </div>
        </div>

        <section>
          <h3 className="eyebrow mb-2">AI model</h3>
          {modelLabel ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold">{modelLabel}</span>
              <span className="text-sm text-ink-3">{providerLabel}</span>
              {connected ? (
                <Chip tone="mint" dot>
                  Connected
                </Chip>
              ) : (
                <Chip tone="sun" dot>
                  No key · local assistant
                </Chip>
              )}
            </div>
          ) : (
            <p className="text-sm text-ink-2">No model assigned. The local assistant answers for this bot.</p>
          )}
        </section>

        <section>
          <h3 className="eyebrow mb-2">Skills</h3>
          {skills.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {skills.map((s) => (
                <li key={s}>
                  <Chip>{s}</Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-2">No skills assigned yet.</p>
          )}
        </section>

        <section>
          <h3 className="eyebrow mb-2.5">Working day</h3>
          <ScheduleBar agent={agent} minute={minute} />
        </section>

        <section>
          <h3 className="eyebrow mb-2">Projects</h3>
          {projects.length ? (
            <ul className="space-y-2">
              {projects.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium">
                    {p.name}
                    {p.leadId === agent.id && <span className="ml-1.5 text-ink-3">· lead</span>}
                  </span>
                  <span className="shrink-0 font-mono text-[12px] text-ink-2">stand-up {fmtMin(p.standupMin)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-2">Not on a project team.</p>
          )}
        </section>

        <div className="flex flex-col gap-2.5">
          <div className="flex gap-2.5">
            <button type="button" className="btn btn-primary flex-1" onClick={onChat}>
              <MessageCircle size={17} aria-hidden="true" />
              Chat with {agent.name}
            </button>
            {/* The owner-CEO alone gets the direct tools console: a dropdown of the registered
                harness tools that runs one immediately, without the approval queue. */}
            {agent.rank === "ceo" && agent.isOwner && <ToolsLauncher agentId={agent.id} />}
          </div>
          <button type="button" className="btn btn-outline" onClick={onConvene} disabled={!conveneAs}>
            <Users size={17} aria-hidden="true" />
            {conveneAs
              ? conveneAs.id === agent.id
                ? "Convene a discussion"
                : `Convene as ${conveneAs.name}`
              : "Meeting convenor unavailable"}
          </button>
          {conveneAs && conveneAs.id !== agent.id && (
            <p className="text-[11px] leading-relaxed text-ink-3">
              The acting view convenes as {conveneAs.name}, not {agent.name}. Switch the acting view to
              change the convenor.
            </p>
          )}
          <button type="button" className="btn btn-outline" onClick={onWalk} disabled={!canWalk}>
            <Users size={17} aria-hidden="true" />
            Invite for an office walk
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className="btn btn-outline" onClick={onLocate}>
              <LocateFixed size={16} aria-hidden="true" />
              Find in office
            </button>
            <Link href={`/agents?agent=${agent.id}`} className="btn btn-outline">
              <SlidersHorizontal size={16} aria-hidden="true" />
              Configure
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- room card ---------- */
