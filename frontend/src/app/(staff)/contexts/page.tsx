import type { Metadata } from "next";
import { ContextsConsole } from "@/features/knowledge/ui/ContextsConsole";
import { meetingReadRepository } from "@/features/meetings/infrastructure/read-models";
import { contextConsoleReadRepository } from "@/features/workspace/infrastructure/staff-page-read-models";
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Context management" };

/**
 * Context management: the shared Markdown context every bot receives (requirement 6) and
 * the rank-scoped Markdown documents (requirement 5). Meetings are passed in so the live
 * preview composes exactly what a model call would receive.
 */
export default async function ContextsPage() {
  const contextData = await contextConsoleReadRepository.load();
  const portfolio = await projectPortfolioReadRepository.load();
  const meetings = await meetingReadRepository.list(undefined, 12);
  const workspace = { ...contextData, projects: portfolio.projects };
  return <ContextsConsole workspace={workspace} meetings={meetings} />;
}
