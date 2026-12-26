export type BoardEvent = "archived" | "restored" | "style" | "member_added" | "member_removed" | "status_request" | "status_request_resolved";
export type LogProjectActivity = (projectId: number, actorId: number | null, action: BoardEvent, detail: string) => Promise<void>;

export interface ProjectHistory {
  agentName(id: number): Promise<string | undefined>;
  append(event: { projectId: number; actorId: number | null; actorName: string; action: BoardEvent; detail: string }): Promise<void>;
}

/** Snapshot the current actor name at append time and cap detail as the legacy writer did. */
export function activityWriter(history: ProjectHistory): LogProjectActivity {
  return async (projectId, actorId, action, detail) => {
    const actorName = actorId === null ? "" : await history.agentName(actorId) ?? "";
    await history.append({ projectId, actorId, actorName, action, detail: detail.slice(0, 400) });
  };
}

export const nameOfAgent = (workspace: { agents: { id: number; name: string }[] }, id: number | null) =>
  (id === null ? null : workspace.agents.find(agent => agent.id === id)?.name) ?? "Unassigned";
