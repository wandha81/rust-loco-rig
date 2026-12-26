import { chainOfCommand, rankLevel, RANK_META, toHierarchyAgent } from "@/shared/rank";;
import { Rank } from "@/shared/rank";;
import type { AgentRosterDTO } from "@/features/agents";
import { createRecipientUseCases } from "../application/recipients";

/** Escalation stops above the General Manager: manager → GM, then no further. */
export const ESCALATION_TOP_LEVEL = RANK_META.gm.level;

const useCases = createRecipientUseCases<AgentRosterDTO, ReturnType<typeof toHierarchyAgent>>({
  toHierarchyAgent,
  chainOfCommand,
  rankLevel,
  escalationTopLevel: ESCALATION_TOP_LEVEL,
});

export const incidentRecipients = useCases.incidentRecipients;
export const contextRecipients = (audience: Rank, roster: AgentRosterDTO[]) => useCases.contextRecipients(audience, roster);
export const projectHref = useCases.projectHref;
