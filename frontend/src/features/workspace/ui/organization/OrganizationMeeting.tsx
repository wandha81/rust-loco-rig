"use client";

import { MeetingRoom } from "./MeetingRoom";
import type { OrganizationViewModel } from "./use-organization-view";

/**
 The sticky convene column: the meeting room composer.
 */
export function OrganizationMeeting({ panel }: { panel: OrganizationViewModel }) {
  const { managerOf, agents, places, meetingCaller } = panel;
  return (
    <div className="lg:sticky lg:top-6">
      <MeetingRoom
        key={meetingCaller.caller?.id ?? "no-caller"}
        meetingCaller={meetingCaller}
        agents={agents}
        managers={managerOf}
        places={places}
      />
    </div>
  );
}
