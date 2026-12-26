import type {
  Coverage,
  StatusCounts,
  Truncated,
  VerificationExecutor,
  VerificationTarget,
} from "@/features/retrieval";
import type { VerificationVerdict } from "../domain/verification";

/**
 * Verification DTOs: what the dashboard reads from persisted rows.
 * No `targetUrl` (it can carry credentials), no raw run refs beyond what the
 * link needs, and no source-version strings that could fingerprint a private
 * RASQ-Ai install. The verdict is stored with its method, never recomputed.
 */
export interface VerificationRunDTO {
  ref: string;
  workflowRef: string;
  executor: VerificationExecutor;
  statusCounts: StatusCounts;
  runVerdict: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface VerificationSnapshotDTO {
  id: number;
  linkId: number;
  fetchedAt: string;
  digest: string; // sha-256 of the canonical snapshot payload; repeat pulls with the same digest change nothing
  verdict: VerificationVerdict;
  verdictMethod: string;
  partial: boolean;
  truncated: Truncated;
  runs: VerificationRunDTO[];
  coverage: Coverage;
  target: VerificationTarget;
}

export interface VerificationLinkDTO {
  id: number;
  projectId: number;
  targetRef: string;
  targetName: string;
  lane: string;
  snapshot: VerificationSnapshotDTO | null;
}
