/** Stable action contract shared by the approvals job runner and project action adapter. */
export const REMOTE_ACTION_ALLOWLIST = [
  "pull_verification_evidence",
  "set_project_phase_status",
  "generate_project_phase_reports",
  "request_project_status_update",
] as const;

export type RemoteAction = (typeof REMOTE_ACTION_ALLOWLIST)[number];

/** Delivery channel for remote notifications/approvals. */
export type RemoteChannel = "telegram" | "discord" | "whatsapp" | "email";

export class RemoteActionFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteActionFailure";
  }
}

export interface RemoteServicePrincipal {
  jobId: number;
  actorId: number;
  actorName: string;
  channel: RemoteChannel;
  approvalEvidence: { claimId: string; eventId: string };
}
