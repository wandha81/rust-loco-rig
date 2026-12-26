/**
 * Project-delegation planning (extracted from `project-delegation.ts`):
 * shared shapes, phase-term scoring, and workflow step planning. Leaf.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { isRank, rankLevel, type Rank } from "@/shared/rank";
import { isSdlcPhaseKey, phaseMeta, type SdlcPhaseKey } from "@/shared/sdlc";
import { emptyWorkflowGraph, normalizeWorkflowGraph, type WorkflowGraph } from "@/features/workflows";
import type { ProjectDelegationDocument, ProjectDelegationDTO, ProjectDelegationLine, ProjectDelegationStep } from "./delegation-read-model";

export const MAX_STEPS = 12;

export const MAX_SKILLS_PER_AGENT = 10;

export interface AgentSkill {
  name: string;
  definition: string;
}

export interface AgentProfile {
  id: number;
  name: string;
  title: string;
  rank: Rank;
  department: string;
  modelId: number | null;
  skills: AgentSkill[];
}

export interface DelegationProject {
  id: number;
  code: string;
  name: string;
  summary: string;
  startDate: string;
  dueDate: string;
  priorityLevel: number;
  kind: string;
  leadId: number | null;
}

export interface DelegationPlan {
  project: DelegationProject;
  cto: AgentProfile | null;
  lead: AgentProfile | null;
  leadCandidates: Array<{ id: number; name: string; title: string; rank: Rank; department: string; skills: string[] }>;
  steps: ProjectDelegationStep[];
}

export interface PreparedWorkflow {
  id: number | null;
  slug: string | null;
  name: string;
  graph: WorkflowGraph;
}

export const PHASE_TERMS: Record<SdlcPhaseKey, readonly string[]> = {
  planning: ["roadmap", "strategy", "product", "requirements", "scope", "planning", "manager", "lead"],
  analysis: ["requirements", "product", "research", "data", "analysis", "stakeholder"],
  design: ["architecture", "design", "backend", "frontend", "cloud", "security", "ux"],
  coding: ["engineering", "backend", "frontend", "api", "data", "security", "implementation"],
  testing: ["test", "quality", "automation", "qa", "security", "validation"],
  deployment: ["deployment", "devops", "cloud", "infrastructure", "release", "security"],
  maintenance: ["operations", "support", "reliability", "security", "quality", "engineering"],
};

export const STOPWORDS = new Set([
  "and", "the", "for", "with", "from", "this", "that", "what", "when", "where", "which", "into", "your",
  "their", "phase", "project", "review", "reviews", "report", "step", "workflow", "only", "must", "should",
]);

export const opaqueId = (): string => randomBytes(32).toString("base64url");

export const safeString = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\r/g, "").trim().slice(0, max) : "");

export function tokens(text: string): string[] {
  return [...new Set((text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((token) => token.length >= 3 && !STOPWORDS.has(token)))];
}

export function phaseTerms(phase: SdlcPhaseKey | null): readonly string[] {
  return phase ? PHASE_TERMS[phase] : [];
}

export function derivePhase(text: string): SdlcPhaseKey | null {
  const lower = text.toLowerCase();
  for (const key of Object.keys(PHASE_TERMS) as SdlcPhaseKey[]) {
    if (isSdlcPhaseKey(key) && (lower.includes(key) || lower.includes(phaseMeta(key).name.toLowerCase()))) return key;
  }
  return null;
}

export function scoreAgent(agent: AgentProfile, stepText: string, phase: SdlcPhaseKey | null): number {
  const terms = new Set([...tokens(stepText), ...phaseTerms(phase)]);
  const haystack = `${agent.title} ${agent.department} ${agent.skills.map((skill) => `${skill.name} ${skill.definition}`).join(" ")}`
    .toLowerCase();
  let score = 0;
  for (const term of terms) if (haystack.includes(term)) score += 1;
  return score;
}

export function toStep(label: string, detail: string, nodeKey: string): ProjectDelegationStep {
  const phase = derivePhase(`${label} ${detail}`);
  return { key: nodeKey, label: safeString(label, 120), detail: safeString(detail, 400), phase, agentId: null, agentName: "", skills: [] };
}

export function planSteps(graph: WorkflowGraph, candidates: readonly AgentProfile[], lead: AgentProfile | null): ProjectDelegationStep[] {
  return graph.nodes
    .filter((node) => node.data.kind === "agent")
    .sort((left, right) => left.position.y - right.position.y || left.position.x - right.position.x)
    .slice(0, MAX_STEPS)
    .map((node) => {
      const step = toStep(node.data.label, node.data.detail ?? "", node.id);
      if (step.phase === "planning" && lead) {
        step.agentId = lead.id;
        step.agentName = lead.name;
        step.skills = lead.skills.slice(0, MAX_SKILLS_PER_AGENT).map((skill) => skill.name);
        return step;
      }
      let best: AgentProfile | null = null;
      let bestScore = -1;
      for (const candidate of candidates) {
        const score = scoreAgent(candidate, `${step.label} ${step.detail}`, step.phase);
        if (score > bestScore || (score === bestScore && best && rankLevel(candidate.rank) < rankLevel(best.rank))) {
          best = candidate;
          bestScore = score;
        }
      }
      const chosen = best ?? lead ?? candidates[0] ?? null;
      if (chosen) {
        step.agentId = chosen.id;
        step.agentName = chosen.name;
        step.skills = chosen.skills.slice(0, MAX_SKILLS_PER_AGENT).map((skill) => skill.name);
      }
      return step;
    });
}
