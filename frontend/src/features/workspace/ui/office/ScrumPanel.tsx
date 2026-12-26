"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Chip, LocalTime } from "@/components/ui"; import { BotAvatar } from "@/features/agents/ui/BotAvatar"; import { fmtMin } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO, ScrumNoteDTO } from "@/features/projects";
import { PanelHeader } from "./panel-shared";

export interface ScrumState {
  projectId: number;
  status: "loading" | "ready" | "error";
  note?: ScrumNoteDTO;
  error?: string;
}

export function ScrumNotes({ note, agents }: { note: ScrumNoteDTO; agents: Map<number, AgentRosterDTO> }) {
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-paper p-4">
        <p className="text-[15px] leading-relaxed">{note.summary}</p>
        <p className="mt-2 text-[11px] font-medium text-ink-3">
          {note.source === "model" ? `Summary by ${note.sourceLabel}` : "Summary by the local assistant, from task records"}
          {" · "}
          <LocalTime iso={note.heldAt} mode="datetime" />
        </p>
      </div>
      <ul className="space-y-3">
        {note.entries.map((e) => {
          const a = agents.get(e.agentId);
          return (
            <li key={e.agentId} className="flex gap-3">
              {a && <BotAvatar agent={a} size={32} />}
              <div className="min-w-0 flex-1 text-sm leading-relaxed">
                <p className="font-semibold">{e.name}</p>
                {e.skills && e.skills.length > 0 && <p className="text-[11px] text-ink-3">Skills: {e.skills.join(", ")}</p>}
                {e.done.length > 0 && (
                  <p className="text-ink-2">
                    <span className="font-medium text-mint-800">Done:</span> {e.done.join("; ")}
                  </p>
                )}
                {e.doing.length > 0 && (
                  <p className="text-ink-2">
                    <span className="font-medium text-ink">Next:</span> {e.doing.join("; ")}
                  </p>
                )}
                {e.blockers.length > 0 && (
                  <p className="text-clay-800">
                    <span className="font-semibold">Blocked:</span> {e.blockers.join("; ")}
                  </p>
                )}
                {!e.done.length && !e.doing.length && !e.blockers.length && (
                  <p className="text-ink-3">No tasks on this project right now.</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ScrumPanel({
  project,
  agents,
  state,
  active,
  onEnd,
  onRetry,
  onBack,
}: {
  project: ProjectDTO;
  agents: Map<number, AgentRosterDTO>;
  state: ScrumState | null;
  active: boolean;
  onEnd: () => void;
  onRetry: () => void;
  onBack: () => void;
}) {
  const lead = project.leadId ? agents.get(project.leadId) : undefined;
  return (
    <div className="flex flex-col">
      <PanelHeader onBack={onBack}>
        <p className="eyebrow">Stand-up · {project.code}</p>
        <h2 className="truncate font-display text-lg leading-tight font-bold">{project.name}</h2>
      </PanelHeader>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {active ? (
            <Chip tone="lake" dot>
              In the Scrum room now
            </Chip>
          ) : (
            <Chip tone="neutral">Stand-up ended</Chip>
          )}
          <span className="text-[13px] text-ink-2">
            {project.memberIds.length} bots{lead ? ` · led by ${lead.name}` : ""} · daily at {fmtMin(project.standupMin)}
          </span>
        </div>

        {(!state || state.status === "loading") && (
          <div className="space-y-3" role="status">
            <p className="text-sm text-ink-2">The team is walking over and collecting their updates…</p>
            <div className="h-24 animate-pulse rounded-2xl bg-paper" />
            <div className="h-12 animate-pulse rounded-2xl bg-paper" />
            <div className="h-12 animate-pulse rounded-2xl bg-paper" />
          </div>
        )}

        {state?.status === "error" && (
          <div role="alert" className="rounded-2xl bg-clay-100 p-4 text-sm text-clay-800">
            <p className="font-semibold">{state.error ?? "The stand-up notes could not be saved."}</p>
            <button type="button" className="btn btn-sm btn-outline mt-3" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden="true" />
              Try again
            </button>
          </div>
        )}

        {state?.status === "ready" && state.note && <ScrumNotes note={state.note} agents={agents} />}

        <div className="flex flex-col gap-2.5 pt-1">
          {active && (
            <button type="button" className="btn btn-dark" onClick={onEnd}>
              End stand-up and send everyone back
            </button>
          )}
          <Link href="/dashboard" className="btn btn-outline">
            See {project.name} on the dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}

/* ---------- called discussions, small talks and urgent meetings ---------- */

/**
 * The office panel version of the meeting form. Rules for who may be invited live in
 * `src/lib/hierarchy.ts`; the form itself is shared with the org chart.
 */
