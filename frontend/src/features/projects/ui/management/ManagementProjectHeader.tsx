"use client";

import { HealthBadge } from "@/features/projects/ui/health-badge";
import { type BoardProject } from "@/features/projects";;
import { dueLabel, fmtDay } from "../../domain/project";

/**
 One board project's header row.
 */
export function ProjectHeader({ project, currentPhase }: { project: BoardProject; currentPhase?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
            {project.code}
          </span>
          <h3 className="font-display text-[16px] leading-tight font-bold">{project.name}</h3>
          {project.health && <HealthBadge health={project.health} />}
        </div>
        <p className="mt-1 line-clamp-2 max-w-[70ch] text-[12px] leading-relaxed text-ink-2">{project.summary}</p>
      </div>
      <div className="shrink-0 text-right text-[11px] text-ink-3">
        <p>
          Due {fmtDay(project.dueDate)}
          {typeof project.daysLeft === "number" ? ` · ${dueLabel(project.daysLeft)}` : ""}
        </p>
        <p className="mt-0.5">{currentPhase ? `Now: ${currentPhase}` : "All seven phases complete"}</p>
      </div>
    </div>
  );
}

/** The visualisation the selected style prescribes, for one project (or the example). */
