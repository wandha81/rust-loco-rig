"use client";

import Link from "next/link";
import { Archive, ChevronRight, Trash2, Users } from "lucide-react";
import { Chip, Progress } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { HEALTH_META, HealthBadge } from "@/features/projects/ui/health-badge";
import { STATUS_META } from "@/features/projects/ui/task-status-meta";
import { LifecycleStrip } from "@/features/projects/ui/ProjectLifecyclePanel";
import { dueLabel, fmtDay } from "../domain/project";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import { fmtMin } from "@/features/workspace";
import { canManageProject, priorityLevelLabel } from "@/features/projects";
import { TASK_STATUSES, PROVIDER_LABEL } from "@/shared/model";
import { type AgentRosterDTO } from "@/features/agents";
import { TASK_STATUS_LABEL } from "../domain/project-dto";
import { Kpi } from "./DashboardKpi";
import type { DashboardViewModel } from "./use-dashboard-view";

/**
 The portfolio body: empty state, summary KPIs, projects board, and the workload/models/policy aside.
 */
export function DashboardMain({ panel }: { panel: DashboardViewModel }) {
  const { projectBusy, projectMessage, projects, agents, models, projectPolicy, runStandup, standupBusy, standupError, modelReady, byId, active, allTasks, totalPoints, donePoints, portfolio, onTrack, atRisk, offTrack, blocked, blockedProjects, completedPhases, totalPhases, workload, modelMix, removeProject, workspace, role } = panel;
  return (
    <>
    {active.length === 0 ? (
      <div className="card mt-8 p-8 text-center">
        <h2 className="font-display text-xl font-bold">No projects on the board</h2>
        <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-ink-2">
          {workspace.enterpriseMode === "clean"
            ? "Your clean enterprise is ready for Day Zero. Create your first project above; the workspace will initialize its seven SDLC phases without demo backfills."
            : "Open a project above and it will be planned across all seven SDLC phases, staffed, reviewed and reported here."}
        </p>
        {workspace.enterpriseMode === "clean" && <Link href="/agents" className="btn btn-outline mt-4">Enterprise lifecycle settings</Link>}
      </div>
    ) : (
      <>
        <section aria-label="Portfolio summary" className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Kpi label="Portfolio progress" value={`${portfolio}%`}>
            <Progress value={portfolio} label="Portfolio progress" />
            <p className="mt-2">
              {donePoints} of {totalPoints} points delivered
            </p>
          </Kpi>
          <Kpi label="Projects on track" value={`${onTrack} of ${active.length}`}>
            {atRisk + offTrack === 0 ? (
              "Nothing needs attention."
            ) : (
              <span className="flex flex-wrap gap-1.5">
                {atRisk > 0 && <Chip tone="sun" dot>{atRisk} at risk</Chip>}
                {offTrack > 0 && <Chip tone="clay" dot>{offTrack} off track</Chip>}
              </span>
            )}
          </Kpi>
          <Kpi label="SDLC phases complete" value={`${completedPhases} of ${totalPhases}`}>
            {`${allTasks.length} tasks across ${active.length} ${active.length === 1 ? "project" : "projects"} · ${blocked} blocked`}
          </Kpi>
          <Kpi label="Blocked tasks" value={String(blocked)} tone={blocked ? "text-clay-800" : "text-ink"}>
            {blocked ? `Across ${blockedProjects} ${blockedProjects === 1 ? "project" : "projects"}. Unblock these first.` : "Nothing is blocked."}
          </Kpi>
        </section>

        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-label="Projects" className="space-y-4">
            {active.map((p) => {
              const lead = p.leadId ? byId.get(p.leadId) : undefined;
              const canRemove = canManageProject(role, p);
              return (
                <article key={p.id} className="card p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-2 ring-1 ring-line ring-inset">{p.code}</span>
                        <Chip tone={p.priorityLevel <= 2 ? "clay" : p.priorityLevel === 3 ? "lake" : "neutral"}>{priorityLevelLabel(p.priorityLevel)}</Chip>
                        {p.kind === "bugfix" && <Chip tone="plum">Bug fix / patch</Chip>}
                        <Link
                          href={`/management?style=${p.managementStyle}&project=${p.id}`}
                          className="rounded-full"
                          title={`Open the ${MANAGEMENT_STYLE_META[p.managementStyle].name} view for ${p.name}`}
                        >
                          <Chip tone={MANAGEMENT_STYLE_META[p.managementStyle].tone} dot>
                            {MANAGEMENT_STYLE_META[p.managementStyle].short}
                          </Chip>
                        </Link>
                      </div>
                      <h2 className="mt-2 font-display text-[22px] leading-tight font-bold tracking-tight">{p.name}</h2>
                      <p className="mt-1 max-w-[62ch] text-sm leading-relaxed text-ink-2">{p.summary}</p>
                    </div>
                    <HealthBadge health={p.health} />
                  </div>

                  <div className="mt-4">
                    <LifecycleStrip project={p} />
                  </div>

                  <div className="mt-5">
                    <div className="mb-2 flex items-baseline justify-between gap-3 text-[13px]">
                      <p>
                        <span className="font-mono text-xl font-semibold tabular-nums">{p.progress}%</span>{" "}
                        <span className="text-ink-2">delivered</span>
                      </p>
                      <p className="text-right text-ink-2">
                        Expected by today: <span className="font-mono font-semibold text-ink">{p.expected}%</span>
                      </p>
                    </div>
                    <Progress value={p.progress} expected={p.expected} barClass={HEALTH_META[p.health].bar} label={`${p.name} progress`} />
                  </div>

                  <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
                    {TASK_STATUSES.map((s) => {
                      const n = p.tasks.filter((t) => t.status === s).length;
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

                  <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 text-sm sm:grid-cols-4">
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
                          {p.memberIds.slice(0, 5).map((id) => {
                            const a = byId.get(id);
                            return a ? (
                              <span key={id} className="rounded-[9px] ring-2 ring-surface" title={`${a.name}, ${a.title}`}>
                                <BotAvatar agent={a} size={24} />
                              </span>
                            ) : null;
                          })}
                        </span>
                        <span className="ml-2 text-[13px] text-ink-2">{p.memberIds.length} bots</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] text-ink-3">Deadline</dt>
                      <dd className={`mt-1 font-semibold ${p.daysLeft < 0 ? "text-clay-800" : ""}`}>
                        {fmtDay(p.dueDate)} <span className="font-normal text-ink-2">· {dueLabel(p.daysLeft)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] text-ink-3">Daily stand-up</dt>
                      <dd className="mt-1 font-mono font-semibold">{fmtMin(p.standupMin)}</dd>
                    </div>
                  </dl>

                  <div className="mt-5 flex flex-wrap gap-2.5">
                    <Link href={`/project/${p.id}`} className="btn btn-outline">
                      Lifecycle, team and tasks
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                    <button type="button" className="btn btn-ghost" disabled={standupBusy === p.id} onClick={() => void runStandup(p.id)}>
                      <Users size={16} aria-hidden="true" />
                      {standupBusy === p.id ? "Collecting updates…" : "Run a stand-up"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={projectBusy === p.id}
                      aria-label={`Remove ${p.name} from the board`}
                      title={canRemove.ok ? "Remove and archive this project" : canRemove.error}
                      onClick={() => void removeProject(p)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      {projectBusy === p.id ? "Removing…" : "Remove"}
                    </button>
                  </div>
                  {standupError?.id === p.id && (
                    <p role="alert" className="error-text">
                      {standupError.message}
                    </p>
                  )}
                  {projectMessage?.id === p.id && (
                    <p role={projectMessage.tone === "error" ? "alert" : "status"} className={`mt-2 text-[13px] font-medium ${projectMessage.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
                      {projectMessage.text}
                    </p>
                  )}

                </article>
              );
            })}
          </section>

          <aside className="space-y-4">
            <section className="card p-5" aria-labelledby="workload">
              <h2 id="workload" className="font-display text-lg font-bold">
                Open work by bot
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">Tasks not yet done, per assignee. A bot carries at most {projectPolicy.maxProjectsPerStaff} projects.</p>
              {workload.rows.length === 0 ? (
                <p className="mt-4 text-sm text-ink-2">Every task is done.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {workload.rows.map(({ agent, open: n }: { agent: AgentRosterDTO; open: number }) => (
                    <li key={agent.id} className="flex items-center gap-3">
                      <BotAvatar agent={agent} size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="truncate font-semibold">{agent.name}</span>
                          <span className="font-mono text-ink-2">{n}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-line">
                          <div className="h-full rounded-full bg-mint-500" style={{ width: `${(n / workload.max) * 100}%` }} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card p-5" aria-labelledby="models">
              <h2 id="models" className="font-display text-lg font-bold">
                Models at work
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">Which AI model each bot is running on.</p>
              {modelMix.length === 0 ? (
                <p className="mt-4 text-sm text-ink-2">No bot has a model assigned yet.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {modelMix.map(({ model, bots }) => (
                    <li key={model.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{model.label}</p>
                        <p className="text-[12px] text-ink-3">
                          {PROVIDER_LABEL[model.provider]} · {modelReady(model) ? "connected" : "local assistant"}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[13px] text-ink-2">
                        {bots} {bots === 1 ? "bot" : "bots"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/agents" className="btn btn-outline mt-5 w-full">
                Assign models and skills
              </Link>
            </section>

            <section className="card p-5" aria-labelledby="policy">
              <h2 id="policy" className="flex items-center gap-2 font-display text-lg font-bold">
                <Archive size={17} className="text-ink-3" aria-hidden="true" />
                Project policy
              </h2>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-ink-2">
                <li>CTO opens and removes any project, including priority level 1–2.</li>
                <li>Manager, GM and VP open or remove level 3–5 or a bug fix / patch.</li>
                <li>Managers staff projects; a bot carries {projectPolicy.maxProjectsPerStaff} at most.</li>
                <li>Managers move the SDLC status; the CTO asks them to.</li>
              </ul>
              <Link href="/agents" className="btn btn-outline mt-4 w-full">
                Change the limit in CEO settings
              </Link>
            </section>
          </aside>
        </div>
      </>
    )}
    </>
  );
}
