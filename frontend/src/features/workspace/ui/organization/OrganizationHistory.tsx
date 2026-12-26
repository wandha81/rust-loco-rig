"use client";

import { MeetingHistory } from "./MeetingHistory";
import type { OrganizationViewModel } from "./use-organization-view";

/**
 The meeting history card.
 */
export function OrganizationHistory({ panel }: { panel: OrganizationViewModel }) {
  const { byId, meetings, runIdByMeetingId } = panel;
  return (
    <section className="card p-2 sm:p-3" aria-labelledby="history-title">
      <h2 id="history-title" className="px-3 pt-2 font-display text-lg font-bold">
        Recent meetings
      </h2>
      <p className="px-3 pb-2 text-[13px] leading-relaxed text-ink-2">
        Discussions and urgent meetings held in this workspace, newest first.
      </p>
      <MeetingHistory meetings={meetings} byId={byId} runIdByMeetingId={runIdByMeetingId} />
    </section>
  );
}
