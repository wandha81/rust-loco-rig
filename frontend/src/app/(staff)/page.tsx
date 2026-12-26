import OfficeView from "@/features/workspace/ui/office/OfficeView";
import { meetingPlaceOptions } from "@/features/meetings/application/places";
import { meetingReadRepository } from "@/features/meetings/infrastructure/read-models";
import { officeReadRepository } from "@/features/workspace/infrastructure/office-read-model";
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";
import { loadMeetingCallerView } from "@/features/meetings/infrastructure/caller-view";

export const dynamic = "force-dynamic";

export default async function OfficePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [office, sp] = await Promise.all([officeReadRepository.load(), searchParams]);
  const portfolio = await projectPortfolioReadRepository.load();
  const workspace = { ...office, projects: portfolio.projects };
  const [[latestMeeting], meetingCaller] = await Promise.all([
    meetingReadRepository.list(undefined, 1),
    loadMeetingCallerView({ agents: workspace.agents }),
  ]);
  const panel = typeof sp.panel === "string" ? sp.panel : undefined;
  const agent = typeof sp.agent === "string" ? Number(sp.agent) : NaN;
  const chat = typeof sp.chat === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(sp.chat) ? sp.chat : undefined;

  return (
    <OfficeView
      workspace={workspace}
      initialPanel={panel}
      initialAgentId={Number.isInteger(agent) ? agent : undefined}
      initialChatSession={chat}
      latestMeeting={latestMeeting ?? null}
      meetingCaller={meetingCaller}
      places={meetingPlaceOptions(workspace)}
    />
  );
}
