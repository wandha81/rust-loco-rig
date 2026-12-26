import type { Tone } from "@/components/ui";
import { MeetingRunStatus } from "../domain/meeting";

/**
 * Presentation for each durable meeting-run status, shared by the queue (`/meetings`) and
 * the read-only run detail page so the two views never disagree about a label or tone.
 */
export const MEETING_RUN_STATUS_META: Record<
  MeetingRunStatus,
  { label: string; tone: Tone; dot?: boolean; hint: string }
> = {
  queued: {
    label: "Queued",
    tone: "sun",
    dot: true,
    hint: "Waiting for the meeting worker to pick it up.",
  },
  running: {
    label: "Running",
    tone: "lake",
    dot: true,
    hint: "The supervisor is drafting the meeting.",
  },
  awaiting_human: {
    label: "Pending approval",
    tone: "clay",
    dot: true,
    hint: "Review the draft, then approve or reject it.",
  },
  approved: {
    label: "Approved",
    tone: "mint",
    hint: "Held and stored in the workspace.",
  },
  rejected: {
    label: "Rejected",
    tone: "neutral",
    hint: "Stopped without being held.",
  },
  expired: {
    label: "Expired",
    tone: "neutral",
    hint: "The confirmation window has passed; it can no longer be approved.",
  },
  failed: {
    label: "Failed",
    tone: "clay",
    hint: "The run failed before it could complete.",
  },
};
