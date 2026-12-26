import { isRank, rankLevel } from "@/shared/rank";
import type { DelegationPhase } from "./lifecycle";

/**
 * Context Broker domain (ADR-0030 W5 + ADR-0022 RAG plane): the query classifier and
 * the policy-as-code allowlists the retrieval plane enforces before any store is read.
 * Pure — the infrastructure broker performs the bounded reads.
 */

export type BrokerQueryClass = "lineage" | "semantic" | "both";

const LINEAGE_TERMS = [
  "cover", "covers", "covered by", "which test", "which tests", "trace", "lineage", "rtm",
  "requirement", "depends on", "depends", "upstream", "downstream", "regression test for",
];
const SEMANTIC_TERMS = [
  "find", "about", "adr", "design", "decided", "why", "policy", "background", "context",
  "document", "explain", "similar", "related",
];

/** W5 classifier: lineage -> GraphQuery, semantic -> HybridRerank, both -> parallel. */
export function classifyBrokerQuery(query: string): BrokerQueryClass {
  const text = query.toLowerCase().slice(0, 2000);
  const lineage = LINEAGE_TERMS.some((term) => text.includes(term));
  const semantic = SEMANTIC_TERMS.some((term) => text.includes(term));
  if (lineage && semantic) return "both";
  if (lineage) return "lineage";
  return "semantic";
}

/**
 * RBAC pre-filter (broker contract): a context document with audience = most-junior
 * rank allowed to read it is visible when the reader's rank level is at least that
 * senior (lower level number = more senior in RANK_META). Unknown ranks fail closed.
 */
export function audienceAllows(audienceRank: unknown, readerRank: unknown): boolean {
  if (!isRank(audienceRank) || !isRank(readerRank)) return false;
  return rankLevel(readerRank) <= rankLevel(audienceRank);
}

/**
 * MCP tool gateway allowlists per phase (backbone `McpGw`). Read-only workspace lookups
 * only: the graph's LLM nodes are advisory and never execute; any write-class tool use
 * still flows through the existing controlled harness + human approval, never here.
 */
const PHASE_TOOLS: Readonly<Record<DelegationPhase, readonly string[]>> = Object.freeze({
  PH01: ["db.projects.get"],
  PH02: ["db.projects.get", "db.tasks.list"],
  PH03: ["db.projects.get", "db.tasks.list", "files.list", "files.read"],
  PH04: ["db.projects.get", "db.tasks.list", "files.list", "files.read"],
  PH05: ["db.projects.get", "db.tasks.list"],
  PH06: ["db.projects.get", "db.tasks.list"],
  PH07: ["db.projects.get", "db.tasks.list"],
  PH08: ["db.projects.get"],
});

export function allowedToolsForPhase(phase: DelegationPhase): readonly string[] {
  return PHASE_TOOLS[phase];
}

/** Intersect a requested tool set with the phase allowlist (allowlist always wins). */
export function intersectToolAllowlist(phase: DelegationPhase, requested: readonly string[]): string[] {
  const allowed = new Set(PHASE_TOOLS[phase]);
  return requested.filter((tool) => allowed.has(tool));
}

/**
 * Supervisor briefing builder: bounded evidence lines only (labels + one-line
 * summaries, hash where available). This is what crosses into the LLM call — never
 * raw document bodies beyond the caller's own bounded excerpt choice.
 */
export function supervisorBriefing(input: {
  contextId: string;
  phase: DelegationPhase;
  evidence: Array<{ label: string; summary: string }>;
}): string {
  const lines = input.evidence.slice(0, 8).map((item) => `- ${item.label.slice(0, 80)}: ${item.summary.replace(/\s+/g, " ").slice(0, 240)}`);
  return [`Supervisor context ${input.contextId} briefing for ${input.phase}:`, ...(lines.length ? lines : ["- (no evidence on file)"])].join("\n");
}
