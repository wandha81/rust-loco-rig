import { HEALTH_TEXT, dueLabel } from "@/features/projects";
import type { ProjectDTO } from "@/features/projects";
import type { Workspace } from "@/features/workspace";
import type { ScrumEntry } from "@/shared/scrum";

/**
 * Stand-up entry generation from a workspace snapshot: per-member entries
 * from their tasks, plus the deterministic local summary fallback.
 * Extracted from `lib/assistant.ts` (WP6 slice 6j).
 */

/** Builds each member's stand-up update straight from their tasks. */
export function buildScrumEntries(project: Pick<ProjectDTO, "memberIds" | "tasks">, ws: Pick<Workspace, "agents" | "skills">): ScrumEntry[] {
  const recent = Date.now() - 3 * 86_400_000;
  return project.memberIds.map((id) => {
    const mine = project.tasks.filter((t) => t.assigneeId === id);
    const done = mine.filter((t) => t.status === "done" && Date.parse(t.updatedAt) >= recent).map((t) => t.title);
    const doing = mine.filter((t) => t.status === "in_progress" || t.status === "review").map((t) => t.title);
    const next = mine.filter((t) => t.status === "todo").map((t) => t.title);
    const agent = ws.agents.find((entry) => entry.id === id);
    return {
      agentId: id,
      name: ws.agents.find((entry) => entry.id === id)?.name ?? "nobody yet",
      done: done.slice(0, 2),
      doing: doing.length ? doing.slice(0, 2) : next.slice(0, 1),
      blockers: mine.filter((t) => t.status === "blocked").map((t) => t.title),
      // Skills travel with the stand-up so the lead's summary uses each bot's specialism.
      skills: agent ? ws.skills.filter((skill) => agent.skillIds.includes(skill.id)).map((skill) => skill.name) : [],
    };
  });
}

export function localScrumSummary(project: Pick<ProjectDTO, "name" | "progress" | "expected" | "health" | "daysLeft" | "tasks">, entries: ScrumEntry[]): string {
  const blockers = entries.flatMap((e) => e.blockers.map((b) => `${b} (${e.name})`));
  const inFlight = project.tasks.filter((t) => t.status === "in_progress" || t.status === "review").length;
  const parts = [
    `${project.name} is ${project.progress}% delivered against ${project.expected}% expected, so it is ${HEALTH_TEXT[project.health]} and ${dueLabel(project.daysLeft)}.`,
    `${inFlight} ${inFlight === 1 ? "task is" : "tasks are"} in flight.`,
  ];
  if (blockers.length) parts.push(`Top priority: unblock ${blockers.join(" and ")}.`);
  else parts.push("Nothing is blocked, so the team keeps going on the current work.");
  return parts.join(" ");
}
