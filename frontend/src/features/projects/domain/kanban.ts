/** Kanban board model: cards per status with the style WIP limits. Extracted from `lib/management.ts` (WP6 slice 6k). */

import type { TaskStatus } from "@/shared/model";
import { DAY, clamp, type BoardProject } from "./management";

export interface KanbanCard {
  key: string;
  projectId: number;
  projectCode: string;
  projectName: string;
  taskId: number;
  title: string;
  status: TaskStatus;
  points: number;
  assigneeId: number | null;
}

export interface KanbanColumn {
  status: TaskStatus;
  label: string;
  limit: number | null;
  cards: KanbanCard[];
}

export interface KanbanModel {
  columns: KanbanColumn[];
  totalCards: number;
  blockedCards: number;
  totalPoints: number;
  donePoints: number;
  flowPercent: number;
  breaches: { status: TaskStatus; count: number; limit: number }[];
}

export const KANBAN_STATUSES: TaskStatus[] = ["todo", "in_progress", "review", "blocked", "done"];

export const KANBAN_COLUMN_LABEL: Record<TaskStatus, string> = {
  todo: "Ready / To do",
  in_progress: "In progress",
  review: "In review",
  blocked: "Blocked",
  done: "Done",
};

/**
 * One pull-based board across the projects that use the style. `wip` comes from the
 * style metadata so the board shows a real limit policy rather than a decorative one.
 */
export function buildKanban(
  projects: BoardProject[],
  wip: { in_progress: number; review: number },
): KanbanModel {
  const cards: KanbanCard[] = projects.flatMap((project) =>
    project.tasks.map((task) => ({
      key: `${project.id}-${task.id}`,
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      taskId: task.id,
      title: task.title,
      status: task.status,
      points: task.points,
      assigneeId: task.assigneeId,
    })),
  );

  const limitFor = (status: TaskStatus): number | null =>
    status === "in_progress" ? wip.in_progress : status === "review" ? wip.review : null;

  const columns: KanbanColumn[] = KANBAN_STATUSES.map((status) => {
    const inColumn = cards
      .filter((card) => card.status === status)
      .sort((a, b) => b.points - a.points || a.projectCode.localeCompare(b.projectCode) || a.title.localeCompare(b.title));
    return { status, label: KANBAN_COLUMN_LABEL[status], limit: limitFor(status), cards: inColumn };
  });

  const totalPoints = cards.reduce((sum, card) => sum + card.points, 0);
  const donePoints = cards.reduce((sum, card) => sum + (card.status === "done" ? card.points : 0), 0);
  const breaches = columns
    .filter((column): column is KanbanColumn & { limit: number } => column.limit !== null && column.cards.length > column.limit)
    .map((column) => ({ status: column.status, count: column.cards.length, limit: column.limit }));

  return {
    columns,
    totalCards: cards.length,
    blockedCards: cards.filter((card) => card.status === "blocked").length,
    totalPoints,
    donePoints,
    flowPercent: totalPoints ? Math.round((donePoints / totalPoints) * 100) : 0,
    breaches,
  };
}

