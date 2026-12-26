import * as s from "@/platform/db/schema/index";
import type { RemoteChannel } from "@/shared/remote-execution";
import type { RemoteExecutionJobDTO } from "../domain/approval-dto";

type ExecutionRow = typeof s.remoteExecutionJobs.$inferSelect;

export function toDTO(row: ExecutionRow): RemoteExecutionJobDTO {
  return {
    id: row.id,
    action: row.action,
    payload: row.payloadJson as Record<string, unknown>,
    projectId: row.projectId,
    actorId: row.actorId,
    actorName: row.actorName,
    status: row.status as RemoteExecutionJobDTO["status"],
    result: row.resultJson as Record<string, unknown> | null,
    error: row.error,
    channel: row.channel as RemoteChannel,
    channelRef: row.channelRef,
    expiresAt: row.expiresAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
