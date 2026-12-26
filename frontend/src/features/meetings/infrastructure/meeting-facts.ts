/**
 * Meeting prompt facts (extracted from `meetings.ts`): participant skill
 * inventories, skill-definition lines, and one-line verified workspace
 * facts per bot for the convene prompt and local fallback transcript.
 */
import { skillBrief } from "@/features/knowledge";
import type { HierarchyAgent } from "@/shared/rank";
import type { AgentRosterDTO } from "@/features/agents";
import type { ConveneMeetingReadModel } from "./convene-read-model";

export const asHierarchyAgent = (a: AgentRosterDTO): HierarchyAgent => ({
  id: a.id,
  name: a.name,
  title: a.title,
  rank: a.rank,
  department: a.department,
  isOwner: a.isOwner,
});

/** The skills a bot carries, read from its `agent_skills` assignment. */
export const skillsOf = (ws: Pick<ConveneMeetingReadModel, "skills">, agent: AgentRosterDTO): string[] =>
  ws.skills.filter((skill) => agent.skillIds.includes(skill.id)).map((skill) => skill.name);

/** What each participant's skills actually mean, so the discussion uses the definitions. */
export function skillDefinitionLine(ws: Pick<ConveneMeetingReadModel, "skills">, participants: AgentRosterDTO[]): string {
  const lines = participants
    .map((agent) => {
      const skills = ws.skills.filter((skill) => agent.skillIds.includes(skill.id));
      return skills.length ? `${agent.name}: ${skills.map((skill) => skillBrief(skill, 100)).join("; ")}` : "";
    })
    .filter(Boolean);
  return lines.length ? `Skill definitions:\n${lines.join("\n")}` : "";
}

/**
 * One line of verified workspace facts per bot: their skills and what they are actually
 * working on. Skills are part of the meeting prompt so a specialist speaks from their
 * remit — in the model transcript and in the local fallback alike.
 */
export function meetingFacts(ws: Pick<ConveneMeetingReadModel, "skills" | "tasks">, agent: AgentRosterDTO): string {
  const skills = skillsOf(ws, agent);
  // Skills come last so the "From <team>:" line in the local transcript still reads.
  const skillLine = skills.length ? ` Skills: ${skills.join(", ")}.` : "";
  const open = ws.tasks.filter((task) => task.assigneeId === agent.id && task.status !== "done");
  if (!open.length) return `no open tasks on the board right now.${skillLine}`;
  const parts = open.slice(0, 3).map(
    (task) => `${task.title} (${task.projectName}, ${task.status.replace("_", " ")})`,
  );
  const blocked = open.filter((task) => task.status === "blocked");
  const tail = blocked.length ? ` Blocked on ${blocked[0].title}.` : "";
  return `${parts.join("; ")}.${tail}${skillLine}`;
}

