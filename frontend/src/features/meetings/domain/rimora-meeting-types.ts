import type { DiscussionKind } from "@/shared/rank";

/** Input for `rimora.meetings.convene` (meetings tool vocabulary). */
export interface MeetingConveneInput {
  kind: DiscussionKind;
  inviteeIds: number[];
  agenda: string;
  room?: string;
}
