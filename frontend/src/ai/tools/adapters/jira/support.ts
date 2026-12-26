import "server-only";
import { requireJiraActiveBot as requireActiveBot, requireJiraProjectManagerBot as requireProjectManagerBot } from "@/features/tooling";
import { InvalidToolArgumentError, type RegisteredTool, type ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { withEgressGuard, type HttpEgressDependencies } from "@/features/tooling";
import { readBoundedResponse } from "@/shared/bounded-response";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";
import { envTrimmed } from "@/platform/config/env";

export const TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{1,15}$/;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{1,15}-[1-9][0-9]{0,7}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function assertJiraEnabled(): void {
  if (!toolCapabilityFlagEnabled("jira")) {
    throw new ToolExecutionError("denied", "Jira capability disabled.");
  }
}

export function jiraBaseUrl(): string {
  const raw = envTrimmed("JIRA_BASE_URL");
  if (!raw) {
    throw new ToolExecutionError("denied", "Jira base URL (JIRA_BASE_URL) is not configured.");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ToolExecutionError("validation", "JIRA_BASE_URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new ToolExecutionError("validation", "JIRA_BASE_URL must not contain credentials.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ToolExecutionError("validation", "JIRA_BASE_URL must use HTTP(S).");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export function jiraApiVersion(): "2" | "3" {
  return envTrimmed("JIRA_API_VERSION") === "2" ? "2" : "3";
}

function jiraAuthHeader(): string {
  const token = envTrimmed("JIRA_API_TOKEN");
  if (!token) {
    throw new ToolExecutionError("denied", "Jira API token (JIRA_API_TOKEN) is not configured.");
  }
  const email = envTrimmed("JIRA_EMAIL");
  const mode = envTrimmed("JIRA_AUTH_MODE").toLowerCase();
  if (mode === "bearer" || (!mode && !email)) {
    return `Bearer ${token}`;
  }
  if (!email) {
    throw new ToolExecutionError("denied", "JIRA_EMAIL is required for basic Jira authentication.");
  }
  return `Basic ${Buffer.from(`${email}:${token}`, "utf8").toString("base64")}`;
}

export function allowedProjects(): Set<string> | null {
  const raw = envTrimmed("JIRA_ALLOWED_PROJECTS");
  if (!raw) return null;
  const set = new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toUpperCase())
      .filter(Boolean),
  );
  return set.size > 0 ? set : null;
}

export function assertProjectKeyAllowed(projectKey: string): void {
  const allowlist = allowedProjects();
  if (allowlist && !allowlist.has(projectKey.toUpperCase())) {
    throw new ToolExecutionError("denied", `Jira project "${projectKey}" is not permitted by JIRA_ALLOWED_PROJECTS.`);
  }
}

export function projectKeyFromIssueKey(issueKey: string): string {
  return issueKey.slice(0, issueKey.indexOf("-"));
}

export function parseProjectKey(value: unknown, label = "projectKey"): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const key = value.trim().toUpperCase();
  if (!PROJECT_KEY_RE.test(key)) {
    throw new InvalidToolArgumentError(`${label} must be 2–16 uppercase letters/digits starting with a letter`);
  }
  return key;
}

export function parseIssueKey(value: unknown, label = "issueKey"): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const key = value.trim().toUpperCase();
  if (!ISSUE_KEY_RE.test(key)) {
    throw new InvalidToolArgumentError(`${label} must match KEY-123 format`);
  }
  return key;
}

export function parseText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new InvalidToolArgumentError(`${label} must contain ${min}–${max} characters`);
  }
  return trimmed;
}

export function parseOptionalDate(value: unknown, label: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !DATE_RE.test(value.trim()) || Number.isNaN(Date.parse(`${value.trim()}T00:00:00Z`))) {
    throw new InvalidToolArgumentError(`${label} must be a valid YYYY-MM-DD date`);
  }
  return value.trim();
}

export function optionalRimoraProject(value: unknown): { rimoraProjectId?: number } {
  if (value === undefined || value === null) return {};
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidToolArgumentError("rimoraProjectId must be a positive whole number");
  }
  return { rimoraProjectId: value };
}

export function parseStringArray(value: unknown, label: string, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new InvalidToolArgumentError(`${label} must be an array of up to ${maxItems} strings`);
  }
  return value.map((item) => parseText(item, `${label}[]`, 1, maxLen));
}

function toAdfDocument(text: string): Record<string, unknown> {
  const paragraphs = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return {
    type: "doc",
    version: 1,
    content: (paragraphs.length ? paragraphs : [text || " "]).map((block) => ({
      type: "paragraph",
      content: [{ type: "text", text: block }],
    })),
  };
}

export function formatRichTextForJira(text: string): unknown {
  return jiraApiVersion() === "2" ? text : toAdfDocument(text);
}

