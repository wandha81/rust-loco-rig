import type { DiscussionKind, Rank } from "@/shared/rank";
import type { MeetingLine } from "@/shared/meeting";

export interface MeetingDTO {
  id: number;
  kind: DiscussionKind;
  topic: string;
  /** Room key where the meeting is held, resolved from the requested place. */
  place: string;
  placeLabel: string;
  callerId: number;
  callerName: string;
  callerRank: Rank;
  participantIds: number[];
  agenda: string;
  transcript: MeetingLine[];
  source: "model" | "local";
  sourceLabel: string;
  createdAt: string;
  /**
   * Set when a supervisor run was queued instead of held. The transcript is empty and the
   * office must not walk anyone until a human confirms the run.
   */
  pendingRunId?: string;
}

/** Nobody is meeting right now. */
export interface LiveMeeting {
  id: number;
  kind: DiscussionKind;
  room: string;
  participantIds: number[];
  label: string;
  until: number;
}
