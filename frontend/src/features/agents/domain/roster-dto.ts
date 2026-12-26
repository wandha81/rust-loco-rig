import type { Rank } from "@/shared/rank";
import type { Tier, Venue } from "./profile";

export interface AgentRosterDTO {
  id: number;
  name: string;
  title: string;
  tier: Tier;
  rank: Rank;
  department: string;
  room: string;
  deskIndex: number;
  modelId: number | null;
  persona: string;
  gender: string;
  avatar: string;
  accent: string;
  shirtColor: string;
  hairColor: string;
  isOwner: boolean;
  shiftStartMin: number;
  breakStartMin: number;
  workMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lunchVenue: Venue;
  breakfast: boolean;
  smoker: boolean;
  sortOrder: number;
  skillIds: number[];
}

/** Minimum agent projection required to render the visitor-only 3D tour. */
export interface TourAgentDTO {
  id: number;
  name: string;
  title: string;
  tier: Tier;
  rank: Rank;
  department: string;
  room: string;
  deskIndex: number;
  gender: string;
  avatar: string;
  accent: string;
  shirtColor: string;
  hairColor: string;
  isOwner: boolean;
  shiftStartMin: number;
  breakStartMin: number;
  workMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lunchVenue: Venue;
  breakfast: boolean;
  smoker: boolean;
}
