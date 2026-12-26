/** Gantt board model: phase bars against stage rows, from the style overlay. Extracted from `lib/management.ts` (WP6 slice 6k). */

import type { ManagementStyleKey } from "@/shared/management-style";
import { SDLC_PHASES } from "@/shared/sdlc";
import type { PhaseStatus } from "@/shared/sdlc";
import type { SdlcPhaseKey } from "@/shared/sdlc";
import { fmtDay } from "./project";
import { parseDay } from "./project";
import { todayUtc } from "./project";
import { styleMeta } from "./management-style";
import type { StyleStage } from "./management-style";
import { DAY, clamp, type BoardProject } from "./management";

export interface GanttPhaseBar {
  key: SdlcPhaseKey;
  name: string;
  status: PhaseStatus;
  startPct: number;
  widthPct: number;
}

export interface GanttRow {
  id: string;
  label: string;
  summary: string;
  gate: string;
  startPct: number;
  widthPct: number;
  gatePct: number;
  status: PhaseStatus;
  done: boolean;
  isCurrent: boolean;
  dependsOn: string | null;
  phases: GanttPhaseBar[];
}

export interface GanttMilestone {
  id: string;
  label: string;
  at: string;
  pct: number;
  status: PhaseStatus;
  stage: string;
}

export interface GanttModel {
  startDate: string;
  dueDate: string;
  rows: GanttRow[];
  milestones: GanttMilestone[];
  totalDays: number;
  todayPct: number;
  todayLabel: string;
  overdue: boolean;
  daysLeft: number;
}

const PHASE_COUNT = SDLC_PHASES.length;

const aggregateStatus = (statuses: PhaseStatus[]): PhaseStatus => {
  if (statuses.length && statuses.every((status) => status === "completed")) return "completed";
  if (statuses.includes("review")) return "review";
  if (statuses.includes("in_progress")) return "in_progress";
  if (statuses.includes("completed")) return "in_progress";
  return "pending";
};

const statusOfPhase = (project: BoardProject, key: SdlcPhaseKey): PhaseStatus =>
  project.phases.find((phase) => phase.phase === key)?.status ?? "pending";

/**
 * Builds the stage plan for one project in one style.
 *
 * The seven SDLC phases are spread evenly across the project window — the app does not
 * store per-phase dates, so an even plan is the honest reading of the schedule. Stages
 * group the phases exactly as the style prescribes, and each stage closes with a gate
 * that the next stage depends on (finish-to-start), which is the same dependency the
 * lifecycle enforces when a completed phase starts the next.
 */
export function buildGantt(project: BoardProject, style: ManagementStyleKey, today = todayUtc()): GanttModel {
  const meta = styleMeta(style);
  const start = parseDay(project.startDate);
  const due = parseDay(project.dueDate);
  const totalDays = Math.max(1, Math.round((due - start) / DAY));
  const end = Math.max(due, start + DAY);
  const todayPct = clamp(Math.round(((today - start) / (end - start)) * 100), 0, 100);
  const daysLeft = Math.round((end - today) / DAY);

  const phaseWindow = (index: number) => ({
    startPct: (index / PHASE_COUNT) * 100,
    widthPct: 100 / PHASE_COUNT,
  });

  const phaseBars: GanttPhaseBar[] = SDLC_PHASES.map((phase, index) => ({
    key: phase.key,
    name: phase.name,
    status: statusOfPhase(project, phase.key),
    ...phaseWindow(index),
  }));

  const current = project.phases.find((phase) => phase.status !== "completed")?.phase ?? null;

  const rows: GanttRow[] = meta.stages.map((stage: StyleStage, stageIndex) => {
    const bars = stage.phases
      .map((key) => phaseBars.find((bar) => bar.key === key))
      .filter((bar): bar is GanttPhaseBar => Boolean(bar));
    const startPct = Math.min(...bars.map((bar) => bar.startPct));
    const widthPct = Math.max(...bars.map((bar) => bar.startPct + bar.widthPct)) - startPct;
    const statuses = bars.map((bar) => bar.status);
    const status = aggregateStatus(statuses);
    return {
      id: `stage-${stageIndex + 1}`,
      label: stage.name,
      summary: stage.summary,
      gate: stage.gate,
      startPct,
      widthPct,
      gatePct: startPct + widthPct,
      status,
      done: status === "completed",
      isCurrent: current !== null && stage.phases.includes(current),
      dependsOn: stageIndex === 0 ? null : `stage-${stageIndex}`,
      phases: bars,
    };
  });

  const milestones: GanttMilestone[] = rows.map((row, index) => {
    const stage = meta.stages[index];
    const at = new Date(start + (row.gatePct / 100) * totalDays * DAY);
    return {
      id: `${row.id}-gate`,
      label: row.gate,
      at: at.toISOString().slice(0, 10),
      pct: row.gatePct,
      status: row.status,
      stage: stage.name,
    };
  });

  return {
    startDate: project.startDate,
    dueDate: project.dueDate,
    rows,
    milestones,
    totalDays,
    todayPct,
    todayLabel: fmtDay(new Date(today).toISOString().slice(0, 10)),
    overdue: due < today,
    daysLeft,
  };
}

/* ---------- Scrum / agile ---------- */

