import type { Rank } from "@/shared/rank";

export interface ContextCreateInput {
  title: string;
  body: string;
  audience: Rank;
}

export interface ContextUpdateInput {
  id: number;
  title?: string;
  body?: string;
  audience?: Rank;
}

export interface SharedContextUpdateInput {
  notes?: string;
  includeProjects?: boolean;
  includeActivity?: boolean;
  includeMeetings?: boolean;
}
