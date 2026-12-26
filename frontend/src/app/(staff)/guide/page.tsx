import type { Metadata } from "next";
import GuideView from "@/features/workspace/ui/guide/GuideView";
import { getVisitors } from "@/features/workspace/infrastructure/visitors";;
import { meetingReadRepository } from "@/features/meetings/infrastructure/read-models";
import { guideReadRepository } from "@/features/workspace/infrastructure/staff-page-read-models";
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";
import { financePageReadRepository } from "@/features/finance/infrastructure/page-read-model";
import { getInbox, getInboxSummary } from "@/features/notifications/server/inbox-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Guide" };

/**
 * The guide explains every feature *and* shows the live workspace: the portfolio as it
 * stands, the skills and their definitions, what each rank may read, the recorded sprint
 * history and who has been in the building. The copy is repository content; the numbers
 * are read from the same records the app uses.
 */
export default async function GuidePage() {
  const guide = await guideReadRepository.load();
  const portfolio = await projectPortfolioReadRepository.load();
  const finance = await financePageReadRepository.load();
  const [meetings, visitors, summary] = await Promise.all([
    meetingReadRepository.list(undefined, 12), getVisitors(12), getInboxSummary(),
  ]);
  const workspace = {
    agents: portfolio.agents.map(({ rank }) => ({ rank })),
    projects: portfolio.projects,
    skills: guide.skills,
    contexts: guide.contexts,
    budgets: finance.budgets,
    financeEntries: finance.financeEntries,
    revenueEntries: finance.revenueEntries,
    sharedContext: guide.sharedContext,
  };
  // The live tile reports the same inbox the navigation badge shows, so the guide cannot
  // drift from the app.
  const rows = summary ? await getInbox(summary.agentId, "all") : null;
  const inbox = summary
    ? { agentName: summary.agentName, unread: summary.unread, total: rows?.counts.total ?? 0 }
    : null;
  return <GuideView workspace={workspace} meetings={meetings} visitors={visitors} inbox={inbox} />;
}
