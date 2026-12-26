import type { OfficeLayoutConfig } from "@/features/workspace";
import type { TourAgentDTO } from "@/features/agents";

/** Client-safe types for the employee workstation projection. No runtime code. */
export interface EmployeeAppearanceDTO {
  gender: string;
  shirtColor: string;
  hairColor: string;
  accent: string;
}

export interface EmployeeWorkstationProjection {
  /** Non-secret workspace identifier, e.g. RWS-AB23CD45. Shown as the workspace label. */
  workspaceLabel: string;
  employee: EmployeeAppearanceDTO & {
    employeeId: string;
    fullName: string;
    department: string;
    title: string;
  };
  /** Reduced bot view — the same ceiling as the public tour projection (no model/persona/skills). */
  bot: TourAgentDTO;
  /**
   * Office layout with the bot's saved workstation pinned to the adjacent standing spot so the
   * assistant waits beside the employee. Cloned per request; never persisted.
   */
  layout: OfficeLayoutConfig;
}

export interface EmployeeAccountAdminRow {
  id: number;
  employeeId: string;
  fullName: string;
  gender: string;
  department: string;
  title: string;
  accent: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastSignInAt: string | null;
  createdAt: string;
  activeSessions: number;
  bot: { id: number; name: string; title: string; room: string; isRetired: boolean };
}

export interface EmployeeOpenTask {
  title: string;
  status: string;
  points: number;
  projectCode: string;
  updatedAt: string;
}

import type { SmartWorkstationPreferences } from "./domain/workstation-preferences";

export interface SmartWorkstationNotice {
  category: string;
  title: string;
  body: string;
  createdAt: string;
  isUrgent: boolean;
}

export interface SmartWorkstationData {
  tasks: EmployeeOpenTask[];
  fallbackTasks: { id: number; title: string; details: string; status: string; employeeResponse: string; createdAt: string }[];
  notices: SmartWorkstationNotice[];
  preferences: SmartWorkstationPreferences;
  integrations: {
    gmail: "setup_required";
    jira: "setup_required";
    swarm: "setup_required" | "connected" | "unavailable";
  };
}
