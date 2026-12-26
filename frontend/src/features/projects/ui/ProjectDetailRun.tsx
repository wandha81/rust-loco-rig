"use client";

import DelegationCockpit from "@/features/delegation/ui/DelegationCockpit";
import ProjectLifecyclePanel from "@/features/projects/ui/ProjectLifecyclePanel";
import type { ProjectDetailViewModel } from "./use-project-detail-view";

/**
 The delegation run: the execution cockpit and the lifecycle panel.
 */
export function ProjectDetailRun({ panel }: { panel: ProjectDetailViewModel }) {
  const { project, projects, agents, role, actor, today, maxProjectsPerStaff, verificationLink, verificationSnapshot, verificationConfigured, verificationRasqHref, phaseGatesEnabled, gateAuthenticated, gateCanDecide, gateRiskAcceptanceEnabled, cockpit } = panel;
  return (
    <>
  <DelegationCockpit cockpit={cockpit} project={project} />

  <div className="mt-6">
    <ProjectLifecyclePanel
      project={project}
      projects={projects}
      agents={agents}
      role={role}
      maxProjectsPerStaff={maxProjectsPerStaff}
      actor={actor}
      today={today}
      verificationLink={verificationLink}
      verificationSnapshot={verificationSnapshot}
      verificationConfigured={verificationConfigured}
      verificationRasqHref={verificationRasqHref}
      phaseGatesEnabled={phaseGatesEnabled}
      gateAuthenticated={gateAuthenticated}
      gateCanDecide={gateCanDecide}
      gateRiskAcceptanceEnabled={gateRiskAcceptanceEnabled}
    />
  </div>
    </>
  );
}
