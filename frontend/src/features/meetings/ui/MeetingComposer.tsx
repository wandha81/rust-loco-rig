"use client";

import { useMeetingComposer, type MeetingComposerProps } from "./use-meeting-composer";
import { MeetingComposerIntro } from "./MeetingComposerIntro";
import { MeetingComposerParticipants } from "./MeetingComposerParticipants";
import { MeetingComposerDetails } from "./MeetingComposerDetails";

export { MeetingPendingCard } from "./MeetingPendingCard";
export type { MeetingPlaceOption } from "./meeting-composer-helpers";

export default function MeetingComposer(props: MeetingComposerProps) {
  const panel = useMeetingComposer(props);
  return (
    <form onSubmit={panel.submit} className="space-y-5">
      <MeetingComposerIntro panel={panel} />
      <MeetingComposerParticipants panel={panel} />
      <MeetingComposerDetails panel={panel} />
    </form>
  );
}
