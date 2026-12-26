import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/platform/db/client";
import { assistantSettings, projectMembers, projects } from "@/platform/db/schema/index";
import { ensureProjectLifecycle } from "./lifecycle-seed";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { agentRosterRepository } from "@/features/agents";
import { normalizeProjectPolicy, type ProjectKind, type ProjectPolicyDTO } from "../domain/project-policy";
import { normalizeManagementStyle } from "@/shared/management-style";;
import type { AgentRosterDTO } from "@/features/agents";

export interface ProjectActionContextWorkspace {
  agents: AgentRosterDTO[];
  projects: {
    id: number;
    name: string;
    code: string;
    priorityLevel: number;
    kind: ProjectKind;
    leadId: number | null;
    memberIds: number[];
    archivedAt: string | null;
    managementStyle: ReturnType<typeof normalizeManagementStyle>;
  }[];
  projectPolicy: ProjectPolicyDTO;
}

/** Minimal portfolio, roster, and staffing policy facts used by the project action use cases. */
export const projectActionContextRepository = {
  async load(): Promise<ProjectActionContextWorkspace> {
    await ensureSeed();
    await ensureProjectLifecycle();
    const [agents, projectRows, memberRows, policyRows] = await Promise.all([
      agentRosterRepository.listRoster() as Promise<AgentRosterDTO[]>,
      db.select().from(projects).orderBy(asc(projects.id)),
      db.select().from(projectMembers),
      db.select({ value: assistantSettings.value }).from(assistantSettings).where(eq(assistantSettings.key, "project_policy")).limit(1),
    ]);
    const agentOrder = new Map(agents.map((agent, index) => [agent.id, index]));
    const projectsForAction = projectRows.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      priorityLevel: row.priorityLevel,
      kind: row.kind === "bugfix" ? "bugfix" as const : "feature" as const,
      leadId: row.leadId,
      memberIds: memberRows.filter((member) => member.projectId === row.id).map((member) => member.agentId).sort((a, b) => {
        if (a === row.leadId) return -1;
        if (b === row.leadId) return 1;
        return (agentOrder.get(a) ?? 0) - (agentOrder.get(b) ?? 0);
      }),
      archivedAt: row.archivedAt?.toISOString() ?? null,
      managementStyle: normalizeManagementStyle(row.managementStyle),
    }));
    return {
      agents,
      projects: projectsForAction,
      projectPolicy: normalizeProjectPolicy(policyRows[0]?.value ?? ""),
    };
  },
};
