import "server-only";
import { ToolExecutionError } from "@/features/tooling";
import { withEgressGuard } from "@/features/tooling";
import { readBoundedResponse } from "@/shared/bounded-response";
import { googleDriveSettings, type GoogleDriveDependencies } from "./settings";
import { driveAccessToken } from "./authentication";
import { toolCapabilityFlagEnabled } from "@/platform/config/tool-flags";
import { envTrimmed } from "@/platform/config/env";

/** Opaque Drive ids: no slashes, no dots-only segments, no query metacharacters. */
export const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
type HttpMethod = "GET" | "POST" | "PATCH" | "PUT";

interface RawResponse {
  status: number;
  text: string;
  contentType: string;
}

function assertDriveEnabled(): void {
  if (!toolCapabilityFlagEnabled("google_drive")) {
    throw new ToolExecutionError("denied", "Google Drive capability disabled.");
  }
}

export function allowedFolders(): Set<string> | null {
  const raw = envTrimmed("GOOGLE_DRIVE_ALLOWED_FOLDERS");
  if (!raw) return null;
  const set = new Set(
    raw
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => FILE_ID_RE.test(entry)),
  );
  return set.size > 0 ? set : null;
}

export function configuredDefaultFolder(): string | undefined {
  const raw = envTrimmed("GOOGLE_DRIVE_DEFAULT_FOLDER_ID");
  if (!raw) return undefined;
  if (!FILE_ID_RE.test(raw)) {
    throw new ToolExecutionError("validation", "GOOGLE_DRIVE_DEFAULT_FOLDER_ID is not a valid Drive id.");
  }
  return raw;
}

// ---------------------------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------------------------

function driveErrorDetail(parsed: unknown, status: number): string {
  if (parsed && typeof parsed === "object") {
    const body = parsed as { error?: unknown; message?: unknown; error_description?: unknown };
    if (typeof body.error === "object" && body.error !== null) {
      const inner = body.error as { message?: unknown };
      if (typeof inner.message === "string" && inner.message.trim()) return inner.message.slice(0, 180);
    }
    if (typeof body.message === "string" && body.message.trim()) return body.message.slice(0, 180);
    if (typeof body.error_description === "string" && body.error_description.trim()) return body.error_description.slice(0, 180);
    if (typeof body.error === "string" && body.error.trim()) return body.error.slice(0, 180);
  }
  return `Google Drive API returned HTTP ${status}.`;
}

async function rawRequest(
  method: HttpMethod,
  urlPath: string,
  body: string | undefined,
  contentType: string | undefined,
  dependencies?: GoogleDriveDependencies,
): Promise<RawResponse> {
  assertDriveEnabled();
  const settings = googleDriveSettings();
  const token = await driveAccessToken(dependencies);
  const url = `${settings.apiBaseUrl}${urlPath.startsWith("/") ? urlPath : `/${urlPath}`}`;
  return withEgressGuard(url, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${token}`,
      "user-agent": "rimora-google-drive-mcp/1.0",
      ...(body !== undefined ? { "content-type": contentType ?? "application/json" } : {}),
    },
    body,
    timeoutMs: settings.timeoutMs,
  }, async (response) => {
    const text = (await readBoundedResponse(response, { maxBytes: settings.maxResponseBytes, mode: "truncate" })).text;
    return { status: response.status, text, contentType: response.headers.get("content-type") ?? "" };
  }, dependencies);
}

function parseJson(text: string): unknown {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function assertOk(response: RawResponse, parsed: unknown, action: string): void {
  if (response.status >= 200 && response.status < 300) return;
  const detail = driveErrorDetail(parsed, response.status);
  if (response.status === 401 || response.status === 403) {
    throw new ToolExecutionError("denied", `Google Drive rejected the request (${response.status}): ${detail}`);
  }
  if (response.status === 404) {
    throw new ToolExecutionError("not_found", `Google Drive resource not found: ${detail}`);
  }
  if (response.status === 409) {
    throw new ToolExecutionError("conflict", `Google Drive conflict: ${detail}`);
  }
  if (response.status === 400 || response.status === 422) {
    throw new ToolExecutionError("validation", `Google Drive ${action} error: ${detail}`);
  }
  throw new ToolExecutionError("http_4xx", `Google Drive API error (${response.status}): ${detail}`);
}

export async function driveJson<T>(
  method: HttpMethod,
  urlPath: string,
  body: unknown | undefined,
  dependencies: GoogleDriveDependencies | undefined,
  action: string,
): Promise<T> {
  const serialized = body === undefined ? undefined : JSON.stringify(body);
  const response = await rawRequest(method, urlPath, serialized, undefined, dependencies);
  const parsed = parseJson(response.text);
  assertOk(response, parsed, action);
  return parsed as T;
}

/** Raw-body variant for uploads (multipart create, media patch). */
export async function driveSend<T>(
  method: HttpMethod,
  urlPath: string,
  body: string | undefined,
  contentType: string | undefined,
  dependencies: GoogleDriveDependencies | undefined,
  action: string,
): Promise<T> {
  const response = await rawRequest(method, urlPath, body, contentType, dependencies);
  const parsed = parseJson(response.text);
  assertOk(response, parsed, action);
  return parsed as T;
}

export async function driveText(
  urlPath: string,
  dependencies: GoogleDriveDependencies | undefined,
  action: string,
): Promise<string> {
  const response = await rawRequest("GET", urlPath, undefined, undefined, dependencies);
  // Error responses are JSON; success responses are the file body itself (possibly binary).
  assertOk(response, response.text.trim().startsWith("{") ? parseJson(response.text) : null, action);
  return response.text;
}

// ---------------------------------------------------------------------------------------------
// Folder containment
// ---------------------------------------------------------------------------------------------

export function enc(value: string): string {
  return encodeURIComponent(value);
}

export async function fileParents(fileId: string, dependencies?: GoogleDriveDependencies): Promise<string[]> {
  const data = await driveJson<{ parents?: unknown }>(
    "GET",
    `/drive/v3/files/${enc(fileId)}?fields=id,parents&supportsAllDrives=true`,
    undefined,
    dependencies,
    "parents read",
  );
  return Array.isArray(data?.parents) ? data.parents.map(String).filter((id) => FILE_ID_RE.test(id)) : [];
}

/**
 * Every operation on an existing item must prove it still descends from a configured root.
 * Without an allowlist the tools are unrestricted, exactly like the GitHub/Jira adapters;
 * with one, the walk is breadth-first and bounded so a malformed parents chain cannot hang
 * or inflate a turn.
 */
export async function assertFileWithinAllowed(fileId: string, dependencies?: GoogleDriveDependencies): Promise<void> {
  const allowlist = allowedFolders();
  if (!allowlist) return;
  const seen = new Set<string>([fileId]);
  const queue: string[] = [fileId];
  let visited = 0;
  const { maxAncestryNodes } = googleDriveSettings();
  while (queue.length && visited < maxAncestryNodes) {
    const current = queue.shift() as string;
    visited += 1;
    if (allowlist.has(current)) return;
    for (const parent of await fileParents(current, dependencies)) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  throw new ToolExecutionError("denied", "That Google Drive item is outside GOOGLE_DRIVE_ALLOWED_FOLDERS.");
}

export async function resolveListFolder(explicit: string | undefined): Promise<string | undefined> {
  const allowlist = allowedFolders();
  const folder = explicit ?? configuredDefaultFolder();
  if (!allowlist) return folder;
  const candidate = folder ?? [...allowlist][0];
  if (!candidate) throw new ToolExecutionError("denied", "No Google Drive folder is permitted.");
  return candidate;
}
