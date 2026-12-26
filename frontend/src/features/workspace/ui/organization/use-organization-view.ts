"use client";

import { useMemo, useState } from "react";
import { chainOfCommand, toHierarchyAgent, isHigherManagement } from "@/shared/rank";
import { hierarchyLevels, hierarchyTree } from "../../domain/hierarchy";;
import { type MeetingDTO } from "@/features/meetings";
import { type AgentRosterDTO } from "@/features/agents";
import type { MeetingCallerView } from "@/features/meetings";
import { type MeetingPlaceOption } from "@/features/meetings/ui/MeetingComposer";

export interface OrganizationViewProps {
  agents: AgentRosterDTO[];
  meetings: MeetingDTO[];
  places: MeetingPlaceOption[];
  /** Server-resolved convenor for this acting view; the browser never chooses it. */
  meetingCaller: MeetingCallerView;
  /** Approved durable run id for each committed meeting, when the meeting came from a run. */
  runIdByMeetingId: Record<number, string>;
}

export type OrganizationViewModel = ReturnType<typeof useOrganizationView>;

/**
 * OrganizationView data: hierarchy derivations and the selected
 * rung. Extracted verbatim (slice 4ba); JSX lives in the sections.
 */
export function useOrganizationView({ agents, meetings, places, meetingCaller, runIdByMeetingId }: OrganizationViewProps) {
  const roster = useMemo(() => agents.map(toHierarchyAgent), [agents]);
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const tree = useMemo(() => hierarchyTree(roster), [roster]);
  const levels = useMemo(() => hierarchyLevels(roster), [roster]);
  const managerOf = useMemo(() => chainOfCommand(roster), [roster]);
  const [selectedId, setSelectedId] = useState<number | null>(agents[0]?.id ?? null);

  const stats = useMemo(() => {
    const management = roster.filter((a) => isHigherManagement(a.rank)).length;
    return [
      { label: "Bots on the ladder", value: roster.length },
      { label: "Rungs filled", value: levels.filter((l) => l.members.length).length },
      { label: "Higher management", value: management },
      { label: "Meetings held", value: meetings.length },
    ];
  }, [roster, levels, meetings.length]);

  return {
    selectedId, setSelectedId, roster, byId, tree, levels, managerOf, stats, agents, meetings,
    places, meetingCaller, runIdByMeetingId,
  };
}
