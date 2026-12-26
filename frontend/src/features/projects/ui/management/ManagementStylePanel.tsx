"use client";

import { CircleCheck, ShieldCheck, Sprout } from "lucide-react";
import { Chip, Progress } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { HealthBadge } from "@/features/projects/ui/health-badge";
import { projectRisk } from "@/features/delivery";;
import { stageForPhase, stagesCoverAllPhases } from "@/features/projects";;
import { PHASE_STATUS_LABEL, SDLC_PHASES } from "@/shared/sdlc";
import { StageChain } from "./ManagementStageChain";
import { StyleVisualisation } from "./ManagementStyleVisualisation";
import ProjectionPanel from "@/features/delivery/ui/ProjectionPanel";
import { ProjectionHeader, ProjectionLegend, ProjectionNoData } from "@/features/delivery/ui/ProjectionPanel";
import type { ManagementDashboardModel } from "./use-management-dashboard";

/**
 The selected style's panel: explainer, worked visualisation, projections, and projects.
 */
export function ManagementStylePanel({ panel }: { panel: ManagementDashboardModel }) {
  const { style, meta, styleProjects, example, boardProjects, agentById, assigneeName, workspace, role, today } = panel;
  return (
  <div id="style-panel" role="tabpanel" aria-label={`${meta.name} view`} className="mt-5 space-y-5">
    {/* Style explainer — this is the worked example of the style itself. */}
    <section className="card p-4 sm:p-5" aria-labelledby="style-explain">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <p className="eyebrow">Style guide</p>
          <h2 id="style-explain" className="mt-1 font-display text-xl font-bold tracking-tight">
            {meta.name}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{meta.summary}</p>
          <p className="mt-2 text-[12px] leading-relaxed text-ink-2">
            <span className="font-semibold text-ink">Optimises:</span> {meta.optimizes} <span className="font-semibold text-ink">Gate owner:</span>{" "}
            {meta.governance}.
          </p>
        </div>
        <div className="w-full max-w-xs shrink-0 rounded-xl border border-line bg-paper p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold">
            <Sprout size={13} className="text-mint-700" aria-hidden="true" /> Worked example
          </p>
          <p className="mt-1 text-[13px] leading-snug font-semibold">{meta.example.name}</p>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{meta.example.summary}</p>
          <p className="mt-2 text-[11px] text-ink-3">
            {meta.stages.length} stages · {meta.cadence}
          </p>
          <p className="mt-1 text-[11px] font-semibold text-mint-800">
            {stagesCoverAllPhases(style) ? "Covers all seven SDLC phases" : "Stage plan incomplete"}
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
        <div>
          <p className="eyebrow">Stages over the same seven SDLC phases</p>
          <div className="mt-2">
            <StageChain style={style} />
          </div>
          <div className="mt-3 space-y-1.5">
            {meta.stages.map((stage, index) => {
              const reference = boardProjects[0];
              const statuses = stage.phases.map(
                (key) => reference.phases.find((phase) => phase.phase === key)?.status ?? "pending",
              );
              return (
                <div key={stage.name} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                  <span className="w-4 shrink-0 font-mono text-[10px] text-ink-3">{index + 1}</span>
                  <span className="min-w-0 flex-1 font-semibold">{stage.name}</span>
                  {stage.phases.map((key) => (
                    <span key={key} className="rounded-full bg-paper px-1.5 py-0.5 text-[10px] text-ink-2 ring-1 ring-line ring-inset">
                      {SDLC_PHASES.find((phase) => phase.key === key)?.name}
                    </span>
                  ))}
                  <Chip tone={statuses.every((status) => status === "completed") ? "mint" : "neutral"}>
                    {statuses.every((status) => status === "completed") ? "Gate closed" : PHASE_STATUS_LABEL[statuses[0]]}
                  </Chip>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="eyebrow">Ceremonies</p>
            <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-ink-2">
              {meta.ceremonies.map((ceremony) => (
                <li key={ceremony} className="flex items-start gap-1.5">
                  <CircleCheck size={12} className="mt-1 shrink-0 text-mint-600" aria-hidden="true" />
                  {ceremony}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="eyebrow">Artifacts</p>
            <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-ink-2">
              {meta.artifacts.map((artifact) => (
                <li key={artifact} className="flex items-start gap-1.5">
                  <ShieldCheck size={12} className="mt-1 shrink-0 text-lake-500" aria-hidden="true" />
                  {artifact}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>

    {example && (
      <p className="rounded-xl border border-line bg-sun-100/60 px-3 py-2 text-[12px] leading-relaxed text-sun-800">
        No live project runs {meta.name} yet, so the board below shows the worked example. Open a project from the project
        board and pick this style to see your own data here.
      </p>
    )}

    <StyleVisualisation style={style} projects={boardProjects} workspace={workspace} assigneeName={assigneeName} example={example} />

    {/* Per-style portfolio rows, so management sees who is running the style. */}
    {styleProjects.length > 0 && (
      <section className="card p-4 sm:p-5" aria-labelledby="projection-projects">
        <ProjectionHeader count={styleProjects.length} />
        <div className="mt-1.5">
          <ProjectionLegend />
        </div>
        {!styleProjects.some((project) => projectRisk(project, today).kind === "projected") && <ProjectionNoData />}
        <div className="mt-3 space-y-2.5">
          {styleProjects.map((project) => (
            <ProjectionPanel key={project.id} project={project} today={today} />
          ))}
        </div>
      </section>
    )}

    {styleProjects.length > 0 && (
      <section className="card p-4 sm:p-5" aria-labelledby="style-projects">
        <h2 id="style-projects" className="font-display text-lg font-bold">
          {meta.name} projects
        </h2>
        <ul className="mt-3 divide-y divide-line">
          {styleProjects.map((project) => {
            const lead = project.leadId ? agentById.get(project.leadId) : undefined;
            const current = project.phases.find((phase) => phase.status !== "completed");
            return (
              <li key={project.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
                  {project.code}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold">{project.name}</span>
                  <span className="block truncate text-[11px] text-ink-3">
                    {current ? `${current.name} · ${stageForPhase(style, current.phase).name}` : "All phases complete"} ·{" "}
                    {project.tasks.length} tasks
                  </span>
                </span>
                {lead && (
                  <span className="flex items-center gap-1.5 text-[11px] text-ink-2">
                    <BotAvatar agent={lead} size={20} /> {lead.name}
                  </span>
                )}
                <span className="w-24">
                  <Progress value={project.progress} label={`${project.name} progress`} />
                </span>
                <span className="w-9 text-right font-mono text-[12px] font-semibold tabular-nums">{project.progress}%</span>
                <HealthBadge health={project.health} />
              </li>
            );
          })}
        </ul>
      </section>
    )}
  </div>
  );
}
