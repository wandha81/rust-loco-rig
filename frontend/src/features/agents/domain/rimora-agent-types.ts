import type { Rank } from "@/shared/rank";

export interface AgentCreateInput {
  name: string;
  title: string;
  department: string;
  tier: "employee" | "management" | "c_level";
  rank?: Rank;
  gender?: "feminine" | "masculine" | "neutral";
  persona?: string;
}

export interface AgentUpdateInput {
  id: number;
  name?: string;
  title?: string;
  department?: string;
  rank?: Rank;
  persona?: string;
  skillIds?: number[];
  directive?: string;
}
