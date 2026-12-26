import * as THREE from "three";
import { type BotAnim } from "@/features/workspace/ui/office/bot-anim";
import type { AgentRosterDTO } from "@/features/agents";

/**
 * Bot GLB pool contracts: one instanced bot and the template pool that
 * clones it. Extracted verbatim (slice 4ax).
 */
export interface BotGlbInstance {
  root: THREE.Group;
  url: string;
  isCustom: boolean;
  matchedClipNames: Partial<Record<BotAnim, string>>;
  applyColors(colors: { shirt: string; hair: string; tie: string }): void;
  update(anim: BotAnim, dt: number, timeScale: number, reducedMotion: boolean): void;
  /** Cleans up mixer & per-instance cloned materials when swapping a single bot before scene teardown. */
  disposeInstance(): void;
}

export interface BotGlbPool {
  instantiate(opts: {
    url: string;
    isCustom: boolean;
    agent: Pick<AgentRosterDTO, "isOwner" | "tier"> & { gender?: string };
    colors: { shirt: string; hair: string; tie: string };
    phase: number;
  }): Promise<BotGlbInstance>;
  dispose(): void;
}
