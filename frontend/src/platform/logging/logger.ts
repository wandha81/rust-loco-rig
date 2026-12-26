/**
 * N3.3 — structured, redacted logger. One JSON object per line, one subsystem per logger.
 *
 * Redaction reuses the shared primitives (`shared/redaction`): secret-shaped keys are masked whatever
 * their value, credential-shaped strings are masked wherever they appear, and nested values are
 * depth-capped so a hostile or circular object cannot blow up a log line. Errors are reduced to their
 * name and a bounded, redacted message; stacks are never written. Pure formatting; the sink is injected
 * so tests never touch process streams.
 */
import { isSecretShapedKey, PREVIEW_MASK } from "@/shared/redaction";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;
/** A sink receives the finished line and its level so the default can route streams like `console` does. */
export type LogSink = (line: string, level: LogLevel) => void;

const MAX_DEPTH = 6;
const MAX_STRING = 500;
const CREDENTIAL_SHAPED = /\b(?:Bearer\s+\S+|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|AKIA)[\w-]{8,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/gi;

function redactString(value: string): string {
  return value.replace(CREDENTIAL_SHAPED, PREVIEW_MASK).slice(0, MAX_STRING);
}

function redactValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return PREVIEW_MASK;
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redactValue(item, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 50)) {
      out[redactString(key)] = isSecretShapedKey(key) ? PREVIEW_MASK : redactValue(item, depth + 1);
    }
    return out;
  }
  return PREVIEW_MASK;
}

export function formatLogLine(input: {
  level: LogLevel;
  subsystem: string;
  event: string;
  fields?: LogFields;
  now: Date;
}): string {
  const record = {
    ts: input.now.toISOString(),
    level: input.level,
    subsystem: redactString(input.subsystem).slice(0, 64),
    event: redactString(input.event).slice(0, 120),
    ...(input.fields ? (redactValue(input.fields, 0) as LogFields) : {}),
  };
  return JSON.stringify(record);
}

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

/**
 * Default sink. Mirrors `console` stream routing so operators see no change: info/debug go to
 * stdout, warn/error go to stderr.
 */
const defaultSink: LogSink = (line, level) => {
  const stream = level === "info" || level === "debug" ? process.stdout : process.stderr;
  stream.write(`${line}\n`);
};

export function createLogger(subsystem: string, sink: LogSink = defaultSink, now: () => Date = () => new Date()): Logger {
  const emit = (level: LogLevel) => (event: string, fields?: LogFields) => {
    sink(formatLogLine({ level, subsystem, event, fields, now: now() }), level);
  };
  return {
    debug: emit("debug"),
    info: emit("info"),
    warn: emit("warn"),
    error: emit("error"),
  };
}
