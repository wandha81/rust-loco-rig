import { DiscussionKind } from "@/shared/rank";;

/**
 * Shared leaves for the meeting composer: the place-option contract,
 * the submission status union, and the per-kind label/hint copy.
 * Extracted verbatim (slice 4an).
 */
export interface MeetingPlaceOption {
  key: string;
  name: string;
  custom: boolean;
}

export type Status = "idle" | "sending" | "ready" | "error";

export const KIND_COPY: Record<DiscussionKind, { label: string; hint: string }> = {
  smallTalk: {
    label: "Small talk",
    hint: "Call one or more junior bots over to your spot for a short, informal chat. Only bots below your level can be called.",
  },
  discussion: {
    label: "Discussion",
    hint: "A discussion may invite any bot below this level, or a bot on the same rung — CFO and CTO can call each other. Inviting a more senior bot is not allowed.",
  },
  summon: {
    label: "Urgent meeting",
    hint: "An urgent meeting summons the whole team and is only available to General Manager and above.",
  },
};
