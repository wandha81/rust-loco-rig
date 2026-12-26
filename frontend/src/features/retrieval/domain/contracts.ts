/** Public result states distinguish unavailable/unknown from a valid empty retrieval. */
export type RetrievalOutcomeStatus = "complete" | "partial" | "hold" | "unavailable" | "refused" | "failed";
export type CoverageStatus = "supported" | "gap" | "conflicting" | "unknown" | "not_applicable";

/** A server-created authorization scope. This value is never accepted from a client or model. */
export interface AuthorizedRetrievalScope {
  principalRef: string;
  projectIds: readonly number[];
  corpusKinds: readonly ("regulatory" | "company" | "project")[];
  maxRows: number;
  maxBytes: number;
}

export interface RetrievalEvidence {
  sourceId: string;
  versionId: string;
  sourceHash: string;
  sectionId: string;
  excerpt: string;
  locator: string;
}

export interface CoverageFinding {
  obligationId: string;
  status: CoverageStatus;
  basis: string;
  evidenceRefs: readonly string[];
}

export interface RetrievalOutcome {
  status: RetrievalOutcomeStatus;
  message: string;
  evidence: readonly RetrievalEvidence[];
  coverage: readonly CoverageFinding[];
}

const SAFE_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const SHA256 = /^[a-f0-9]{64}$/;

/** Validate bounded server-derived retrieval scope; empty scopes are refused, not widened. */
export function validateAuthorizedScope(value: unknown): value is AuthorizedRetrievalScope {
  if (!value || typeof value !== "object") return false;
  const scope = value as Record<string, unknown>;
  return typeof scope.principalRef === "string" && SAFE_ID.test(scope.principalRef)
    && Array.isArray(scope.projectIds) && scope.projectIds.length <= 100
    && scope.projectIds.every((id) => Number.isSafeInteger(id) && Number(id) > 0)
    && new Set(scope.projectIds).size === scope.projectIds.length
    && Array.isArray(scope.corpusKinds) && scope.corpusKinds.length > 0 && scope.corpusKinds.length <= 3
    && scope.corpusKinds.every((kind) => kind === "regulatory" || kind === "company" || kind === "project")
    && Number.isInteger(scope.maxRows) && Number(scope.maxRows) > 0 && Number(scope.maxRows) <= 500
    && Number.isInteger(scope.maxBytes) && Number(scope.maxBytes) > 0 && Number(scope.maxBytes) <= 1_000_000;
}

/** Stable citation identity binds evidence to an immutable source version and content hash. */
export function retrievalEvidenceRef(
  evidence: Pick<RetrievalEvidence, "sourceId" | "versionId" | "sourceHash" | "sectionId">,
  sha256: (canonical: string) => string,
): string {
  if (![evidence.sourceId, evidence.versionId, evidence.sectionId].every((id) => SAFE_ID.test(id)) || !SHA256.test(evidence.sourceHash)) {
    throw new Error("Invalid retrieval evidence reference.");
  }
  const ref = sha256([evidence.sourceId, evidence.versionId, evidence.sourceHash, evidence.sectionId].join("\0"));
  if (!SHA256.test(ref)) throw new Error("Invalid evidence reference digest.");
  return ref;
}

/** Top-k text cannot prove completeness or convert an unknown applicability state into coverage. */
export function mayReportCoverage(findings: readonly CoverageFinding[], applicabilityReviewed: boolean): boolean {
  return applicabilityReviewed && findings.every((finding) =>
    finding.status !== "unknown" && SAFE_ID.test(finding.obligationId)
      && finding.evidenceRefs.every((ref) => SHA256.test(ref)));
}
