/**
 * Pure helpers for the read-only operator CLI (PR D).
 *
 * No database, no filesystem, no `@/` alias, no `server-only` — only relative sibling modules
 * (`./cli-redact`, `./cli-dto`). That keeps the argument parser, the redaction rules, the DTO
 * allowlists and the output envelope testable in isolation, and it makes it visible in review
 * that this module cannot reach a tool, a request writer or a network client.
 *
 * The CLI is an inspection adapter. Every DTO below is built by naming its fields explicitly —
 * never by spreading a row — so a new column cannot leak by accident.
 */


export {
  MAX_SUMMARY_CHARS,
  MAX_IDENTITY_CHARS,
  SECRET_SHAPED_KEY,
  redactCliText,
  redactCliValue,
  boundedHash,
  toIsoString,
  CLI_MASK,
} from "./cli-redact";
export {
  safeHealthDTO,
  safeToolDTO,
  safeRequestListDTO,
  safeRequestShowDTO,
  safeEventDTO,
} from "./cli-dto";
export type {
  CliHealthDTO,
  CliToolDTO,
  CliRequestListDTO,
  CliRequestShowDTO,
  CliEventDTO,
} from "./cli-dto";

export const CLI_SCHEMA_VERSION = 1;

/** Exit codes are part of the contract; `health` always exits `ok`. */
export const CLI_EXIT = { ok: 0, internal: 1, usage: 2, notConfigured: 3, notFound: 4 } as const;
export type CliExitCode = (typeof CLI_EXIT)[keyof typeof CLI_EXIT];

export const DEFAULT_REQUEST_LIMIT = 20;
export const MIN_REQUEST_LIMIT = 1;
export const MAX_REQUEST_LIMIT = 50;

export const CLI_USAGE =
  "Usage: rimora-tool <health | tools list | requests list | request show <id> | audit show <id>> [--json] [--limit N]";
export const CLI_DISABLED_MESSAGE = "Tool harness disabled.";
export const CLI_INTERNAL_MESSAGE = "The command failed. Nothing was changed.";
export const CLI_NOT_FOUND_MESSAGE = "No tool request with that id.";
export const CLI_IDENTITY_MESSAGE = "This CLI never accepts a caller identity.";
export const CLI_READ_ONLY_MESSAGE = "This CLI is read-only; that command is not available.";
export const CLI_UNKNOWN_OPTION_MESSAGE = "Unknown option.";
export const CLI_BAD_LIMIT_MESSAGE = "--limit must be a whole number.";
export const CLI_BAD_REQUEST_ID_MESSAGE = "That is not a request id.";

export type CliCommand = "health" | "tools list" | "requests list" | "request show" | "audit show";

export interface CliInvocation {
  command: CliCommand;
  json: boolean;
  /** Already clamped to 1…50; only meaningful for `requests list`. */
  limit: number;
  requestId: string | null;
}

export type CliErrorCode = "usage" | "disabled" | "not_found" | "internal";

/** Commands a read-only inspector must refuse by name, not by accident. */
const REJECTED_COMMANDS = new Set([
  "mcp",
  "serve",
  "listen",
  "approve",
  "reject",
  "decide",
  "run",
  "exec",
  "execute",
  "submit",
  "apply",
  "write",
  "cancel",
]);

/** Options that would let a caller claim an identity. The CLI has no identity to claim. */
const IDENTITY_OPTIONS = ["--actor-id", "--principal", "--as", "--email", "--telegram-id"];

const REQUEST_ID_SHAPE = /^[A-Za-z0-9._:-]{4,128}$/;

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

function usage(message: string): CliUsageError {
  return new CliUsageError(message);
}

function requireRequestId(value: string | undefined): string {
  if (!value || !REQUEST_ID_SHAPE.test(value)) throw usage(CLI_BAD_REQUEST_ID_MESSAGE);
  return value;
}

function requireNoExtra(extra: readonly string[]): void {
  if (extra.length > 0) throw usage(CLI_USAGE);
}

