"use client";

import { useState, useMemo } from "react";
import { exampleBoardProject, projectsWithStyle, styleRollup, type BoardProject } from "@/features/projects";;
import { MANAGEMENT_STYLE_META } from "@/features/projects";
import { type ManagementStyleKey } from "@/shared/management-style";;
import { type ActingRole } from "@/features/projects";
import { type ManagementWorkspaceProps } from "@/features/projects/ui/management/management-props";

export interface ManagementDashboardProps {
  workspace: ManagementWorkspaceProps;
  role: ActingRole;
  initialStyle: ManagementStyleKey;
  focusProjectId: number | null;
  /** Today as an ISO day, passed from the server so the projection is reproducible. */
  today: string;
}

export type ManagementDashboardModel = ReturnType<typeof useManagementDashboard>;

/**
 * ManagementDashboard state: active portfolio, style selection and
 * rollups, board projects, and portfolio counters. Extracted verbatim
 * (slice 4al); JSX lives in the dashboard sections.
 */
export function useManagementDashboard({ workspace, role, initialStyle, focusProjectId, today }: ManagementDashboardProps) {
  const active = useMemo(() => workspace.projects.filter((project) => !project.archivedAt), [workspace.projects]);
  const rollups = useMemo(() => styleRollup(active), [active]);
  const [style, setStyle] = useState<ManagementStyleKey>(initialStyle);

  const meta = MANAGEMENT_STYLE_META[style];
  const styleProjects = useMemo(() => {
    const mine = projectsWithStyle(active, style);
    const ordered = [...mine].sort((a, b) => a.priorityLevel - b.priorityLevel || a.dueDate.localeCompare(b.dueDate));
    if (focusProjectId === null) return ordered;
    const focused = ordered.find((project) => project.id === focusProjectId);
    return focused ? [focused, ...ordered.filter((project) => project.id !== focused.id)] : ordered;
  }, [active, style, focusProjectId]);

  const example = styleProjects.length === 0;
  const boardProjects: BoardProject[] = example ? [exampleBoardProject(style)] : styleProjects;

  const agentById = useMemo(() => new Map(workspace.agents.map((agent) => [agent.id, agent])), [workspace.agents]);
  const assigneeName = (id: number | null) => (id === null ? "unassigned" : agentById.get(id)?.name ?? "removed bot");

  const completedGates = active.reduce(
    (sum, project) => sum + project.phases.filter((phase) => phase.status === "completed").length,
    0,
  );
  const blockedTasks = active.reduce((sum, project) => sum + project.tasks.filter((task) => task.status === "blocked").length, 0);
  const atRisk = active.filter((project) => project.health === "at_risk" || project.health === "off_track").length;
  const stylesInUse = rollups.filter((rollup) => rollup.count > 0).length;
  const portfolioProgress = active.length
    ? Math.round(active.reduce((sum, project) => sum + project.progress, 0) / active.length)
    : 0;

  return {
    style, setStyle, active, rollups, meta, styleProjects, example, boardProjects, agentById,
    assigneeName, completedGates, blockedTasks, atRisk, stylesInUse, portfolioProgress,
    workspace, role, today, focusProjectId,
  };
}
