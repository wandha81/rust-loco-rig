/** Skill/context DTOs shared by the knowledge feature, staff pages and legacy lib readers (moved from the lib/types hub in WP4 slice 4e). */
import type { Rank } from "@/shared/rank";

export interface SkillDTO {
  id: number;
  name: string;
  category: string;
  /** How a bot should apply the skill. Included in every prompt that mentions the skill. */
  definition: string;
  /** How many bots currently carry the skill. */
  agentCount: number;
  /** AgentSkills spec fields (display only); null until the skill's first `skills:sync`. */
  slug?: string | null;
  license?: string | null;
  compatibility?: string | null;
  /** Advisory `allowed-tools` string from the bundle; never consulted for authorization. */
  allowedTools?: string | null;
  /** Relative `<slug>/SKILL.md` reference under the skills root; null while the body is still database-backed. */
  skillFilePath?: string | null;
}

/** One Markdown context document, scoped to a rung of the company ladder. */
export interface ContextDocumentDTO {
  id: number;
  title: string;
  /** Markdown body, authored by the CEO in Context management. */
  body: string;
  /**
   * The most junior rank that may read it. A context written for `manager` is visible to
   * managers and everyone above them, never to officers or staff.
   */
  audience: Rank;
  authorId: number | null;
  authorName: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * The workspace-wide context every bot receives, composed from live records.
 * `notes` is the CEO-authored Markdown preamble; the other flags choose which live
 * sections (projects, formal activity, meetings) are included.
 */
export interface SharedContextDTO {
  notes: string;
  includeProjects: boolean;
  includeActivity: boolean;
  includeMeetings: boolean;
  updatedAt: string | null;
}
