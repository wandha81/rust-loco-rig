"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Chip, PageHeader } from "@/components/ui";
import { ACTING_ROLE_LABEL } from "@/features/projects";
import { Kpi } from "./ManagementKpi";
import { RoleLens } from "./ManagementRoleLens";
import type { ManagementDashboardModel } from "./use-management-dashboard";

/**
 The dashboard header: page title, role lens, and the portfolio KPI row.
 */
export function ManagementDashboardHeader({ panel }: { panel: ManagementDashboardModel }) {
  const { style, active, example, completedGates, blockedTasks, atRisk, stylesInUse, portfolioProgress, workspace, role, today } = panel;
  return (
    <>
    <PageHeader
      eyebrow={`Management dashboard · ${ACTING_ROLE_LABEL[role]}`}
      title={role === "cto" ? "Portfolio control, five ways" : "Delivery, five ways to run it"}
    >
      {role === "cto"
        ? "You own the portfolio and the styles it runs in. The lens below separates the work only you may open or close from the delivery management owns; the style panels show exactly how each project is being governed."
        : "You run delivery. The lens below shows today's blockers, sprints and staffing, and each style panel is the chart you would actually chair the work from."}
    </PageHeader>

    <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
      <Chip tone="lake" dot>
        Viewing as {ACTING_ROLE_LABEL[role]}
      </Chip>
      <span>
        {active.length} active {active.length === 1 ? "project" : "projects"} · {stylesInUse} of 5 styles in use ·{" "}
        {portfolioProgress}% average delivery
      </span>
      <Link href="/dashboard" className="ml-auto inline-flex items-center gap-1 font-semibold text-mint-800 hover:underline">
        Project board <ArrowUpRight size={12} aria-hidden="true" />
      </Link>
    </div>

    <RoleLens role={role} projects={active} workspace={workspace} />

    <section aria-label="Portfolio summary" className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Kpi label="Active portfolio" value={`${active.length}`} hint={`${completedGates} of ${active.length * 7} stage gates closed`} />
      <Kpi label="Needs attention" value={`${atRisk}`} hint={atRisk ? "At risk or off track — open the style view to see where." : "Nothing needs attention."} tone={atRisk ? "text-clay-800" : "text-ink"} />
      <Kpi label="Blocked tasks" value={`${blockedTasks}`} hint={blockedTasks ? "Blocked cards stay visible on every board." : "Nothing is blocked."} tone={blockedTasks ? "text-clay-800" : "text-ink"} />
      <Kpi label="Styles in use" value={`${stylesInUse}/5`} hint="Every style below has a worked example even before a project uses it." />
    </section>
    </>
  );
}
