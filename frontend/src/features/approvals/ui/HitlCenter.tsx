"use client";

import { useHitlCenter } from "./use-hitl-center";
import { HitlCenterView } from "./HitlCenterView";

/**
 * The human-in-the-loop decision inbox: polling state from
 * useHitlCenter, launcher/dialog JSX from HitlCenterView (slice 4ao).
 */
export function HitlCenter() {
  const panel = useHitlCenter();
  return <HitlCenterView panel={panel} />;
}