/**
 * Parse `process.argv.slice(2)`. Throws `CliUsageError` for anything this CLI does not do:
 * unknown commands and options, identity options, and every mutating verb.
 */
export function parseCliArgs(argv: readonly string[]): CliInvocation {
  const positional: string[] = [];
  let json = false;
  let limit: number | null = null;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--limit" || arg.startsWith("--limit=")) {
      const raw = arg === "--limit" ? argv[index + 1] : arg.slice("--limit=".length);
      if (arg === "--limit") index += 1;
      if (raw === undefined || raw === "") throw usage(CLI_BAD_LIMIT_MESSAGE);
      const parsed = Number(raw);
      if (!Number.isSafeInteger(parsed)) throw usage(CLI_BAD_LIMIT_MESSAGE);
      limit = parsed;
      continue;
    }
    if (IDENTITY_OPTIONS.some((option) => arg === option || arg.startsWith(`${option}=`))) {
      throw usage(CLI_IDENTITY_MESSAGE);
    }
    if (arg.startsWith("-")) throw usage(CLI_UNKNOWN_OPTION_MESSAGE);
    positional.push(arg);
  }

  const [first, second, third, ...rest] = positional;
  if (!first) throw usage(CLI_USAGE);
  if (REJECTED_COMMANDS.has(first.toLowerCase())) throw usage(CLI_READ_ONLY_MESSAGE);

  let command: CliCommand;
  let requestId: string | null = null;

  if (first === "health") {
    requireNoExtra([second, third, ...rest].filter((part): part is string => part !== undefined));
    command = "health";
  } else if (first === "tools" && second === "list") {
    requireNoExtra([third, ...rest].filter((part): part is string => part !== undefined));
    command = "tools list";
  } else if (first === "requests" && second === "list") {
    requireNoExtra([third, ...rest].filter((part): part is string => part !== undefined));
    command = "requests list";
  } else if (first === "request" && second === "show") {
    requestId = requireRequestId(third);
    requireNoExtra(rest);
    command = "request show";
  } else if (first === "audit" && second === "show") {
    requestId = requireRequestId(third);
    requireNoExtra(rest);
    command = "audit show";
  } else {
    throw usage(CLI_USAGE);
  }

  if (limit !== null && command !== "requests list") throw usage(CLI_USAGE);
  const clamped = Math.min(Math.max(limit ?? DEFAULT_REQUEST_LIMIT, MIN_REQUEST_LIMIT), MAX_REQUEST_LIMIT);

  return { command, json, limit: clamped, requestId };
}

/* ------------------------------------------------------------------ envelope */

export interface CliSuccess<T> {
  schemaVersion: number;
  command: CliCommand;
  ok: true;
  data: T;
  warnings: string[];
}

export interface CliFailure {
  schemaVersion: number;
  command: CliCommand | null;
  ok: false;
  error: { code: CliErrorCode; message: string };
  warnings: string[];
}

export function successEnvelope<T>(command: CliCommand, data: T, warnings: string[] = []): CliSuccess<T> {
  return { schemaVersion: CLI_SCHEMA_VERSION, command, ok: true, data, warnings: [...warnings] };
}

export function failureEnvelope(
  command: CliCommand | null,
  code: CliErrorCode,
  message: string,
  warnings: string[] = [],
): CliFailure {
  return { schemaVersion: CLI_SCHEMA_VERSION, command, ok: false, error: { code, message }, warnings: [...warnings] };
}

/* ------------------------------------------------------------------ redaction */

function describeInline(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "-";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(describeInline).join(", ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}=${describeInline(item)}`)
      .join("  ");
  }
  return String(value);
}

/** The same fields as `--json`, as `label: value` lines, one row per list entry. */
export function formatCliText(data: unknown): string[] {
  if (Array.isArray(data)) {
    if (data.length === 0) return ["(no rows)"];
    return data.map((item, index) => `${index + 1}. ${describeInline(item)}`);
  }
  if (data && typeof data === "object") {
    return Object.entries(data as Record<string, unknown>).map(([key, value]) => `${key}: ${describeInline(value)}`);
  }
  return [describeInline(data)];
}
