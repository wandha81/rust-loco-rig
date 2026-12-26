import {
  BarChart3, CalendarRange, Columns3, Gauge, type LucideIcon,
} from "lucide-react";

/**
 * Shared leaves for the management dashboard: visualisation labels and
 * icons per management style. Extracted verbatim (slice 4al).
 */
export const VISUALISATION_LABEL: Record<string, string> = {
  gantt: "Gantt + stage gates",
  scrum: "Scrum board + burndown",
  kanban: "Kanban board",
  hybrid: "Gantt + sprint board",
};

export const VISUALISATION_ICON: Record<string, LucideIcon> = {
  gantt: CalendarRange,
  scrum: Gauge,
  kanban: Columns3,
  hybrid: BarChart3,
};
