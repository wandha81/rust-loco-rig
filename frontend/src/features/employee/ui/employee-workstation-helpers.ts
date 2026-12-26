import { type TourInput } from "@/features/workspace/ui/office/scene";
import { type VoicePhase } from "@/features/chat/ui/voice";

/**
 * Shared leaves for the employee workstation view: movement keys,
 * the fresh tour input, voice HUD labels, and presence samples.
 * Extracted verbatim (slice 4bb).
 */
export const MOVE_KEYS = ["forward", "backward", "left", "right", "turnLeft", "turnRight"] as const;
export type MoveKey = (typeof MOVE_KEYS)[number];

export const freshInput = (view: TourInput["view"]): TourInput => ({
  view,
  forward: false,
  backward: false,
  left: false,
  right: false,
  turnLeft: false,
  turnRight: false,
});

export const VOICE_HUD_LABELS: Record<Exclude<VoicePhase, "idle">, string> = {
  listening: "Voice active · Listening",
  confirming: "Voice active · Confirm send",
  speaking: "Voice active · Assistant speaking",
};

export interface PresenceSample {
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  botX: number;
  botZ: number;
  botYaw: number;
}

/** The employee's own desk in the 3D office, their human avatar and their assistant bot. */
