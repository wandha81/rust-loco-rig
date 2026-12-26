/**
 * Pure helpers for the tool-approval preview (PR C).
 *
 * No database, no filesystem, no `server-only`: the approval page, the derived preview builder
 * and the fixture tests all share these rules, so masking and bounds cannot drift between them.
 * Everything here is deterministic and bounded — a preview never grows without a cap.
 */
import { PREVIEW_MASK, SECRET_SHAPED_KEY, isSecretShapedKey } from "@/shared/redaction";

export { PREVIEW_MASK, SECRET_SHAPED_KEY, isSecretShapedKey };

/** Hard caps for one approval preview. A cap hit sets `truncated`, it never silently grows. */
export const PREVIEW_MAX_LINES = 40;
export const PREVIEW_MAX_CHARS = 8_000;
export const PREVIEW_MAX_VALUE_CHARS = 200;
export const PREVIEW_MAX_DIFF_LINES = 40;
export const PREVIEW_MAX_DEPTH = 3;


/**
 * Replace every secret-shaped value with the mask, to a bounded depth. Arrays and objects are
 * rebuilt rather than mutated, and a cyclic or over-deep value is replaced by the mask.
 */
export function maskSecretShaped(value: unknown, depth = 0): unknown {
  if (depth > PREVIEW_MAX_DEPTH) return PREVIEW_MASK;
  if (Array.isArray(value)) return value.map((item) => maskSecretShaped(item, depth + 1));
  if (value && typeof value === "object") {
    const masked: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      masked[key] = isSecretShapedKey(key) ? PREVIEW_MASK : maskSecretShaped(item, depth + 1);
    }
    return masked;
  }
  return value;
}

/** One bounded, human-readable value. Strings are quoted; everything else is JSON-ish. */
export function formatValue(value: unknown, maxChars = PREVIEW_MAX_VALUE_CHARS): string {
  let text: string;
  if (value === undefined) text = "(not set)";
  else if (value === null) text = "null";
  else if (typeof value === "string") text = JSON.stringify(value);
  else {
    try {
      text = JSON.stringify(value) ?? String(value);
    } catch {
      text = "(unserialisable)";
    }
  }
  return text.length > maxChars ? `${text.slice(0, Math.max(0, maxChars - 1))}…` : text;
}

/** Cut a rendered preview to its line and character caps. */
export function boundPreview(
  lines: readonly string[],
  maxLines = PREVIEW_MAX_LINES,
  maxChars = PREVIEW_MAX_CHARS,
): { lines: string[]; truncated: boolean } {
  let truncated = false;
  let kept = lines.slice(0, maxLines);
  if (kept.length < lines.length) truncated = true;
  let used = 0;
  const bounded: string[] = [];
  for (const line of kept) {
    const cost = line.length + 1;
    if (used + cost > maxChars) {
      truncated = true;
      break;
    }
    bounded.push(line);
    used += cost;
  }
  kept = bounded;
  return { lines: kept, truncated };
}

/** The first `maxLines` lines of a text body, with a truncation flag. */
export function firstLines(text: string, maxLines = PREVIEW_MAX_LINES): { lines: string[]; truncated: boolean } {
  const all = text.replace(/\r\n/g, "\n").split("\n");
  // A trailing newline is not an extra line of content.
  if (all.length > 1 && all[all.length - 1] === "") all.pop();
  const lines = all.slice(0, maxLines);
  return { lines, truncated: all.length > maxLines };
}

/**
 * A deliberately small line diff: it walks both texts once and emits `-`/`+`/` ` lines for the
 * common prefix and suffix plus the replaced middle. It is not a minimal diff; it is a bounded,
 * predictable one an approver can read.
 */
export function boundedDiff(
  current: string,
  proposed: string,
  maxLines = PREVIEW_MAX_DIFF_LINES,
): { lines: string[]; truncated: boolean } {
  const before = current.replace(/\r\n/g, "\n").split("\n");
  const after = proposed.replace(/\r\n/g, "\n").split("\n");
  if (before.length > 1 && before[before.length - 1] === "") before.pop();
  if (after.length > 1 && after[after.length - 1] === "") after.pop();

  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix
    && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removed = before.slice(prefix, before.length - suffix);
  const added = after.slice(prefix, after.length - suffix);
  const lines = [
    ...before.slice(0, prefix).map((line) => `  ${line}`),
    ...removed.map((line) => `- ${line}`),
    ...added.map((line) => `+ ${line}`),
    ...before.slice(before.length - suffix).map((line) => `  ${line}`),
  ];
  const bounded = lines.slice(0, maxLines);
  return { lines: bounded, truncated: lines.length > maxLines };
}

/** A command-shaped one-line summary of a file path, never an absolute path. */
export function safeRelativePath(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const normalised = value.replace(/\\/g, "/");
  if (normalised.startsWith("/") || /^[a-zA-Z]:/.test(normalised)) return null;
  if (normalised.split("/").includes("..")) return null;
  return normalised;
}
/**
 * Bounded, credential-free approval copy shared by the email and Telegram challenge deliveries.
 *
 * The same sentences describe a pending request on every channel: the tool name and version, who
 * asked, and a short summary. Arguments, file bodies, database rows and bearer values never enter
 * this module.
 */
export const TOOL_APPROVAL_SUMMARY_MAX = 120;
export const TOOL_APPROVAL_TITLE_MAX = 200;
export const TELEGRAM_APPROVAL_TEXT_MAX = 1_000;

/** A short, safe description of a pending request. Never includes arguments or a bearer. */
export function approvalSummary(toolName: string, principalName: string): string {
  const summary = `${principalName || "A bot"} requests ${toolName}.`;
  return summary.length > TOOL_APPROVAL_SUMMARY_MAX
    ? `${summary.slice(0, TOOL_APPROVAL_SUMMARY_MAX - 1)}…`
    : summary;
}

/** A bounded title for a delivery record or a Telegram message. */
export function approvalTitle(toolName: string, toolVersion: number): string {
  return `Approval required: ${toolName} v${toolVersion}`.slice(0, TOOL_APPROVAL_TITLE_MAX);
}

/** The plain-text Telegram notice. No Markdown/HTML is used, so names cannot inject formatting. */
export function telegramApprovalText(input: {
  toolName: string;
  toolVersion: number;
  principalName: string;
  expiresAt: Date;
  reviewUrl?: string;
}): string {
  const lines = [
    approvalTitle(input.toolName, input.toolVersion),
    `Requested by: ${input.principalName || "A bot"}`,
    `Expires: ${input.expiresAt.toISOString()}`,
    "",
    "Nothing runs until you press a button. Approve only if you expected this request.",
    input.reviewUrl ? `Review in RIMORA: ${input.reviewUrl}` : "Review it on the Tool approvals page in RIMORA.",
  ];
  return lines.join("\n").slice(0, TELEGRAM_APPROVAL_TEXT_MAX);
}
