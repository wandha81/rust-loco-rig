import type { Metadata } from "next";
import { redirect } from "next/navigation";
import DashboardView from "@/features/projects/ui/DashboardView";
import { projectDashboardReadRepository } from "@/features/workspace/infrastructure/staff-page-read-models";
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";
import { getActingRole } from "@/features/identity";
import { listWorkflows } from "@/features/workflows/server/definition-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project dashboard" };

/**
 * The project portfolio. `?project=…` cross-links (notifications, audit, chats) open the
 * project's detail page directly — `/project/{projectId}` — where the lifecycle, team, tasks,
 * delivery style and delegation workflow are served.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const dashboard = await projectDashboardReadRepository.load();
  const portfolio = await projectPortfolioReadRepository.load();
  const [role, params, workflows] = await Promise.all([getActingRole(), searchParams, listWorkflows()]);
  const workspace = { ...dashboard, projects: portfolio.projects, agents: portfolio.agents, projectPolicy: portfolio.projectPolicy };
  const requested = Number(params?.project);
  if (Number.isInteger(requested) && workspace.projects.some((project) => project.id === requested)) {
    redirect(`/project/${requested}`);
  }

  return <DashboardView workspace={workspace} role={role} workflows={workflows} />;
}