export function extractTextFromJiraField(field: unknown, maxChars = 4_000): string {
  if (typeof field === "string") return field.slice(0, maxChars);
  if (!field || typeof field !== "object") return "";
  const chunks: string[] = [];
  const walk = (node: unknown, depth: number) => {
    if (depth > 8 || chunks.join(" ").length >= maxChars) return;
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    if (typeof obj.text === "string") chunks.push(obj.text);
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) walk(child, depth + 1);
    }
  };
  walk(field, 0);
  return chunks.join(" ").replace(/\s+/g, " ").trim().slice(0, maxChars);
}

export async function jiraRequest<T>(
  method: "GET" | "POST" | "PUT",
  endpointPath: string,
  body: unknown | undefined,
  dependencies?: HttpEgressDependencies,
): Promise<T> {
  assertJiraEnabled();
  const base = jiraBaseUrl();
  const auth = jiraAuthHeader();
  const apiPrefix = `/rest/api/${jiraApiVersion()}`;
  const fullPath = endpointPath.startsWith("/rest/") ? endpointPath : `${apiPrefix}${endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`}`;
  const url = `${base}${fullPath}`;
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);

  return withEgressGuard(url, {
    method,
    headers: {
      accept: "application/json",
      authorization: auth,
      "user-agent": "rimora-jira-mcp/1.0",
      ...(serializedBody !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: serializedBody,
    timeoutMs: TIMEOUT_MS,
  }, async (response) => {
    const bounded = (await readBoundedResponse(response, { maxBytes: MAX_RESPONSE_BYTES, mode: "truncate" })).text;
    let parsed: unknown = null;
    if (bounded.trim()) {
      try {
        parsed = JSON.parse(bounded);
      } catch {
        parsed = null;
      }
    }
    if (response.status >= 200 && response.status < 300) {
      return parsed as T;
    }
    let detail = `Jira API returned HTTP ${response.status}.`;
    if (parsed && typeof parsed === "object") {
      const obj = parsed as { errorMessages?: unknown; errors?: unknown; message?: unknown };
      if (Array.isArray(obj.errorMessages) && obj.errorMessages.length) {
        detail = String(obj.errorMessages[0]).slice(0, 180);
      } else if (typeof obj.message === "string" && obj.message) {
        detail = obj.message.slice(0, 180);
      } else if (obj.errors && typeof obj.errors === "object") {
        const firstErr = Object.entries(obj.errors as Record<string, unknown>)[0];
        if (firstErr) detail = `${firstErr[0]}: ${String(firstErr[1])}`.slice(0, 180);
      }
    }
    if (response.status === 401 || response.status === 403) {
      throw new ToolExecutionError("denied", `Jira rejected the request (${response.status}): ${detail}`);
    }
    if (response.status === 404) {
      throw new ToolExecutionError("not_found", `Jira resource not found: ${detail}`);
    }
    if (response.status === 409) {
      throw new ToolExecutionError("conflict", `Jira conflict: ${detail}`);
    }
    if (response.status === 400 || response.status === 422) {
      throw new ToolExecutionError("validation", `Jira validation error: ${detail}`);
    }
    throw new ToolExecutionError("http_4xx", `Jira API error (${response.status}): ${detail}`);
  }, dependencies);
}

export function withJiraAuth<Args, Result>(
  tool: RegisteredTool<Args, Result>,
  options: {
    write?: boolean;
    projectKeyOf?: (args: Args) => string | undefined;
    rimoraProjectOf?: (args: Args) => number | undefined;
  } = {},
): RegisteredTool<Args, Result> {
  return {
    ...tool,
    async authorize(rawArgs, principal: ToolAuthorizationPrincipal) {
      try {
        const bot = await requireActiveBot(principal.agentId);
        if (options.write) {
          if (rawArgs === undefined) {
            await requireProjectManagerBot(bot, undefined);
          } else {
            const parsed = tool.parseInput(rawArgs);
            await requireProjectManagerBot(bot, options.rimoraProjectOf?.(parsed));
            const key = options.projectKeyOf?.(parsed);
            if (key) assertProjectKeyAllowed(key);
          }
        } else if (rawArgs !== undefined) {
          const parsed = tool.parseInput(rawArgs);
          const key = options.projectKeyOf?.(parsed);
          if (key) assertProjectKeyAllowed(key);
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof ToolExecutionError
            ? error.message
            : error instanceof InvalidToolArgumentError
              ? error.message
              : "The requesting bot is not authorized for this Jira MCP tool.",
        };
      }
    },
  };
}

export function enc(value: string): string {
  return encodeURIComponent(value);
}

export function issueBrowseUrl(base: string, issueKey: string): string {
  return `${base}/browse/${enc(issueKey)}`;
}
