import { ENV_SCHEMA, type EnvVarSpec } from "./env-schema";

/**
 * Warn-only validation of the environment against the typed schema (N3.4, CR §11.7).
 * Pure: takes the environment as data and returns findings. It never throws, never stops boot,
 * and never echoes a `secret` value. Unknown-name findings echo the variable NAME only.
 */
export type EnvIssueCode = "no-effect" | "not-integer" | "not-url" | "not-uri" | "not-in-enum" | "unknown-name";

export interface EnvIssue {
  readonly name: string;
  readonly code: EnvIssueCode;
  readonly message: string;
}

/** Values people commonly write for "on". A flag that does not accept one of these silently does nothing. */
const TRUTHY_LOOKING = new Set(["1", "true", "yes", "on", "y", "t", "enabled"]);

/** The literal values each flag kind accepts, exactly as its reader compares them. */
const ACCEPTED: Partial<Record<EnvVarSpec["kind"], readonly string[]>> = {
  "flag-one": ["1"],
  "flag-true": ["true"],
  "flag-channel": ["1", "true", "yes"],
};

/** Name prefixes that belong to this application. An unknown name with one of these is a likely typo. */
const OWNED_PREFIXES = [
  "TOOL_", "SANDBOX", "SDLC_", "MCP_", "CEO_", "DEEPAGENT_", "EMPLOYEE_", "AGENT_SWARM_", "GOOGLE_DRIVE_",
  "JIRA_", "GITHUB_", "RASQ_", "OTEL_", "RIMORA_", "CONTEXT_PREP_", "TELEGRAM_", "WHATSAPP_", "EMAIL_",
  "DISCORD_", "MEETING_", "SIDECAR_", "PROJECT_DELEGATION_", "AI_", "NEXT_PUBLIC_", "APPROVAL_", "UNIFIED_DELEGATION_",
];

type EnvLike = Readonly<Record<string, string | undefined>>;

export function validateEnv(env: EnvLike, schema: readonly EnvVarSpec[] = ENV_SCHEMA): EnvIssue[] {
  const byName = new Map(schema.map((spec) => [spec.name, spec] as const));
  const issues: EnvIssue[] = [];

  for (const spec of schema) {
    const raw = env[spec.name];
    if (raw === undefined || raw === "") continue;
    const issue = checkValue(spec, raw);
    if (issue) issues.push({ name: spec.name, ...issue });
  }

  for (const name of Object.keys(env)) {
    if (byName.has(name) || env[name] === undefined) continue;
    if (!OWNED_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
    const near = nearestName(name, byName.keys());
    issues.push({
      name,
      code: "unknown-name",
      message: near ? `not in the schema; did you mean ${near}?` : "not in the schema",
    });
  }
  return issues;
}

function checkValue(spec: EnvVarSpec, raw: string): { code: EnvIssueCode; message: string } | null {
  const accepted = ACCEPTED[spec.kind];
  if (accepted) {
    if (accepted.includes(raw)) return null;
    if (TRUTHY_LOOKING.has(raw.trim().toLowerCase())) {
      return { code: "no-effect", message: `set to "${raw}", which this flag does not accept; only ${accepted.map((v) => `"${v}"`).join(", ")} enables it` };
    }
    return null;
  }
  switch (spec.kind) {
    case "int":
      return /^\d+$/.test(raw.trim())
        ? null
        : { code: "not-integer", message: "expected a whole number; the reader falls back to its default for values it cannot use" };
    case "url":
      return isHttpUrl(raw.trim()) ? null : { code: "not-url", message: "expected an absolute http(s) URL" };
    case "uri":
      return /^[a-z][a-z0-9+.-]*:/i.test(raw.trim()) ? null : { code: "not-uri", message: "expected a URI with a scheme" };
    case "enum":
      return (spec.values ?? []).includes(raw)
        ? null
        : { code: "not-in-enum", message: `expected one of ${(spec.values ?? []).map((v) => `"${v}"`).join(", ")}` };
    case "flag-ceo":
    case "secret":
    case "list":
    case "path":
    case "text":
    case "system":
      return null;
    default:
      return null;
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** The closest schema name within two edits, or null. Used only for the typo hint. */
function nearestName(name: string, candidates: Iterable<string>): string | null {
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of candidates) {
    const d = editDistance(name, candidate, bestDistance);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) >= limit) return limit;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}
