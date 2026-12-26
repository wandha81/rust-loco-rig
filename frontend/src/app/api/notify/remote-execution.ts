import "server-only";
import { executeRemoteAction } from "@/features/projects/server/remote-actions";
import { executeRemoteJobWithAction } from "@/features/approvals/infrastructure/execution";
import type { RemoteAction, RemoteServicePrincipal } from "@/shared/remote-execution";
import type { RemoteChannel } from "@/shared/remote-execution";

/** HTTP composition boundary wiring approvals lifecycle to the projects-owned action adapter. */
export function executeRemoteJob(input: {
  reference?: string | null;
  token?: string | null;
  channel: RemoteChannel;
  principal: { kind: "provider"; actorRef: string } | { kind: "session"; actorId: number; actorName: string };
  eventId: string;
}) {
  return executeRemoteJobWithAction(input, {
    execute: (actionInput: { principal: RemoteServicePrincipal; action: RemoteAction; payload: Record<string, unknown> }) =>
      executeRemoteAction(actionInput),
  });
}

export { RemoteActionFailure } from "@/shared/remote-execution";
export {
  createExecutionJob,
  getExecutionJob,
  getExecutionJobByReference,
} from "@/features/approvals/infrastructure/execution";
export { listExecutionJobs, reconcileExpiredRemoteJobClaims } from "@/features/approvals/infrastructure/execution-maintenance";
