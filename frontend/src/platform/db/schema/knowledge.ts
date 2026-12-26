import {
  index,
  integer,
  sqliteTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";
import { agents } from "./agents";

export const skills = sqliteTable("skills", {
  id: autoIncrementId(),
  name: text("name").notNull().unique(),
  category: text("category").notNull().default("General"),
  // How the bot should use the skill. Written into every prompt that mentions the skill,
  // so the CEO can tune behaviour without editing personas one by one.
  definition: text("definition").notNull().default(""),
  slug: text("slug"),
  playbookMarkdown: text("playbook_markdown"),
  recommendedTools: text("recommended_tools", { mode: "json" }).$type<string[]>(),
  sdlcPhases: text("sdlc_phases", { mode: "json" }).$type<string[]>(),
  playbookAudience: text("playbook_audience"),
  // AgentSkills (agentskills.io) spec fields, filled by `npm run skills:sync`. All nullable:
  // legacy rows keep null spec fields until their next sync, and nothing here grants authority
  // — `allowed_tools` in particular is an opaque advisory string, never consulted by policy.
  license: text("license"),
  compatibility: text("compatibility"),
  allowedTools: text("allowed_tools"),
  metadataJson: text("metadata_json"),
  specDescription: text("spec_description"),
  /**
   * Relative path of this skill's SKILL.md beneath the configured skills root
   * (`SKILLS_ROOT`, default `<cwd>/data/skills`). Always `<slug>/SKILL.md` — derived from the
   * canonical AgentSkills name, never from display text. When set, the file is the source of
   * truth for the playbook body and `playbook_markdown` stays NULL (no stale second copy);
   * NULL keeps the legacy in-database body until the storage backfill moves it to a file.
   */
  skillFilePath: text("skill_file_path"),
}, (t) => [uniqueIndex("skills_slug_idx").on(t.slug)]);

/**
 * Bundled read-only resources for a synced skill (`references/`, `assets/`, `scripts/` under the
 * skill directory), tier-3 of the progressive-disclosure surface. `content_text` holds the UTF-8
 * file body; paths are slash-relative to the skill directory and validated by the sync scanner.
 */
export const skillResources = sqliteTable("skill_resources", {
  id: autoIncrementId(),
  skillId: integer("skill_id").notNull().references(() => skills.id, { onDelete: "cascade" }),
  relativePath: text("relative_path").notNull(),
  kind: text("kind").notNull(), // references | assets | scripts
  contentText: text("content_text").notNull(),
  contentSha256: text("content_sha256").notNull(),
  byteLength: integer("byte_length").notNull(),
  updatedAt: currentTimestampMs("updated_at"),
}, (t) => [uniqueIndex("skill_resources_skill_path_idx").on(t.skillId, t.relativePath)]);

export const agentSkills = sqliteTable(
  "agent_skills",
  {
    agentId: integer("agent_id")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    skillId: integer("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.skillId] })],
);

/**
 * Workspace context documents, authored by the CEO and scoped to the company ladder.
 *
 * `audience` is the most junior rank that may read the document: a context written for
 * `manager` is visible to managers and every rank above them, never to officers or staff.
 * Bodies are Markdown. The shared context (see `assistant_settings.shared_context`) is
 * composed from live workspace records for every bot and is not a row here.
 */
export const contextDocuments = sqliteTable(
  "context_documents",
  {
    id: autoIncrementId(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** ceo | cfo | cto | coo | director | vp | gm | manager | officer | staff */
    audience: text("audience").notNull().default("staff"),
    authorId: integer("author_id").references(() => agents.id, { onDelete: "set null" }),
    authorName: text("author_name").notNull().default(""),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [index("context_documents_audience_idx").on(t.audience)],
);
