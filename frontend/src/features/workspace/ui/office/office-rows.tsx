"use client";

import { ChevronRight, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Chip, Progress } from "@/components/ui"; import { BotAvatar } from "@/features/agents/ui/BotAvatar"; import { ACTIVITY_META } from "@/features/workspace/ui/activity-meta"; import { HEALTH_META, HealthBadge } from "@/features/projects/ui/health-badge";
import { dueLabel } from "@/features/projects";
import { OFFICE_OBJECT_HREF_LABELS, type OfficeObjectHref } from "@/features/workspace";
import type { Activity } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";
import type { ProjectDTO } from "@/features/projects";

export function ActionRow({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition-colors hover:border-mint-500 hover:bg-mint-50"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-mint-100 text-mint-800">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-[13px] text-ink-2">{sub}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-3 group-hover:text-ink" aria-hidden="true" />
    </button>
  );
}

export function AgentRow({ agent, activity, onClick }: { agent: AgentRosterDTO; activity: Activity | undefined; onClick: () => void }) {
  const meta = activity ? ACTIVITY_META[activity.kind] : null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-paper"
    >
      <BotAvatar agent={agent} size={34} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <span className="truncate">{agent.name}</span>
          {agent.isOwner && <span className="rounded bg-[#f3e7c4] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#6b5210]">YOU</span>}
        </span>
        <span className="block truncate text-[12px] text-ink-3">{agent.title}</span>
      </span>
      {meta ? (
        <Chip tone={meta.tone} dot>
          {meta.short}
        </Chip>
      ) : (
        <span className="h-6 w-20 animate-pulse rounded-full bg-paper" aria-hidden="true" />
      )}
    </button>
  );
}

export function ProjectMini({ project, onScrum }: { project: ProjectDTO; onScrum: (id: number) => void }) {
  return (
    <li className="rounded-2xl border border-line p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[15px] font-semibold">
          <span className="mr-2 font-mono text-[11px] font-medium text-ink-3">{project.code}</span>
          {project.name}
        </p>
        <HealthBadge health={project.health} />
      </div>
      <div className="mt-3">
        <Progress value={project.progress} expected={project.expected} barClass={HEALTH_META[project.health].bar} label={`${project.name} progress`} />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <p className="text-[12px] text-ink-2">
          <span className="font-mono font-semibold text-ink">{project.progress}%</span> delivered · {dueLabel(project.daysLeft)}
        </p>
        <button type="button" className="btn btn-sm btn-outline" onClick={() => onScrum(project.id)}>
          <Users size={14} aria-hidden="true" />
          Call stand-up
        </button>
      </div>
    </li>
  );
}

export function ScreenShortcut({ hrefs, onOpen }: { hrefs: OfficeObjectHref[]; onOpen: (href: OfficeObjectHref) => void }) {
  const many = hrefs.length > 1;
  return (
    <section>
      <h3 className="eyebrow mb-1.5">Dashboard screen{many ? "s" : ""}</h3>
      <ul className="space-y-2">
        {hrefs.map((href) => (
          <li key={href}>
            <button type="button" className="btn btn-outline w-full" onClick={() => onOpen(href)}>
              Open {OFFICE_OBJECT_HREF_LABELS[href]}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
        The same shortcut as clicking the screen in the 3D office. Point it at another page from the floor-plan editor.
      </p>
    </section>
  );
}
