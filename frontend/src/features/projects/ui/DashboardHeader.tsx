"use client";

import { PageHeader, Progress } from "@/components/ui";
import { NewProjectForm, ProjectRoleBar } from "@/features/projects/ui/ProjectAdmin";
import type { DashboardViewModel } from "./use-dashboard-view";

/**
 The dashboard header: page title and the project-form/role cards.
 */
export function DashboardHeader({ panel }: { panel: DashboardViewModel }) {
  const { agents, blocked, role, workflows } = panel;
  return (
    <>
    <PageHeader eyebrow="Portfolio" title="Project dashboard">
      Every project carries the full seven-phase SDLC lifecycle. Progress is the share of story points delivered; health is
      worked out from that progress, the time left and anything blocked, so it changes as soon as a task does.
    </PageHeader>

    <div className="mt-8 grid gap-4 lg:grid-cols-2">
      <ProjectRoleBar role={role} />
      <NewProjectForm role={role} agents={agents} workflows={workflows} />
    </div>
    </>
  );
}
