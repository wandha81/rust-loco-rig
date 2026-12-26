"use client";

import Link from "next/link";
import { HEALTH_META, HealthBadge } from "@/features/projects/ui/health-badge";
import { MANAGEMENT_STYLE_LABEL } from "@/shared/management-style";;
import { rankLabel, RANKS } from "@/shared/rank";;
import { AUDIENCE_RANKS, visibleContexts } from "@/features/knowledge";
import { fmtMin } from "@/features/workspace";
import { sprintHistory } from "@/features/projects";
import { formatMoneyCompact } from "@/features/finance";
import { fmtDay } from "@/features/projects";
import type { VisitorDTO } from "../../domain/visitor";
import type { MeetingDTO } from "@/features/meetings";
import type { GuideWorkspaceProps } from "@/features/workspace/ui/guide/guide-props";
import { Section } from "./guide-shared";

export interface GuideLiveSectionProps {
  workspace: GuideWorkspaceProps;
  meetings: MeetingDTO[];
  visitors: VisitorDTO[];
  inbox: { agentName: string; unread: number; total: number } | null;
  liveProjects: GuideWorkspaceProps["projects"];
  definedSkills: number;
  assignments: number;
  recordedSprints: number;
  closedSprints: number;
  onSite: number;
  budgetTotal: number;
  ledgerTotal: number;
  revenueTotal: number;
  sharedSections: string[];
}

export function GuideLiveSection({ workspace, meetings, visitors, inbox, liveProjects, definedSkills, assignments, recordedSprints, closedSprints, onSite, budgetTotal, ledgerTotal, revenueTotal, sharedSections }: GuideLiveSectionProps) {
  return (
    <Section id="live" eyebrow="Live records" title="The workspace as it stands today">
      <p>
        Everything below is read from the workspace database when this page loads, so the guide reports the real
        simulation rather than a screenshot of it. Change a skill, a context document or a project and the numbers
        here move with it.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Bots on the roster</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{workspace.agents.length}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            {RANKS.filter((rank) => workspace.agents.some((agent) => agent.rank === rank)).length} rungs filled
          </p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Skills defined</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">
            {definedSkills}/{workspace.skills.length}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-3">{assignments} assignments across the roster</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Shared context</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{sharedSections.length}/3</p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            {sharedSections.length ? sharedSections.join(", ") : "notes only"}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Rank documents</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{workspace.contexts.length}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            {workspace.contexts.filter((context) => context.audience === "staff").length} reach every rank
          </p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Live projects</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{liveProjects.length}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{workspace.projects.length - liveProjects.length} archived</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Sprints recorded</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{recordedSprints}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{closedSprints} closed, the rest live</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Meetings logged</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{meetings.length}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">latest {meetings[0] ? fmtDay(meetings[0].createdAt.slice(0, 10)) : "—"}</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Inbox unread</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{inbox ? inbox.unread : "—"}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            {inbox ? `${inbox.total} rows for ${inbox.agentName}` : "no inbox selected"}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Budgeted</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{formatMoneyCompact(budgetTotal)}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{workspace.budgets.length} of {liveProjects.length} projects funded</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Cost ledger</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{formatMoneyCompact(ledgerTotal)}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{workspace.financeEntries.length} appended rows</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Revenue ledger</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{formatMoneyCompact(revenueTotal)}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{workspace.revenueEntries.length} appended rows</p>
        </div>
        <div className="rounded-xl border border-line bg-paper px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wide uppercase text-ink-3">Visitors on site</p>
          <p className="font-display text-xl leading-none font-bold tabular-nums">{onSite}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">{visitors.length} recent check-ins</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-left text-[12px]">
          <caption className="sr-only">Live project portfolio</caption>
          <thead>
            <tr className="text-[10px] tracking-wide uppercase text-ink-3">
              <th scope="col" className="py-1.5 pr-3 font-semibold">Project</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Style</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Phase</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-semibold">Progress</th>
              <th scope="col" className="py-1.5 pr-3 font-semibold">Health</th>
              <th scope="col" className="py-1.5 font-semibold">Sprint record</th>
            </tr>
          </thead>
          <tbody>
            {liveProjects.map((project) => {
              const history = sprintHistory(project.sprints);
              const phase = project.phases.find((entry) => entry.status !== "completed");
              return (
                <tr key={project.id} className="border-t border-line align-top">
                  <th scope="row" className="py-1.5 pr-3 text-left font-semibold">
                    <Link href={`/management?style=${project.managementStyle}&project=${project.id}`} className="hover:underline">
                      {project.code}
                    </Link>
                    <span className="block truncate font-normal text-ink-3">{project.name}</span>
                  </th>
                  <td className="py-1.5 pr-3 text-ink-2">{MANAGEMENT_STYLE_LABEL[project.managementStyle]}</td>
                  <td className="py-1.5 pr-3 text-ink-2">{phase ? phase.name : "All phases complete"}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{project.progress}%</td>
                  <td className="py-1.5 pr-3">
                    <HealthBadge health={project.health} />
                  </td>
                  <td className="py-1.5 text-ink-2">
                    {history.recorded
                      ? `${history.closed.length} closed · ${history.velocity ?? "—"} pts avg`
                      : "not recorded yet"}
                  </td>
                </tr>
              );
            })}
            {liveProjects.length === 0 && (
              <tr>
                <td colSpan={6} className="py-2 text-ink-3">
                  The board is empty. Open a project to see this table fill in.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">Who may read what</p>
          <ul className="mt-1.5 space-y-0.5 text-[12px]">
            {AUDIENCE_RANKS.map((rank) => (
              <li key={rank} className="flex items-baseline justify-between gap-2">
                <span>{rankLabel(rank)}</span>
                <span className="font-mono text-[11px] text-ink-3">
                  {visibleContexts(workspace.contexts, rank).length}/{workspace.contexts.length} documents
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-paper p-3">
          <p className="text-[12px] font-semibold text-ink">Next stand-ups</p>
          <ul className="mt-1.5 space-y-0.5 text-[12px]">
            {[...liveProjects]
              .sort((a, b) => a.standupMin - b.standupMin)
              .slice(0, 5)
              .map((project) => (
                <li key={project.id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{project.name}</span>
                  <span className="shrink-0 font-mono text-[11px] text-ink-3">{fmtMin(project.standupMin)}</span>
                </li>
              ))}
            {liveProjects.length === 0 && <li className="text-ink-3">No project is running a stand-up.</li>}
          </ul>
        </div>
      </div>
    </Section>
  );
}
