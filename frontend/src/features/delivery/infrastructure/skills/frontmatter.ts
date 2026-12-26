import { parseDocument } from "yaml";
import { isSkillSlug, MAX_SKILL_CATEGORY, MAX_SKILL_FILE_BYTES } from "@/features/knowledge";
import { isSdlcPhaseKey } from "@/shared/sdlc";

/**
 * AgentSkills (agentskills.io) frontmatter parity, additively layered over the legacy RIMORA
 * skill model (CR 20261204T165020Z PR C, option C2). The six normative spec fields are
 * `name`, `description`, `license`, `compatibility`, `metadata` and `allowed-tools`; any other
 * top-level key is rejected. RIMORA's legacy routing metadata (category, sdlc_phases,
 * recommended_tools) survives inside the spec `metadata` map as string values.
 *
 * Authority invariant: `allowed-tools` and every `metadata` value are advisory data. They are
 * stored for display only, are never parsed into grants, and are never consulted by
 * `policy.decide` — a skill can never widen a bot's tool surface.
 *
 * Every failure carries a user-facing message: upload validation surfaces it as field-level
 * feedback on the skills console, while `skills:sync` replaces it with its own bundle-scoped
 * error. There is exactly one validator — `parseSkillUpload` only pre-checks the raw upload
 * envelope and then delegates to `parseSkillBundle`.
 */
const invalid = (message = "Invalid skill frontmatter or body.") => new Error(message);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const allowed = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));
const bounded = (value: unknown, max: number): value is string => typeof value === "string" && !!value.trim() && value.length <= max;
const list = (value: unknown, check: (item: unknown) => boolean): value is string[] => Array.isArray(value) && value.length <= 32 && value.every(check) && new Set(value).size === value.length;

const SPEC_KEYS: string[] = ["name", "description", "license", "compatibility", "metadata", "allowed-tools"];
const MAX_SPEC_DESCRIPTION = 1024;
const MAX_LICENSE = 200;
const MAX_COMPATIBILITY = 500;
const MAX_ALLOWED_TOOLS = 500;
const MAX_METADATA_ENTRIES = 32;
const MAX_METADATA_KEY = 64;
const MAX_METADATA_VALUE = 1024;
const MAX_BODY_LINES = 500; // AgentSkills spec: SKILL.md body stays under 500 lines.
const MAX_FRONTMATTER_CHARS = 8000;
const MAX_BODY_CHARS = 32000;

/** The AgentSkills SKILL.md envelope: `---` frontmatter fence, then a Markdown body. */
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/;

export interface ParsedSkillMetadata {
  category: string;
  sdlcPhases: string[];
  recommendedTools: string[];
  /** Every spec `metadata` entry, string-valued, exactly as authored (advisory). */
  entries: Record<string, string>;
}

