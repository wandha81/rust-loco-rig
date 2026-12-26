import type { SdlcPhaseKey } from "@/shared/sdlc";

/**
 * Deterministic specialist-relevance scoring for the report run (extracted verbatim
 * from `deepagent-reports.ts` so that file stays within its size ratchet; behavior
 * is unchanged). Pure: no persistence, no framework imports.
 */

const PHASE_TERMS: Record<SdlcPhaseKey, readonly string[]> = {
  planning: ["roadmap", "strategy", "product", "requirements", "scope", "planning"],
  analysis: ["requirements", "product", "research", "data", "analysis", "stakeholder"],
  design: ["architecture", "design", "backend", "frontend", "cloud", "security", "ux"],
  coding: ["engineering", "backend", "frontend", "api", "data", "security", "implementation"],
  testing: ["test", "quality", "automation", "qa", "security", "validation"],
  deployment: ["deployment", "devops", "cloud", "infrastructure", "release", "security"],
  maintenance: ["operations", "support", "reliability", "security", "quality", "engineering"],
};

const INTENT_STOPWORDS = new Set([
  "and", "the", "for", "with", "from", "this", "that", "what", "when", "where", "which", "into", "your", "their",
  "phase", "project", "review", "reviews", "reviewer", "reviewers", "evidence", "deliverable", "activities", "activity",
  "goal", "focus", "main", "show", "shows", "identify", "identify", "should", "must", "only", "missing", "report",
]);

function words(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((token) => token.length >= 3 && !INTENT_STOPWORDS.has(token)));
}

function overlapCount(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  let count = 0;
  for (const word of left) if (right.has(word)) count += 1;
  return count;
}

export interface SpecialistScoreInput {
  phase: SdlcPhaseKey;
  intent: string;
  candidate: {
    title: string;
    department: string;
    skills: ReadonlyArray<{ name: string; slug: string | null; definition: string }>;
  };
}

/** Deterministic relevance score using only a bounded phase/task intent and DB profile fields. */
export function scoreDeepAgentSpecialist(input: SpecialistScoreInput): number {
  const intentTokens = words(input.intent);
  for (const token of PHASE_TERMS[input.phase]) intentTokens.add(token);
  const roleTokens = words(`${input.candidate.title} ${input.candidate.department}`);
  const skillNameTokens = words(input.candidate.skills.map((skill) => `${skill.name} ${skill.slug ?? ""}`).join(" "));
  const skillDefinitionTokens = words(input.candidate.skills.map((skill) => skill.definition.slice(0, 500)).join(" "));
  return overlapCount(roleTokens, intentTokens) * 4
    + overlapCount(skillNameTokens, intentTokens) * 6
    + overlapCount(skillDefinitionTokens, intentTokens) * 2;
}
