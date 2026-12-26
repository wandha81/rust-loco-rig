import type { DelegationPhase } from "./lifecycle";

/**
 * The typed port every future PH evidence adapter must implement (ADR-0023 §7).
 *
 * An adapter is read-only by construction: the port has no write, fetch, shell
 * or provider operation, and a result can only ever *describe* evidence that a
 * repository-owned store already holds. `available` requires provenance bound
 * to the exact source row (source, source version and content digest); every
 * other outcome is fail-closed — `not_configured` holds the gate, `refused`
 * means the caller may not read for this project right now, and `failed`
 * means the source could not be read. Missing or failed evidence never
 * becomes `available`, and `available` never approves a gate by itself: the
 * human checklist and bounded reference contract in `phase-policy.ts` still
 * apply to every approval.
 */
export type EvidenceAdapterStatus = "available" | "not_configured" | "failed" | "refused";

export interface EvidenceProvenance {
  /** Stable identifier of the repository-owned store the evidence came from. */
  source: string;
  /** Version of the source contract that produced the evidence. */
  sourceVersion: string;
  /** Content digest of the exact source row, or null when the source has none. */
  digest: string | null;
}

export interface PhaseEvidenceRequest {
  phase: DelegationPhase;
  projectId: number;
  /** Agent id of the currently authenticated reviewer; re-checked per read. */
  actorId: number;
  gateVersion: number;
  policyVersion: string;
}

export type PhaseEvidenceResult =
  | { status: "available"; provenance: EvidenceProvenance; summary: string }
  | { status: Exclude<EvidenceAdapterStatus, "available">; reason: string; provenance: null };

export interface PhaseEvidenceAdapter {
  phase: DelegationPhase;
  /** The single phase criterion this adapter speaks to, in policy wording. */
  criterion: string;
  read(request: PhaseEvidenceRequest): Promise<PhaseEvidenceResult>;
}

/** Summaries stay bounded so a future adapter cannot inline a document body. */
export const MAX_EVIDENCE_SUMMARY_LENGTH = 240;
