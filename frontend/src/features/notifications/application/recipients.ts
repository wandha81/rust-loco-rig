export interface RecipientAgent {
  id: number;
  rank: string;
}

export interface RecipientPorts<TAgent extends RecipientAgent, THierarchyAgent> {
  toHierarchyAgent(agent: TAgent): THierarchyAgent;
  chainOfCommand(agents: THierarchyAgent[]): Map<number, number | null>;
  rankLevel(rank: string): number;
  escalationTopLevel: number;
}

/** Pure audience calculations; hierarchy/rank mechanics are injected from their owning adapter. */
export function createRecipientUseCases<TAgent extends RecipientAgent, THierarchyAgent>(
  ports: RecipientPorts<TAgent, THierarchyAgent>,
) {
  function incidentRecipients(leadId: number | null, memberIds: number[], roster: TAgent[]): number[] {
    const ids = new Set<number>();
    if (leadId !== null) ids.add(leadId);
    for (const id of memberIds) ids.add(id);

    if (leadId !== null) {
      const managers = ports.chainOfCommand(roster.map(ports.toHierarchyAgent));
      const seen = new Set<number>([leadId]);
      let current: number | null = leadId;
      while (current !== null && seen.size < roster.length + 1) {
        const managerId: number | null = managers.get(current) ?? null;
        if (managerId === null || seen.has(managerId)) break;
        const manager = roster.find((agent) => agent.id === managerId);
        if (!manager || ports.rankLevel(manager.rank) < ports.escalationTopLevel) break;
        ids.add(manager.id);
        seen.add(managerId);
        current = managerId;
      }
    }
    return [...ids];
  }

  function contextRecipients(audience: string, roster: TAgent[]): number[] {
    const allowed = ports.rankLevel(audience);
    return roster.filter((agent) => ports.rankLevel(agent.rank) <= allowed).map((agent) => agent.id);
  }

  return {
    incidentRecipients,
    contextRecipients,
    projectHref: (projectId: number) => `/dashboard?project=${projectId}`,
  };
}
