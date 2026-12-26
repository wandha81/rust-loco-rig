"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateTaskStatus } from "@/features/projects/server/actions";
import { useStandup } from "@/features/projects/ui/useStandup";
import { MANAGEMENT_STYLE_META } from "@/features/projects";;
import { type ActingRole } from "@/features/projects";
import { type VerificationLinkDTO, type VerificationSnapshotDTO } from "@/features/delivery";
import { type DelegationCockpitDTO } from "@/features/delegation";
import { type TaskStatus } from "@/shared/model";
import { type AgentRosterDTO } from "@/features/agents";
import { type ProjectDTO, type TaskDTO } from "../domain/project-dto";
import { STATUS_ORDER } from "./project-detail-helpers";

export interface ProjectDetailViewProps {
  project: ProjectDTO;
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  role: ActingRole;
  actor: AgentRosterDTO | null;
  /** Today as an ISO day, from the server, so the delivery projection is reproducible. */
  today: string;
  maxProjectsPerStaff: number;
  /** Verification evidence for this project (links-only mode when absent). */
  verificationLink: VerificationLinkDTO | null;
  verificationSnapshot: VerificationSnapshotDTO | null;
  verificationConfigured: boolean;
  verificationRasqHref: string | null;
  phaseGatesEnabled?: boolean;
  gateAuthenticated?: boolean;
  gateCanDecide?: boolean;
  gateRiskAcceptanceEnabled?: boolean;
  /** The LangGraph execution cockpit data for this project's delegation workflow. */
  cockpit: DelegationCockpitDTO;
}

export type ProjectDetailViewModel = ReturnType<typeof useProjectDetailView>;

/**
 * ProjectDetailView data: the project/task derivations and the
 * standup/task-status actions. Extracted verbatim (slice 4az); JSX
 * lives in the detail sections.
 */
export function useProjectDetailView({ project, projects, agents, role, actor, today, maxProjectsPerStaff, verificationLink, verificationSnapshot, verificationConfigured, verificationRasqHref, phaseGatesEnabled = false, gateAuthenticated = false, gateCanDecide = false, gateRiskAcceptanceEnabled = false, cockpit }: ProjectDetailViewProps) {
  const router = useRouter();
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const [savingTask, setSavingTask] = useState<number | null>(null);
  const [taskError, setTaskError] = useState<{ id: number; message: string } | null>(null);
  const [, startTransition] = useTransition();
  const { runStandup, standupBusy, standupError } = useStandup();

  const style = MANAGEMENT_STYLE_META[project.managementStyle];
  const lead = project.leadId ? byId.get(project.leadId) : undefined;
  const sorted = [...project.tasks].sort(
    (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
  );

  function changeStatus(task: TaskDTO, status: TaskStatus) {
    setSavingTask(task.id);
    setTaskError(null);
    startTransition(async () => {
      try {
        const res = await updateTaskStatus(task.id, status);
        if (!res.ok) setTaskError({ id: task.id, message: res.error });
        else router.refresh();
      } catch {
        setTaskError({ id: task.id, message: "The task could not be updated. Check your connection and try again." });
      } finally {
        setSavingTask(null);
      }
    });
  }

  return {
    savingTask, setSavingTask, taskError, setTaskError, startTransition, runStandup,
    standupBusy, standupError, router, byId, style, lead, sorted, changeStatus, project,
    projects, agents, role, actor, today, maxProjectsPerStaff, verificationLink,
    verificationSnapshot, verificationConfigured, verificationRasqHref, phaseGatesEnabled,
    gateAuthenticated, gateCanDecide, gateRiskAcceptanceEnabled, cockpit,
  };
}
