"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Chip, PageHeader, Progress } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { HEALTH_META, HealthBadge } from "@/features/projects/ui/health-badge";
import { STATUS_META } from "@/features/projects/ui/task-status-meta";
import { dueLabel, fmtDay } from "../domain/project";
import { fmtMin } from "@/features/workspace";
import { priorityLevelLabel } from "@/features/projects";
import { TASK_STATUSES } from "@/shared/model";
import { TASK_STATUS_LABEL } from "../domain/project-dto";
import type { ProjectDetailViewModel } from "./use-project-detail-view";

/**
 The project overview: back link, page header, and the overview card.
 */
export function ProjectDetailOverview({ panel }: { panel: ProjectDetailViewModel }) {
  const { byId, style, lead, project, today } = panel;
  return (
    <>
  <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
    <ArrowLeft size={14} aria-hidden="true" />
    Project dashboard
  </Link>

  <PageHeader
    eyebrow={`Project ${project.code}`}
    title={project.name}
    aside={<HealthBadge health={project.health} />}
  >
    {project.summary}
  </PageHeader>

  <section aria-label="Project overview" className="card mt-6 p-5 sm:p-6">
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
        {project.code}
      </span>
      <Chip tone={project.priorityLevel <= 2 ? "clay" : project.priorityLevel === 3 ? "lake" : "neutral"}>
        {priorityLevelLabel(project.priorityLevel)}
      </Chip>
      {project.kind === "bugfix" && <Chip tone="plum">Bug fix / patch</Chip>}
      <Link
        href={`/management?style=${project.managementStyle}&project=${project.id}`}
        className="rounded-full"
        title={`Open the ${style.name} view for ${project.name}`}
      >
        <Chip tone={style.tone} dot>
          {style.short}
        </Chip>
      </Link>
    </div>

    <div className="mt-5">
      <div className="mb-2 flex items-baseline justify-between gap-3 text-[13px]">
        <p>
          <span className="font-mono text-xl font-semibold tabular-nums">{project.progress}%</span>{" "}
          <span className="text-ink-2">delivered</span>
        </p>
        <p className="text-right text-ink-2">
          Expected by today: <span className="font-mono font-semibold text-ink">{project.expected}%</span>
        </p>
      </div>
      <Progress
        value={project.progress}
        expected={project.expected}
        barClass={HEALTH_META[project.health].bar}
        label={`${project.name} progress`}
      />
    </div>

    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
      {TASK_STATUSES.map((s) => {
        const n = project.tasks.filter((t) => t.status === s).length;
        if (!n) return null;
        return (
          <li key={s} className="flex items-center gap-1.5">
            <span className={`size-2 rounded-full ${STATUS_META[s].bar}`} aria-hidden="true" />
            <span className={s === "blocked" ? "font-semibold text-clay-800" : ""}>
              {n} {TASK_STATUS_LABEL[s].toLowerCase()}
            </span>
          </li>
        );
      })}
    </ul>

    <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 text-sm sm:grid-cols-3 lg:grid-cols-5">
      <div>
        <dt className="text-[12px] text-ink-3">Lead</dt>
        <dd className="mt-1 flex items-center gap-2 font-semibold">
          {lead ? (
            <>
              <BotAvatar agent={lead} size={24} />
              {lead.name}
            </>
          ) : (
            "Unassigned"
          )}
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-3">Team</dt>
        <dd className="mt-1 flex items-center">
          <span className="flex -space-x-1.5">
            {project.memberIds.slice(0, 5).map((id) => {
              const a = byId.get(id);
              return a ? (
                <span key={id} className="rounded-[9px] ring-2 ring-surface" title={`${a.name}, ${a.title}`}>
                  <BotAvatar agent={a} size={24} />
                </span>
              ) : null;
            })}
          </span>
          <span className="ml-2 text-[13px] text-ink-2">{project.memberIds.length} bots</span>
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-3">Deadline</dt>
        <dd className={`mt-1 font-semibold ${project.daysLeft < 0 ? "text-clay-800" : ""}`}>
          {fmtDay(project.dueDate)} <span className="font-normal text-ink-2">· {dueLabel(project.daysLeft)}</span>
        </dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-3">Start</dt>
        <dd className="mt-1 font-semibold">{fmtDay(project.startDate)}</dd>
      </div>
      <div>
        <dt className="text-[12px] text-ink-3">Daily stand-up</dt>
        <dd className="mt-1 font-mono font-semibold">{fmtMin(project.standupMin)}</dd>
      </div>
    </dl>
  </section>
    </>
  );
}
