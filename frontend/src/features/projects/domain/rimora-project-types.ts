import type { ProjectKind } from "./project-policy";
import type { ManagementStyleKey } from "@/shared/management-style";

export interface RimoraProjectCreateInput {
  code?: string | null;
  name?: string | null;
  summary?: string | null;
  priorityLevel: number;
  kind: ProjectKind;
  startDate?: string | null;
  dueDate?: string | null;
  standupMin: number;
  lead?: string | null;
  leadId: number | null;
  managementStyle: ManagementStyleKey;
  delegationWorkflowId: number | null;
}

export interface RimoraProjectCreateResult {
  url: string;
  path: string;
  params: Record<string, unknown>;
  required: string[];
  warnings: string[];
  hint: string;
}

export interface RimoraProjectUpdateInput {
  id: number;
  patch: {
    name?: string;
    summary?: string;
    priorityLevel?: number;
    kind?: ProjectKind;
    startDate?: string;
    dueDate?: string;
    standupMin?: number;
    leadId?: number | null;
    managementStyle?: ManagementStyleKey;
  };
}

export interface RimoraProjectArchiveInput {
  id: number;
  restore: boolean;
}

export interface RimoraProjectMemberInput {
  projectId: number;
  agentId: number;
}

export type StatusRequestInput =
  | { action: "create"; projectId: number; targetId: number; note: string }
  | { action: "resolve"; requestId: number; outcome: "done" | "cancelled" };
