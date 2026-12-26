import "server-only";
import { requireGitHubActiveBot as requireActiveBot, requireGitHubProjectManagerBot as requireProjectManagerBot } from "@/features/tooling";
import { InvalidToolArgumentError, type RegisteredTool, type ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { withEgressGuard, type HttpEgressDependencies } from "@/features/tooling";
import { readBoundedResponse } from "@/shared/bounded-response";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";
import { envTrimmed } from "@/platform/config/env";
import { envValue } from "@/platform/config/env";

const DEFAULT_GITHUB_API_BASE = "https://api.github.com";
export const TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
export const MAX_FILE_CONTENT_BYTES = 48 * 1024;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._/-]{1,120}$/;
function assertGitHubEnabled(): void {
  if (!toolCapabilityFlagEnabled("github")) {
    throw new ToolExecutionError("denied", "GitHub capability disabled.");
  }
}

function githubApiBaseUrl(): string {
  const raw = envTrimmed("GITHUB_API_BASE_URL") || DEFAULT_GITHUB_API_BASE;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ToolExecutionError("validation", "GITHUB_API_BASE_URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new ToolExecutionError("validation", "GITHUB_API_BASE_URL must not contain credentials.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ToolExecutionError("validation", "GITHUB_API_BASE_URL must use HTTP(S).");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function githubToken(): string {
  const token = envTrimmed("GITHUB_TOKEN");
  if (!token) {
    throw new ToolExecutionError("denied", "GitHub token (GITHUB_TOKEN) is not configured.");
  }
  return token;
}

export function allowedOwners(): Set<string> | null {
  const raw = envTrimmed("GITHUB_ALLOWED_OWNERS");
  if (!raw) return null;
  const set = new Set(
    raw
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
  return set.size > 0 ? set : null;
}

export function resolveOwner(explicit: string | undefined): string {
  const candidate = (explicit ?? envValue("GITHUB_DEFAULT_OWNER") ?? "").trim();
  if (!candidate || !OWNER_RE.test(candidate)) {
    throw new InvalidToolArgumentError("owner must be a valid GitHub user or organization name (or set GITHUB_DEFAULT_OWNER)");
  }
  return candidate;
}

export function assertOwnerAllowed(owner: string): void {
  const allowlist = allowedOwners();
  if (allowlist && !allowlist.has(owner.toLowerCase())) {
    throw new ToolExecutionError("denied", `GitHub owner "${owner}" is not permitted by GITHUB_ALLOWED_OWNERS.`);
  }
}

export function parseOwner(value: unknown, optional = false): string | undefined {
  if (value === undefined) {
    if (optional) return undefined;
    return resolveOwner(undefined);
  }
  if (typeof value !== "string" || !OWNER_RE.test(value.trim())) {
    throw new InvalidToolArgumentError("owner must be a valid GitHub user or organization name");
  }
  return value.trim();
}

export function parseRepo(value: unknown): string {
  if (typeof value !== "string" || !REPO_RE.test(value.trim()) || value.trim() === "." || value.trim() === "..") {
    throw new InvalidToolArgumentError("repo must be a valid repository name");
  }
  return value.trim();
}

export function parseRef(value: unknown, label: string): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const trimmed = value.trim();
  if (!REF_RE.test(trimmed) || trimmed.includes("..") || trimmed.startsWith("/") || trimmed.endsWith("/")) {
    throw new InvalidToolArgumentError(`${label} is not a valid git branch or ref name`);
  }
  return trimmed;
}

export function parseRepoPath(value: unknown): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError("path must be text");
  const normalized = value.replace(/\\/g, "/").trim().replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.length > 300) throw new InvalidToolArgumentError("path must be 1–300 characters");
  const segments = normalized.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === ".." || seg === ".git")) {
    throw new InvalidToolArgumentError("path contains forbidden segments");
  }
  return normalized;
}

export function parsePositiveInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new InvalidToolArgumentError(`${label} must be a positive whole number`);
  }
  return value;
}

export function optionalRimoraProject(value: unknown): { rimoraProjectId?: number } {
  if (value === undefined || value === null) return {};
  return { rimoraProjectId: parsePositiveInt(value, "rimoraProjectId") };
}

export function parseString(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new InvalidToolArgumentError(`${label} must contain ${min}–${max} characters`);
  }
  return trimmed;
}

export function parseStringArray(value: unknown, label: string, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new InvalidToolArgumentError(`${label} must be an array of up to ${maxItems} strings`);
  }
  return value.map((item) => parseString(item, `${label}[]`, 1, maxItemLen));
}

export async function githubRequest<T>(
  method: "GET" | "POST" | "PUT" | "PATCH",
  endpointPath: string,
  body: unknown | undefined,
  dependencies?: HttpEgressDependencies,
): Promise<T> {
  assertGitHubEnabled();
  const token = githubToken();
  const baseUrl = githubApiBaseUrl();
  const url = `${baseUrl}${endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`}`;
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);

  return withEgressGuard(url, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "rimora-github-mcp/1.0",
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
    const apiMessage = parsed && typeof parsed === "object" && typeof (parsed as { message?: unknown }).message === "string"
      ? (parsed as { message: string }).message.slice(0, 180)
      : `GitHub API returned HTTP ${response.status}.`;
    if (response.status === 401 || response.status === 403) {
      throw new ToolExecutionError("denied", `GitHub rejected the request (${response.status}): ${apiMessage}`);
    }
    if (response.status === 404) {
      throw new ToolExecutionError("not_found", `GitHub resource not found: ${apiMessage}`);
    }
    if (response.status === 409) {
      throw new ToolExecutionError("conflict", `GitHub conflict: ${apiMessage}`);
    }
    if (response.status === 422) {
      throw new ToolExecutionError("validation", `GitHub validation error: ${apiMessage}`);
    }
    throw new ToolExecutionError("http_4xx", `GitHub API error (${response.status}): ${apiMessage}`);
  }, dependencies);
}

export function withGitHubAuth<Args, Result>(
  tool: RegisteredTool<Args, Result>,
  options: {
    write?: boolean;
    ownerOf?: (args: Args) => string | undefined;
    projectOf?: (args: Args) => number | undefined;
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
            await requireProjectManagerBot(bot, options.projectOf?.(parsed));
            const owner = options.ownerOf?.(parsed);
            if (owner) assertOwnerAllowed(owner);
          }
        } else if (rawArgs !== undefined) {
          const parsed = tool.parseInput(rawArgs);
          const owner = options.ownerOf?.(parsed);
          if (owner) assertOwnerAllowed(owner);
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof ToolExecutionError
            ? error.message
            : error instanceof InvalidToolArgumentError
              ? error.message
              : "The requesting bot is not authorized for this GitHub MCP tool.",
        };
      }
    },
  };
}

export function enc(segment: string): string {
  return encodeURIComponent(segment);
}

export function encodeRepoPath(repoPath: string): string {
  return repoPath.split("/").map(enc).join("/");
}
