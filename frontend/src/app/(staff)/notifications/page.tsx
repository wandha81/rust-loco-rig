import type { Metadata } from "next";
import { NotificationsView } from "@/features/notifications/ui/NotificationsView";
import { agentRosterRepository } from "@/features/agents";
import { getInbox, getInboxSummary } from "@/features/notifications/server/inbox-actions";
import type { InboxFilter } from "@/features/notifications";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inbox" };

const FILTERS: InboxFilter[] = ["all", "unread", "read", "dismissed"];

/**
 * A bot's inbox. Whose inbox is a simulated view held in a cookie (`rimora-inbox-bot`);
 * rows are written by the real events the hierarchy already governs.
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const [agents, summary, params] = await Promise.all([agentRosterRepository.listRoster(), getInboxSummary(), searchParams]);

  if (!summary) {
    return (
      <div className="mx-auto w-full max-w-[880px] px-4 py-12 sm:px-8">
        <h1 className="font-display text-2xl font-bold">No inbox yet</h1>
        <p className="mt-2 text-[14px] text-ink-2">
          Add a bot to the roster and its inbox appears here. Notifications are written per bot when workspace events
          happen.
        </p>
      </div>
    );
  }

  const filter: InboxFilter = FILTERS.includes(params?.filter as InboxFilter) ? (params.filter as InboxFilter) : "all";
  const { items, counts } = await getInbox(summary.agentId, filter);

  return (
    <NotificationsView
      agents={agents}
      agentId={summary.agentId}
      agentName={summary.agentName}
      items={items}
      counts={counts}
      filter={filter}
    />
  );
}
