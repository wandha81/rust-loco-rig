import * as THREE from "three";
import type { TourAgentDTO } from "@/features/agents";
import type { Pt } from "@/features/workspace";
import type { MicroPhase } from "@/features/workspace/ui/office/micro-sim";
import type { BotGlbInstance } from "./bot-glb";

/**
 * Bot entity contract and motion constants shared by the bots factory and
 * the frame loop. Extracted from scene.ts (slice 4v stage 4) so the bots
 * factory stays within the UI line cap.
 */

export interface Bot {
  agent: TourAgentDTO;
  group: THREE.Group;
  inner: THREE.Group;
  fallback: THREE.Group;
  glbInstance: BotGlbInstance | null;
  glbUrl: string;
  glbLoadingUrl: string | null;
  glbRequestToken: number;
  micro: MicroPhase | null;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  screen: THREE.MeshStandardMaterial | null;
  tag: HTMLButtonElement;
  statusEl: HTMLSpanElement;
  statusText: string;
  cta: boolean;
  pos: Pt;
  node: Pt;
  path: Pt[];
  destKey: string;
  journeyId: string | null;
  journeyIndex: number;
  blockedDestKey: string | null;
  yieldStart: number | null;
  lastReroute: number;
  face: number;
  heading: number;
  restFace: number;
  /** False while the bot is seated at its own workstation; crowding never displaces it. */
  movable: boolean;
  phase: number;
}

// Clearance is preferred; margin-0 routed legs remain legal. Re-routes are throttled.
export const BOT_WALL_CLEARANCE = 0.06;
export const REROUTE_THROTTLE_SECONDS = 0.5;

export const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};
