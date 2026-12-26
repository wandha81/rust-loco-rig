/**
 * Canonical gate-evidence serialization and digest (extracted from
 * `evaluate.ts`). Pure: a function of the evidence snapshot plus the
 * criteria method — the same snapshot always yields the same bytes.
 */
import { createHash } from "node:crypto";
import { GATE_CRITERIA_METHOD } from "../../domain/gates/criteria";
import type { GateEvidenceSnapshot } from "./evidence";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item === undefined) continue;
      sorted[key] = canonicalize(item);
    }
    return sorted;
  }
  return value;
}

function canonicalEvidence(snapshot: GateEvidenceSnapshot, criteriaMethod: string): string {
  const artifacts = [...snapshot.artifacts]
    .sort((a, b) => a.path.localeCompare(b.path) || a.version - b.version || a.id - b.id)
    .map((artifact) => ({
      id: artifact.id,
      path: artifact.path,
      version: artifact.version,
      contentSha256: artifact.contentSha256,
      byteLength: artifact.byteLength,
      status: artifact.status,
      authorAgentId: artifact.authorAgentId,
      sourceThreadId: artifact.sourceThreadId,
      publishedReportId: artifact.publishedReportId,
    }));
  const reports = [...snapshot.reports]
    .sort((a, b) => a.id - b.id)
    .map((report) => ({
      id: report.id,
      kind: report.kind,
      source: report.source,
      sourceLabel: report.sourceLabel,
      authorId: report.authorId,
      createdAt: report.createdAt,
    }));
  const verification = [...snapshot.verification]
    .sort((a, b) => (a.linkId ?? -1) - (b.linkId ?? -1))
    .map((entry) => ({
      configured: entry.configured,
      linkId: entry.linkId,
      targetRef: entry.targetRef,
      targetName: entry.targetName,
      verdict: entry.verdict,
      verdictMethod: entry.verdictMethod,
      evidenceDigest: entry.evidenceDigest,
      fetchedAt: entry.fetchedAt,
      snapshotId: entry.snapshotId,
      truncated: entry.truncated,
      runs: [...entry.runs]
        .sort((a, b) => a.runRef.localeCompare(b.runRef) || a.workflowRef.localeCompare(b.workflowRef))
        .map((run) => ({
          runRef: run.runRef,
          workflowRef: run.workflowRef,
          executor: run.executor,
          runVerdict: run.runVerdict,
          statusCounts: run.statusCounts,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
        })),
    }));
  return JSON.stringify(canonicalize({
    projectId: snapshot.projectId,
    phase: snapshot.phase,
    phaseStatus: snapshot.phaseStatus,
    phaseUpdatedAt: snapshot.phaseUpdatedAt,
    collectionTruncated: snapshot.collectionTruncated,
    artifacts,
    reports,
    verification,
    criteriaMethod,
  }));
}

/** Deterministic canonical JSON for the bounded evidence refs. */
export function canonicalGateEvidence(snapshot: GateEvidenceSnapshot): string {
  return canonicalEvidence(snapshot, GATE_CRITERIA_METHOD);
}

/** SHA-256 hex of canonical evidence plus the criteria method. */
export function gateEvidenceDigest(
  snapshot: GateEvidenceSnapshot,
  criteriaMethod: string = GATE_CRITERIA_METHOD,
): string {
  return createHash("sha256").update(canonicalEvidence(snapshot, criteriaMethod)).digest("hex");
}

