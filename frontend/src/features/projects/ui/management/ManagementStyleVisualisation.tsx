"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { GanttChart } from "@/features/projects/ui/management/GanttChart";
import { KanbanBoard } from "@/features/projects/ui/management/KanbanBoard";
import { ScrumPanel } from "@/features/projects/ui/management/ScrumPanel";
import { Chip } from "@/components/ui";
import { buildGantt, buildKanban, buildScrum, type BoardProject } from "@/features/projects";;
import { MANAGEMENT_STYLE_META } from "@/features/projects";
import { type ManagementStyleKey } from "@/shared/management-style";;
import { SDLC_PHASES } from "@/shared/sdlc";
import { type ProjectDTO } from "../../domain/project-dto";
import { type ManagementWorkspaceProps } from "@/features/projects/ui/management/management-props";
import { ProjectHeader } from "./ManagementProjectHeader";

/**
 The worked-example board for one management style.
 */
export function StyleVisualisation({
  style,
  projects,
  workspace,
  assigneeName,
  example,
}: {
  style: ManagementStyleKey;
  projects: BoardProject[];
  workspace: ManagementWorkspaceProps;
  assigneeName: (id: number | null) => string;
  example: boolean;
}) {
  const meta = MANAGEMENT_STYLE_META[style];
  const projectById = new Map(workspace.projects.map((project) => [project.id, project]));
  const noteFor = (id: number) => projectById.get(id)?.lastScrum ?? null;

  if (meta.visualization === "kanban") {
    const model = buildKanban(projects, meta.wip);
    return (
      <div className="card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-bold">Kanban board</h3>
            <p className="text-[12px] text-ink-2">
              {example ? "Worked example of a WIP-limited flow board." : `Every card in the ${meta.short} portfolio, with the style's WIP limits.`}
            </p>
          </div>
          <Chip tone="sun" dot>
            Pull-based · WIP {meta.wip.in_progress}/{meta.wip.review}
          </Chip>
        </div>
        <KanbanBoard model={model} agents={workspace.agents} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {projects.map((project) => {
        const live = (project as ProjectDTO).id > 0;
        const currentPhase =
          project.phases.find((phase) => phase.status !== "completed")?.phase ?? null;
        return (
          <div key={project.id} className="card p-4 sm:p-5">
            <ProjectHeader
              project={project}
              currentPhase={currentPhase ? SDLC_PHASES.find((phase) => phase.key === currentPhase)?.name : undefined}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
              <span>{project.progress}% delivered</span>
              <span aria-hidden="true">·</span>
              <span>{project.phases.filter((phase) => phase.status === "completed").length} of 7 gates closed</span>
              {live ? (
                <Link href={`/dashboard?project=${project.id}`} className="ml-auto inline-flex items-center gap-1 font-semibold text-mint-800 hover:underline">
                  Open the project board <ArrowUpRight size={11} aria-hidden="true" />
                </Link>
              ) : (
                <span className="ml-auto rounded-full bg-sun-100 px-2 py-0.5 font-semibold text-sun-800">Worked example</span>
              )}
            </div>

            <div className="mt-3 space-y-3">
              {meta.visualization === "scrum" ? (
                <ScrumPanel model={buildScrum(project)} note={noteFor(project.id)} projectCode={project.code} assigneeName={assigneeName} />
              ) : (
                <GanttChart model={buildGantt(project, style)} style={style} projectName={project.name} />
              )}
            </div>
          </div>
        );
      })}

      {meta.visualization === "hybrid" && (
        <div className="card p-4 sm:p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold">Sprint board under the gates</h3>
              <p className="text-[12px] text-ink-2">The delivery engine inside the {meta.short} stage boundaries.</p>
            </div>
            <Chip tone="plum" dot>
              WIP {meta.wip.in_progress}/{meta.wip.review}
            </Chip>
          </div>
          <KanbanBoard model={buildKanban(projects, meta.wip)} agents={workspace.agents} compact />
        </div>
      )}
    </div>
  );
}

/**
 * The same portfolio read through the two operator roles. The CTO lens is about control
 * of the portfolio — what only the C-suite may open or close, and which status requests
 * are outstanding. The IT Management lens is about the work in front of a manager today:
 * blockers, sprints to run, staffing gaps and the shift of stand-ups.
 */
