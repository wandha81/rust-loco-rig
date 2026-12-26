import type { Metadata } from "next";
import AgentsConsole from "@/features/agents/ui/AgentsConsole";
import { agentConsoleReadRepository } from "@/features/workspace/infrastructure/office-read-model";
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";
import { getMasterPrompt } from "@/features/chat/infrastructure/chat-context";
import { getBotDirectives } from "@/features/agents/infrastructure/management";
import { isAuthDisabled } from "@/platform/auth/session-rules";
import { getEmployeeAdminContext } from "@/features/employee";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Agent console" };

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const workspaceData = await agentConsoleReadRepository.load();
  const portfolio = await projectPortfolioReadRepository.load();
  const [sp, masterPrompt, directives, employeeAdmin] = await Promise.all([
    searchParams, getMasterPrompt(), getBotDirectives(), getEmployeeAdminContext(),
  ]);
  const workspace = { ...workspaceData, projectPolicy: portfolio.projectPolicy };
  const agent = typeof sp.agent === "string" ? Number(sp.agent) : NaN;
  return (
    <AgentsConsole
      workspace={workspace}
      masterPrompt={masterPrompt}
      directives={directives}
      demoMode={isAuthDisabled()}
      initialAgentId={Number.isInteger(agent) ? agent : undefined}
      employeeAccounts={employeeAdmin.accounts}
      canManageEmployees={employeeAdmin.canManage}
    />
  );
}