export function parseSkillBundle(slug: string, raw: string, registeredTools: ReadonlySet<string>) {
  if (!isSkillSlug(slug)) throw invalid("The skill name must be 1-64 lowercase letters, numbers or hyphens.");
  if (Buffer.byteLength(raw) > MAX_SKILL_FILE_BYTES) throw invalid(`SKILL.md must be ${MAX_SKILL_FILE_BYTES} bytes or smaller.`);
  if (raw.includes("\0")) throw invalid("SKILL.md must not contain NUL bytes.");
  const match = FRONTMATTER.exec(raw);
  if (!match) throw invalid("SKILL.md must start with YAML frontmatter between --- lines.");
  if (match[1].length > MAX_FRONTMATTER_CHARS) throw invalid(`The frontmatter block must stay under ${MAX_FRONTMATTER_CHARS} characters.`);
  if (!match[2].trim()) throw invalid("SKILL.md needs a Markdown body after the frontmatter.");
  if (match[2].length > MAX_BODY_CHARS) throw invalid(`The SKILL.md body must stay under ${MAX_BODY_CHARS} characters.`);
  const parsed = parseDocument(match[1], { uniqueKeys: true, schema: "core" });
  if (parsed.errors.length || parsed.warnings.length) throw invalid("The YAML frontmatter could not be parsed.");
  let doc: unknown;
  try { doc = parsed.toJS({ maxAliasCount: 0 }); } catch { throw invalid("The YAML frontmatter could not be parsed."); }
  if (!record(doc) || !allowed(doc, SPEC_KEYS)) throw invalid(`The frontmatter may only use these keys: ${SPEC_KEYS.join(", ")}.`);
  if (!record(doc) || !("name" in doc) || !("description" in doc)) throw invalid("The frontmatter must include both name and description.");

  // `name`: NFKC-stable, 1-64, lowercase/digits/hyphens without consecutive or edge hyphens
  // (the same grammar as isSkillSlug), and identical to the directory slug.
  const name = doc.name;
  if (typeof name !== "string" || name.normalize("NFKC") !== name || !isSkillSlug(name) || name !== slug) {
    throw invalid("name must be 1-64 lowercase letters, numbers or hyphens (no leading, trailing or consecutive hyphens) and match the skill's directory name.");
  }

  // `description`: 1-1024 for the spec field; the legacy `definition` prompt cap is applied at sync.
  if (!bounded(doc.description, MAX_SPEC_DESCRIPTION)) throw invalid(`description is required and must be at most ${MAX_SPEC_DESCRIPTION} characters.`);

  // Optional spec strings; nothing here carries authority.
  if ("license" in doc && !bounded(doc.license, MAX_LICENSE)) throw invalid(`license must be at most ${MAX_LICENSE} characters when provided.`);
  if ("compatibility" in doc && !bounded(doc.compatibility, MAX_COMPATIBILITY)) throw invalid(`compatibility must be at most ${MAX_COMPATIBILITY} characters when provided.`);
  if ("allowed-tools" in doc) {
    const allowedTools = doc["allowed-tools"];
    if (typeof allowedTools !== "string" || allowedTools.length > MAX_ALLOWED_TOOLS
      || /[\r\n\0]/.test(allowedTools)) throw invalid(`allowed-tools must be a single line of at most ${MAX_ALLOWED_TOOLS} characters.`);
  }

  // `metadata`: string → string map. The legacy RIMORA keys keep their meaning as string values;
  // `sdlc_phases` / `recommended_tools` are comma-or-space separated lists. Unknown keys are
  // stored opaquely in metadata_json and never interpreted.
  const meta = "metadata" in doc ? doc.metadata : {};
  if (!record(meta) || Object.keys(meta).length > MAX_METADATA_ENTRIES) throw invalid(`metadata must be a string-to-string map with at most ${MAX_METADATA_ENTRIES} entries.`);
  const entries: Record<string, string> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (!key || key.length > MAX_METADATA_KEY || typeof value !== "string" || value.length > MAX_METADATA_VALUE) {
      throw invalid("metadata must map short keys to strings of at most 1024 characters.");
    }
    entries[key] = value;
  }
  const category = typeof entries.category === "string" && entries.category.trim() ? entries.category : "General";
  if (category.length > MAX_SKILL_CATEGORY) throw invalid(`metadata.category must be at most ${MAX_SKILL_CATEGORY} characters.`);
  const sdlcPhases = (entries.sdlc_phases ?? "").split(/[,\s]+/).filter(Boolean);
  if (!list(sdlcPhases, isSdlcPhaseKey)) throw invalid("metadata.sdlc_phases must list known SDLC phases.");
  const recommendedTools = (entries.recommended_tools ?? "").split(/[,\s]+/).filter(Boolean);
  if (!list(recommendedTools, (item) => typeof item === "string" && registeredTools.has(item))) {
    throw invalid("metadata.recommended_tools may only name registered tools (advisory — it never grants permissions).");
  }

  // Body: bounded by chars (RIMORA cap) and by the spec's 500-line ceiling.
  const bodyLines = match[2].trim().split(/\r?\n/);
  if (bodyLines.length >= MAX_BODY_LINES) throw invalid(`The SKILL.md body must stay under ${MAX_BODY_LINES} lines.`);

  return {
    slug,
    description: doc.description.trim(),
    specDescription: doc.description.trim(),
    license: typeof doc.license === "string" ? doc.license.trim() : null,
    compatibility: typeof doc.compatibility === "string" ? doc.compatibility.trim() : null,
    /** Opaque advisory string (`allowed-tools`); display only, never a grant. */
    allowedTools: typeof doc["allowed-tools"] === "string" ? doc["allowed-tools"].trim() : null,
    metadata: {
      category: category.trim(),
      sdlcPhases,
      recommendedTools,
      entries,
    } satisfies ParsedSkillMetadata,
    playbookMarkdown: match[2].trim(),
    /** The exact SKILL.md text this bundle was parsed from — what gets stored on disk. */
    rawSkillMd: raw,
  };
}

/**
 * Server-side validation for an uploaded SKILL.md: bounds and encoding of the raw envelope
 * first (size, NUL, UTF-8 replacement characters), then the canonical AgentSkills `name`
 * (which becomes the skill's slug and filesystem directory), then the full bundle rules.
 * The returned `slug` is the only input allowed to influence where the file is written.
 */
export function parseSkillUpload(raw: unknown, registeredTools: ReadonlySet<string>) {
  if (typeof raw !== "string" || !raw.length) throw invalid("Choose a non-empty SKILL.md file.");
  if (Buffer.byteLength(raw) > MAX_SKILL_FILE_BYTES) throw invalid(`SKILL.md must be ${MAX_SKILL_FILE_BYTES} bytes or smaller.`);
  if (raw.includes("\0")) throw invalid("SKILL.md must not contain NUL bytes.");
  if (raw.includes("\uFFFD")) throw invalid("SKILL.md must be valid UTF-8 text (it contains decoding errors).");
  const match = FRONTMATTER.exec(raw);
  if (!match) throw invalid("SKILL.md must start with YAML frontmatter between --- lines.");
  const parsed = parseDocument(match[1], { uniqueKeys: true, schema: "core" });
  if (parsed.errors.length || parsed.warnings.length) throw invalid("The YAML frontmatter could not be parsed.");
  let doc: unknown;
  try { doc = parsed.toJS({ maxAliasCount: 0 }); } catch { throw invalid("The YAML frontmatter could not be parsed."); }
  if (!record(doc)) throw invalid("The frontmatter must be a YAML mapping.");
  const name = doc.name;
  if (typeof name !== "string" || !name.trim()) throw invalid("The frontmatter must include a name.");
  if (name.normalize("NFKC") !== name || !isSkillSlug(name)) {
    throw invalid("name must be 1-64 lowercase letters, numbers or hyphens (no leading, trailing or consecutive hyphens).");
  }
  return parseSkillBundle(name, raw, registeredTools);
}

/**
 * The trimmed Markdown body of a complete SKILL.md document (frontmatter + body), or null
 * when the text has no valid envelope or no body. Used wherever a stored file must be
 * compared against a parsed bundle's body without re-validating the whole document.
 */
export function skillBodyOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = FRONTMATTER.exec(raw);
  if (!match || !match[2].trim() || match[2].length > MAX_BODY_CHARS) return null;
  return match[2].trim();
}

export function deriveSkillSlug(name: string): string {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64).replace(/-$/, "");
}
