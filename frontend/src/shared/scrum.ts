/** One bot's recorded update at a project stand-up. */
export interface ScrumEntry {
  agentId: number;
  name: string;
  done: string[];
  doing: string[];
  blockers: string[];
  /** The bot's assigned skills at stand-up time. Optional so older rows still parse. */
  skills?: string[];
}
