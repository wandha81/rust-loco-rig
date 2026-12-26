import type { Tone } from "@/components/ui";
import type { PhaseStatus } from "@/shared/sdlc";
import type { AgentRosterDTO } from "@/features/agents";

/**
 * Shared leaves for the project lifecycle panel: phase/request chip
 * tones and the agent-by-id lookup. Extracted verbatim (slice 4ak).
 */
export const PHASE_TONE: Record<PhaseStatus, Tone> = {
  completed: "mint",
  review: "lake",
  in_progress: "plum",
  pending: "neutral",
};

export const REQUEST_TONE: Record<string, Tone> = { open: "sun", done: "mint", cancelled: "neutral" };

export const byId = (agents: AgentRosterDTO[], id: number | null) => (id === null ? undefined : agents.find((agent) => agent.id === id));
