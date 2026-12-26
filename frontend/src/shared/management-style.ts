/** Stable vocabulary shared by project use-cases and presentation. */
export type ManagementStyleKey = "prince2" | "waterfall" | "agile" | "hybrid" | "kanban";

export const MANAGEMENT_STYLES = ["prince2", "waterfall", "agile", "hybrid", "kanban"] as const;

export const MANAGEMENT_STYLE_LABEL: Record<ManagementStyleKey, string> = {
  prince2: "PRINCE2",
  waterfall: "PMBOK / Traditional Waterfall",
  agile: "Agile / Scrum",
  hybrid: "Hybrid of Waterfall + Agile",
  kanban: "Lean / Kanban",
};

export const DEFAULT_MANAGEMENT_STYLE: ManagementStyleKey = "waterfall";

export const isManagementStyle = (value: unknown): value is ManagementStyleKey =>
  typeof value === "string" && (MANAGEMENT_STYLES as readonly string[]).includes(value);

/** Reads a stored style safely, defaulting to waterfall for rows that predate the field. */
export const normalizeManagementStyle = (value: unknown): ManagementStyleKey =>
  isManagementStyle(value) ? value : DEFAULT_MANAGEMENT_STYLE;
