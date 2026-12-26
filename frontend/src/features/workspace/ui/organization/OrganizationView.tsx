"use client";

import { useOrganizationView, type OrganizationViewProps } from "./use-organization-view";
import { OrganizationHeader } from "./OrganizationHeader";
import { OrganizationLadder } from "./OrganizationLadder";
import { OrganizationTree } from "./OrganizationTree";
import { OrganizationHistory } from "./OrganizationHistory";
import { OrganizationMeeting } from "./OrganizationMeeting";

export { MeetingHistory } from "./MeetingHistory";

export default function OrganizationView(props: OrganizationViewProps) {
  const panel = useOrganizationView(props);
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:px-8 lg:py-12">
      <OrganizationHeader panel={panel} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start">
        <div className="space-y-6">
          <OrganizationLadder panel={panel} />
          <OrganizationTree panel={panel} />
          <OrganizationHistory panel={panel} />
        </div>
        <OrganizationMeeting panel={panel} />
      </div>
    </div>
  );
}
