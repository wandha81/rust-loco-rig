/** Remote approval/execution DTOs (moved from the lib/types hub in WP4 slice 4f). */
import type { RemoteChannel } from "@/shared/remote-execution";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export type ExecutionStatus = "queued" | "running" | "completed" | "failed" | "rejected";

export interface ApprovalRequestDTO {
  id: number;
  action: string;
  description: string;
  payload: Record<string, unknown>;
  projectId: number | null;
  actorId: number | null;
  actorName: string;
  status: ApprovalStatus;
  resolvedAt: string | null;
  resolvedById: number | null;
  resolvedByName: string;
  channel: RemoteChannel;
  channelRef: string;
  expiresAt: string;
  createdAt: string;
}

export interface RemoteExecutionJobDTO {
  id: number;
  action: string;
  payload: Record<string, unknown>;
  projectId: number | null;
  actorId: number | null;
  actorName: string;
  status: ExecutionStatus;
  result: Record<string, unknown> | null;
  error: string | null;
  channel: RemoteChannel;
  channelRef: string;
  expiresAt: string;
  completedAt: string | null;
  createdAt: string;
}
