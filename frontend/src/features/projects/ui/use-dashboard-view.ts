"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { archiveProject } from "@/features/projects/server/actions";
import { useStandup } from "@/features/projects/ui/useStandup";
import { canManageProject, type ActingRole } from "@/features/projects";
import { type WorkflowDTO } from "@/features/workflows";
import { type DashboardWorkspaceProps } from "@/features/projects/ui/dashboard-props";
import { type ModelDTO, type TaskStatus } from "@/shared/model";
import { type ProjectDTO } from "../domain/project-dto";

export interface DashboardViewProps {
  workspace: DashboardWorkspaceProps;
  role: ActingRole;
  workflows: WorkflowDTO[];
}

export type DashboardViewModel = ReturnType<typeof useDashboardView>;

/**
 * DashboardView state: portfolio derivations, workload/model mixes, and
 * the archive/restore action. Extracted verbatim (slice 4as); JSX lives
 * in the dashboard sections.
 */
export function useDashboardView({ workspace, role, workflows }: DashboardViewProps) {
  const { projects, agents, models, connections, projectPolicy } = workspace;
  // A model is usable when its selected numeric slot is set; slot names stay server-side.
  const modelReady = (model: Pick<ModelDTO, "provider" | "keySlotIndex">) => {
    const slots = workspace.requestOptions.keySlots[model.provider] ?? [];
    if (model.keySlotIndex !== null) return Boolean(slots[model.keySlotIndex]);
    return connections[model.provider];
  };
  const router = useRouter();
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const active = useMemo(() => projects.filter((project) => !project.archivedAt), [projects]);
  const archived = useMemo(() => projects.filter((project) => project.archivedAt), [projects]);
  const [projectBusy, setProjectBusy] = useState<number | null>(null);
  const [projectMessage, setProjectMessage] = useState<{ id: number; tone: "ok" | "error"; text: string } | null>(null);
  const { runStandup, standupBusy, standupError } = useStandup();

  const allTasks = active.flatMap((p) => p.tasks);
  const totalPoints = allTasks.reduce((s, t) => s + t.points, 0);
  const donePoints = allTasks.reduce((s, t) => s + (t.status === "done" ? t.points : 0), 0);
  const portfolio = totalPoints ? Math.round((donePoints / totalPoints) * 100) : 0;
  const count = (status: TaskStatus) => allTasks.filter((t) => t.status === status).length;
  const onTrack = active.filter((p) => p.health === "on_track" || p.health === "done").length;
  const atRisk = active.filter((p) => p.health === "at_risk").length;
  const offTrack = active.filter((p) => p.health === "off_track").length;
  const blocked = count("blocked");
  const blockedProjects = active.filter((p) => p.tasks.some((t) => t.status === "blocked")).length;
  const completedPhases = active.reduce((sum, p) => sum + p.phases.filter((phase) => phase.status === "completed").length, 0);
  const totalPhases = active.length * 7;

  const workload = useMemo(() => {
    const rows = agents
      .map((a) => ({ agent: a, open: allTasks.filter((t) => t.assigneeId === a.id && t.status !== "done").length }))
      .filter((r) => r.open > 0)
      .sort((a, b) => b.open - a.open);
    const max = Math.max(1, ...rows.map((r) => r.open));
    return { rows: rows.slice(0, 8), max };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, projects]);

  const modelMix = models
    .map((m) => ({ model: m, bots: agents.filter((a) => a.modelId === m.id).length }))
    .filter((r) => r.bots > 0)
    .sort((a, b) => b.bots - a.bots);

  async function removeProject(project: ProjectDTO, restore = false) {
    const rule = canManageProject(role, project);
    if (!rule.ok) {
      setProjectMessage({ id: project.id, tone: "error", text: rule.error ?? "This view cannot remove the project." });
      return;
    }
    if (!restore && !window.confirm(`Remove ${project.name} from the board? It is archived with its full history, not deleted.`)) return;
    setProjectBusy(project.id);
    setProjectMessage(null);
    try {
      const res = await archiveProject(project.id, restore);
      if (!res.ok) setProjectMessage({ id: project.id, tone: "error", text: res.error });
      else {
        setProjectMessage({
          id: project.id,
          tone: "ok",
          text: restore ? `${project.name} is back on the board.` : `${project.name} was archived with its history.`,
        });
        router.refresh();
      }
    } catch {
      setProjectMessage({ id: project.id, tone: "error", text: "The project could not be updated. Check your connection and try again." });
    } finally {
      setProjectBusy(null);
    }
  }

  return {
    projectBusy, setProjectBusy, projectMessage, setProjectMessage, projects, agents, models,
    connections, projectPolicy, runStandup, standupBusy, standupError, modelReady, router,
    byId, active, archived, allTasks, totalPoints, donePoints, portfolio, count, onTrack,
    atRisk, offTrack, blocked, blockedProjects, completedPhases, totalPhases, workload,
    modelMix, removeProject, workspace, role, workflows,
  };
}
