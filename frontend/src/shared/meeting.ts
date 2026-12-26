import type { Rank } from "./rank";

/** One spoken turn in a simulated meeting transcript. */
export interface MeetingLine {
  agentId: number;
  name: string;
  rank: Rank;
  text: string;
}

/** A subject the meeting raised, referenced by key from the resume payload. */
export interface MeetingDraftSubject {
  key: string;
  label: string;
  raisedByAgentId: number;
}

export type SupervisorDecision =
  | { type: "ask"; agentId: number; question: string; subject?: string }
  | { type: "finalize"; subjects?: MeetingDraftSubject[] };
