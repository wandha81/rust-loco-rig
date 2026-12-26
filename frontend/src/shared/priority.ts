export type Priority = "high" | "medium" | "low";

/* ---------- priority ---------- */

export const MIN_PRIORITY_LEVEL = 1;
export const MAX_PRIORITY_LEVEL = 5;

/** Levels at and above this are CTO territory: management may not open or close them. */
export const CTO_PRIORITY_MAX = 2;

export const PRIORITY_LEVELS: { level: number; label: string; hint: string }[] = [
  { level: 1, label: "Level 1 — Critical", hint: "Company-stopping work. CTO only." },
  { level: 2, label: "Level 2 — High", hint: "Committed, high-value delivery. CTO only." },
  { level: 3, label: "Level 3 — Standard", hint: "Normal delivery work; management may open it." },
  { level: 4, label: "Level 4 — Low", hint: "Nice to have; management may open it." },
  { level: 5, label: "Level 5 — Backlog", hint: "Parked or opportunistic; management may open it." },
];

export const isPriorityLevel = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= MIN_PRIORITY_LEVEL && value <= MAX_PRIORITY_LEVEL;

export function clampPriorityLevel(value: unknown): number {
  const level = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 3;
  return Math.min(MAX_PRIORITY_LEVEL, Math.max(MIN_PRIORITY_LEVEL, level));
}

/** The display label stored in `projects.priority`, derived from the numeric level. */
export function priorityLabelForLevel(level: number): Priority {
  if (level <= CTO_PRIORITY_MAX) return "high";
  if (level === 3) return "medium";
  return "low";
}

/** The inverse of `priorityLabelForLevel`, used when importing label-first records. */
export function priorityLevelFromLabel(label: unknown): number {
  if (label === "high") return 1;
  if (label === "low") return 5;
  return 3;
}

export function priorityLevelLabel(level: number): string {
  return PRIORITY_LEVELS.find((entry) => entry.level === clampPriorityLevel(level))?.label ?? `Level ${level}`;
}
