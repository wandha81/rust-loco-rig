"use client";

import { Chip, type Tone } from "@/components/ui";

/** Project health vocabulary (formerly the global lib/types hub). */
export type ProjectHealth = "on_track" | "at_risk" | "off_track" | "done";

export const HEALTH_META: Record<ProjectHealth, { tone: Tone; label: string; bar: string }> = {
  on_track: { tone: "mint", label: "On track", bar: "bg-mint-500" },
  at_risk: { tone: "sun", label: "At risk", bar: "bg-sun-500" },
  off_track: { tone: "clay", label: "Off track", bar: "bg-clay-500" },
  done: { tone: "ink", label: "Complete", bar: "bg-ink" },
};

export function HealthBadge({ health }: { health: ProjectHealth }) {
  const meta = HEALTH_META[health];
  return (
    <Chip tone={meta.tone} dot={health !== "done"}>
      {meta.label}
    </Chip>
  );
}
