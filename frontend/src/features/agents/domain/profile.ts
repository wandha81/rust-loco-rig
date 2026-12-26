export type Tier = "c_level" | "management" | "employee" | "concierge" | "security";
export type Venue = "cafeteria" | "restaurant";

export interface AgentPatch {
  gender: string;
  avatar: string;
  shirtColor?: string;
  hairColor?: string;
  accent?: string;
  name: string;
  department: string;
  title: string;
  modelId: number | null;
  skillIds: number[];
  persona: string;
  shiftStartMin: number;
  breakStartMin: number;
  overtimeMinutes: number;
  lunchVenue: Venue;
  breakfast: boolean;
  smoker: boolean;
}

export interface CreateAgentInput {
  name: string;
  title: string;
  department: string;
  tier: string;
  gender?: string;
}

export type StaffProfile = Omit<CreateAgentInput, "tier"> & { tier: Extract<Tier, "employee" | "management" | "c_level"> };
