import type { Metadata } from "next";
import OrganizationView from "@/features/workspace/ui/organization/OrganizationView";
import OrganizationUnitsPanel from "@/features/workspace/ui/organization/OrganizationUnitsPanel";
import { meetingPlaceOptions } from "@/features/meetings/application/places";
import { agentRosterRepository } from "@/features/agents";
import { meetingReadRepository } from "@/features/meetings/infrastructure/read-models";
import { workspaceFloorplanRepository } from "@/features/workspace/infrastructure/floorplan";
import { loadOrganizationUnits } from "@/features/workspace/infrastructure/organization-units";
import { loadMeetingCallerView } from "@/features/meetings/infrastructure/caller-view";
import { approvedRunIdsByMeetingIds } from "@/features/meetings/infrastructure/runtime-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Organization hierarchy" };

export default async function OrganizationPage() {
  const [agents, { officeLayout }, units] = await Promise.all([
    agentRosterRepository.listRoster(),
    workspaceFloorplanRepository.loadLayoutAndDressCode(),
    loadOrganizationUnits(),
  ]);
  const meetings = await meetingReadRepository.list(undefined, 20);
  const [meetingCaller, runIds] = await Promise.all([
    loadMeetingCallerView({ agents }),
    approvedRunIdsByMeetingIds(meetings.map((meeting) => meeting.id)),
  ]);
  return (
    <>
      <OrganizationView
        agents={agents}
        meetings={meetings}
        places={meetingPlaceOptions({ officeLayout })}
        meetingCaller={meetingCaller}
        runIdByMeetingId={Object.fromEntries(runIds)}
      />
      <div className="mx-auto w-full max-w-[1240px] px-4 pb-12 sm:px-8">
        <OrganizationUnitsPanel units={units} />
      </div>
    </>
  );
}
