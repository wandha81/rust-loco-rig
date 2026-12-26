"use client";

import { useMemo } from "react";
import { ShieldCheck, Sparkles, Users } from "lucide-react";
import { HealthBadge } from "@/features/projects/ui/health-badge";
import { ACTING_ROLE_DESCRIPTION, CTO_PRIORITY_MAX, projectLoadByAgent, type ActingRole } from "@/features/projects";
import { fmtMin } from "@/features/workspace";
import { type ProjectDTO } from "../../domain/project-dto";
import { type ManagementWorkspaceProps } from "@/features/projects/ui/management/management-props";

/**
 The acting-role lens: what this role sees and decides across the portfolio.
 */
export function RoleLens({ role, projects, workspace }: { role: ActingRole; projects: ProjectDTO[]; workspace: ManagementWorkspaceProps }) {
  const agentById = useMemo(() => new Map(workspace.agents.map((agent) => [agent.id, agent])), [workspace.agents]);
  const blocked = projects.reduce((sum, project) => sum + project.tasks.filter((task) => task.status === "blocked").length, 0);
  const openRequests = projects.reduce((sum, project) => sum + project.statusRequests.filter((request) => request.status === "open").length, 0);

  if (role === "cto") {
    const executive = projects.filter((project) => project.priorityLevel <= CTO_PRIORITY_MAX);
    const contested = projects.filter((project) => project.health === "at_risk" || project.health === "off_track");
    const closing = projects.filter((project) => project.phaseProgress >= 70);
    return (
      <section className="card mt-5 p-4 sm:p-5" aria-labelledby="role-lens">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-72">
            <p className="eyebrow flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-lake-500" aria-hidden="true" /> CTO lens
            </p>
            <h2 id="role-lens" className="mt-1 font-display text-lg font-bold">Portfolio control</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{ACTING_ROLE_DESCRIPTION.cto}</p>
          </div>
          <div className="grid w-full shrink-0 grid-cols-3 gap-2 sm:w-auto">
            <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
              <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Level 1–2</p>
              <p className="font-display text-lg leading-none font-bold tabular-nums">{executive.length}</p>
            </div>
            <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
              <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Open requests</p>
              <p className="font-display text-lg leading-none font-bold tabular-nums">{openRequests}</p>
            </div>
            <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
              <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Closing</p>
              <p className="font-display text-lg leading-none font-bold tabular-nums">{closing.length}</p>
            </div>
          </div>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="eyebrow">CTO-owned work</p>
            {executive.length ? (
              <ul className="mt-1.5 divide-y divide-line">
                {executive.map((project) => (
                  <li key={project.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-[12px]">
                    <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-2 ring-1 ring-line ring-inset">
                      {project.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{project.name}</span>
                    <span className="text-[11px] text-ink-3">P{project.priorityLevel}</span>
                    <HealthBadge health={project.health} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-[12px] text-ink-3">Nothing sits at priority level 1–2, so management owns the whole board.</p>
            )}
          </div>
          <div>
            <p className="eyebrow">Where the CTO acts</p>
            <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-ink-2">
              <li>· Open or close any project, including levels 1 and 2.</li>
              <li>· File a status request when a phase has not moved ({openRequests} open, {blocked} blocked tasks across the portfolio).</li>
              <li>· Read the style mix: {contested.length ? `${contested.length} project(s) at risk or off track` : "nothing is off track"}.</li>
              <li>· Phase sign-off stays with IT Management; this view shows the gate, not the move.</li>
            </ul>
          </div>
        </div>
      </section>
    );
  }

  const load = projectLoadByAgent(projects);
  const limit = workspace.projectPolicy.maxProjectsPerStaff;
  const overloaded = [...load.entries()].filter(([, count]) => count >= limit);
  const unstaffed = projects.filter((project) => project.memberIds.length === 0);
  const sprintProjects = projects.filter((project) => project.managementStyle === "agile" || project.managementStyle === "hybrid");
  const sprintsToday = sprintProjects.filter((project) => project.sprints.some((sprint) => sprint.status === "active"));
  const standups = [...projects]
    .filter((project) => project.managementStyle === "agile" || project.managementStyle === "hybrid")
    .sort((a, b) => a.standupMin - b.standupMin);

  return (
    <section className="card mt-5 p-4 sm:p-5" aria-labelledby="role-lens">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-72">
          <p className="eyebrow flex items-center gap-1.5">
            <Users size={13} className="text-mint-600" aria-hidden="true" /> IT Management lens
          </p>
          <h2 id="role-lens" className="mt-1 font-display text-lg font-bold">Delivery today</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{ACTING_ROLE_DESCRIPTION.manager}</p>
        </div>
        <div className="grid w-full shrink-0 grid-cols-3 gap-2 sm:w-auto">
          <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
            <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Blocked</p>
            <p className="font-display text-lg leading-none font-bold tabular-nums">{blocked}</p>
          </div>
          <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
            <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Sprints live</p>
            <p className="font-display text-lg leading-none font-bold tabular-nums">{sprintsToday.length}</p>
          </div>
          <div className="rounded-xl border border-line bg-paper px-2.5 py-2">
            <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">At load limit</p>
            <p className="font-display text-lg leading-none font-bold tabular-nums">{overloaded.length}</p>
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <div>
          <p className="eyebrow">Needs a manager today</p>
          {blocked || unstaffed.length ? (
            <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-ink-2">
              {projects
                .filter((project) => project.tasks.some((task) => task.status === "blocked") || project.memberIds.length === 0)
                .slice(0, 4)
                .map((project) => (
                  <li key={project.id} className="flex items-start gap-1.5">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-clay-500" aria-hidden="true" />
                    <span>
                      <span className="font-semibold">{project.code}</span>{" "}
                      {project.memberIds.length === 0
                        ? "has no team assigned."
                        : `${project.tasks.filter((task) => task.status === "blocked").length} blocked task(s).`}
                    </span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[12px] text-ink-3">Nothing is blocked and every project has a team.</p>
          )}
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-ink-3">
            <Sparkles size={11} aria-hidden="true" /> Move phases and staff teams from the project board.
          </p>
        </div>
        <div>
          <p className="eyebrow">Stand-ups to run</p>
          {standups.length ? (
            <ul className="mt-1.5 space-y-1 text-[12px] text-ink-2">
              {standups.slice(0, 5).map((project) => (
                <li key={project.id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{project.name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-3">{fmtMin(project.standupMin)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[12px] text-ink-3">No project runs sprints yet.</p>
          )}
        </div>
        <div>
          <p className="eyebrow">Staffing load</p>
          <ul className="mt-1.5 space-y-1 text-[12px] text-ink-2">
            {overloaded.length ? (
              overloaded.slice(0, 4).map(([id, count]) => (
                <li key={id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{agentById.get(id)?.name ?? "Removed bot"}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-3">
                    {count}/{limit} projects
                  </span>
                </li>
              ))
            ) : (
              <li className="text-ink-3">{limit} projects per bot allowed, nobody at the limit.</li>
            )}
          </ul>
        </div>
      </div>
    </section>
  );
}
