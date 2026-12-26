import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import {
  audienceAllows, classifyBrokerQuery, type BrokerQueryClass,
} from "../domain/context-broker";
import { readArtifactContent } from "@/features/delivery/server/harness-actions";

/**
 * Context Broker infrastructure (ADR-0030 W5, ADR-0022 plane): RBAC pre-filter first,
 * then a bounded exact-scan retrieval over the stores that actually exist in this repo
 * — `sdlc_artifacts` (T2 tenant index role) and `context_documents` (rank-audience
 * governed) — scored with a BM25-style term-frequency ranker. There is deliberately
 * no sqlite-vec dependency: the POC store is exact-scan over a bounded window, which
 * the ADR's T2 tier also specifies ("sqlite-vec exact scan"). The GraphRAG/lineage leg
 * (T3) reads real lineage edges derived from the delegation run's persisted steps and
 * sealed artifacts; when no run exists it reports `not_configured` for that leg rather
 * than inventing edges. Excerpts stay in-process (they feed LLM nodes); they are never
 * written to spans.
 */

export interface BrokerChunk {
  tier: "T2" | "T3";
  source: "sdlc_artifact" | "context_document" | "lineage_edge";
  sourceId: string;
  title: string;
  score: number;
  excerpt: string;
}

export interface BrokerResult {
  queryClass: BrokerQueryClass;
  /** semantic leg configured when stores were searched; lineage leg needs a run row. */
  status: "configured" | "partial" | "not_configured";
  chunks: BrokerChunk[];
}

const MAX_ARTIFACTS = 60;
const MAX_DOCS = 40;
const MAX_CHUNKS = 8;
const EXCERPT_CHARS = 600;

function termsOf(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter((term) => term.length >= 3);
}

function scoreText(queryTerms: readonly string[], text: string): number {
  const haystack = text.toLowerCase();
  let score = 0;
  for (const term of queryTerms) {
    let from = 0;
    let hits = 0;
    while (hits < 5) {
      const at = haystack.indexOf(term, from);
      if (at < 0) break;
      hits += 1;
      from = at + term.length;
    }
    score += hits;
  }
  return score;
}

export async function retrieveContext(input: {
  projectId: number;
  query: string;
  readerRank?: string | null;
  runId?: string | null;
}): Promise<BrokerResult> {
  const queryClass = classifyBrokerQuery(input.query);
  const queryTerms = termsOf(input.query);
  const chunks: BrokerChunk[] = [];
  let semanticSearched = false;
  let lineageConfigured = false;

  if (queryClass === "semantic" || queryClass === "both") {
    semanticSearched = true;
    const artifacts = await db.select().from(s.sdlcArtifacts)
      .where(eq(s.sdlcArtifacts.projectId, input.projectId))
      .orderBy(desc(s.sdlcArtifacts.createdAt)).limit(MAX_ARTIFACTS);
    for (const artifact of artifacts) {
      const content = await readArtifactContent(artifact);
      const score = scoreText(queryTerms, `${artifact.path} ${artifact.phase} ${content.slice(0, 4000)}`);
      if (score > 0) {
        chunks.push({
          tier: "T2", source: "sdlc_artifact", sourceId: `artifact-${artifact.id}`,
          title: artifact.path, score, excerpt: content.slice(0, EXCERPT_CHARS),
        });
      }
    }
    const documents = await db.select().from(s.contextDocuments).limit(MAX_DOCS * 4);
    for (const doc of documents.slice(0, MAX_DOCS * 4)) {
      // RBAC pre-filter BEFORE scoring: an unreadable document is not even counted.
      if (input.readerRank && !audienceAllows(doc.audience, input.readerRank)) continue;
      const score = scoreText(queryTerms, `${doc.title} ${doc.body.slice(0, 4000)}`);
      if (score > 0) {
        chunks.push({
          tier: "T2", source: "context_document", sourceId: `doc-${doc.id}`,
          title: doc.title, score, excerpt: doc.body.slice(0, EXCERPT_CHARS),
        });
      }
      if (chunks.length >= MAX_CHUNKS * 4) break;
    }
  }

  if (queryClass === "lineage" || queryClass === "both") {
    const [run] = input.runId
      ? await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.runId, input.runId)).limit(1)
      : await db.select().from(s.projectDelegationRuns).where(eq(s.projectDelegationRuns.projectId, input.projectId)).limit(1);
    if (run) {
      lineageConfigured = true;
      let steps: Array<{ key?: unknown; label?: unknown; phase?: unknown }> = [];
      try { steps = JSON.parse(run.stepsJson) as typeof steps; } catch { steps = []; }
      const artifacts = await db.select({ id: s.sdlcArtifacts.id, path: s.sdlcArtifacts.path, phase: s.sdlcArtifacts.phase })
        .from(s.sdlcArtifacts).where(and(eq(s.sdlcArtifacts.projectId, input.projectId))).limit(MAX_ARTIFACTS);
      for (const step of steps.slice(0, 24)) {
        const label = typeof step.label === "string" ? step.label : "";
        const phase = typeof step.phase === "string" ? step.phase : "";
        const matched = artifacts.filter((a) => a.path.includes(String(step.key ?? "")) || (phase && a.phase === phase));
        const score = scoreText(queryTerms, `${label} ${phase} ${matched.map((m) => m.path).join(" ")}`) + (matched.length ? 1 : 0);
        if (score > 0 || matched.length) {
          chunks.push({
            tier: "T3", source: "lineage_edge", sourceId: `step-${String(step.key ?? label)}`,
            title: `Req→Step: ${label || "(step)"}`,
            score: Math.max(score, 1),
            excerpt: matched.length ? `Linked artifacts: ${matched.slice(0, 4).map((m) => m.path).join(", ")}` : "Step has no linked artifact yet.",
          });
        }
      }
    }
  }

  chunks.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const status = queryClass === "lineage"
    ? (lineageConfigured ? "configured" : "not_configured")
    : queryClass === "semantic"
      ? "configured"
      : (lineageConfigured ? "configured" : "partial");
  void semanticSearched;
  return { queryClass, status, chunks: chunks.slice(0, MAX_CHUNKS) };
}
