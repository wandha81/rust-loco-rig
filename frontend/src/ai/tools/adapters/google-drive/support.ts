import "server-only";
import { requireGoogleDriveActiveBot as requireActiveBot, requireGoogleDriveProjectManagerBot as requireProjectManagerBot } from "@/features/tooling";
import { randomUUID } from "node:crypto";
import { InvalidToolArgumentError, type RegisteredTool, type ToolAuthorizationPrincipal } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { googleDriveSettings, EMAIL_RE } from "./settings";
import { FILE_ID_RE } from "./transport";

const NAME_RE = /^[^/\u0000-\u001f]{1,240}$/;
const MIME_RE = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/;
const DOMAIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const ORDER_BY_RE = /^(name|modifiedTime|createdTime|viewedByMeTime|quotaBytesUsed)( desc)?$/;
export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const DOC_MIME = "application/vnd.google-apps.document";
// ---------------------------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------------------------

export function parseFileId(value: unknown, label: string): string {
  if (typeof value !== "string" || !FILE_ID_RE.test(value.trim())) {
    throw new InvalidToolArgumentError(`${label} must be a Google Drive id`);
  }
  return value.trim();
}

export function parseName(value: unknown, label = "name"): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const trimmed = value.trim();
  if (!NAME_RE.test(trimmed)) throw new InvalidToolArgumentError(`${label} must be 1–240 printable characters without slashes`);
  return trimmed;
}

export function parseText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new InvalidToolArgumentError(`${label} must contain ${min}–${max} characters`);
  }
  return trimmed;
}

export function parseMimeType(value: unknown): string {
  if (typeof value !== "string" || !MIME_RE.test(value.trim())) {
    throw new InvalidToolArgumentError("mimeType must be a valid MIME type (e.g. text/plain)");
  }
  return value.trim();
}

export function parseEmail(value: unknown, label: string): string {
  if (typeof value !== "string" || !EMAIL_RE.test(value.trim())) {
    throw new InvalidToolArgumentError(`${label} must be a valid email address`);
  }
  return value.trim();
}

export function parseDomain(value: unknown): string {
  if (typeof value !== "string" || !DOMAIN_RE.test(value.trim())) {
    throw new InvalidToolArgumentError("domain must be a valid domain name");
  }
  return value.trim().toLowerCase();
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

export function parseQuery(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const query = parseText(value, "q", 1, 400);
  // Control characters would corrupt the Drive query grammar; parentheses are neutralised at
  // use time by wrapping the caller's expression, so `or` cannot escape the folder constraint.
  if (/[\u0000-\u001f\u007f]/.test(query)) throw new InvalidToolArgumentError("q must not contain control characters");
  return query;
}

export function parseOrderBy(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !ORDER_BY_RE.test(value.trim())) {
    throw new InvalidToolArgumentError("orderBy must be one of name, modifiedTime, createdTime, viewedByMeTime, quotaBytesUsed with an optional ' desc'");
  }
  return value.trim();
}

export function parseContent(value: unknown, label = "content"): string {
  if (typeof value !== "string") throw new InvalidToolArgumentError(`${label} must be text`);
  const { maxContentBytes } = googleDriveSettings();
  if (Buffer.byteLength(value, "utf8") > maxContentBytes) {
    throw new InvalidToolArgumentError(`${label} must be UTF-8 text up to ${maxContentBytes} bytes`);
  }
  return value;
}

// ---------------------------------------------------------------------------------------------
// Authorization
// ---------------------------------------------------------------------------------------------

export function withDriveAuth<Args, Result>(
  tool: RegisteredTool<Args, Result>,
  options: {
    write?: boolean;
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
          }
        }
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          reason: error instanceof ToolExecutionError
            ? error.message
            : error instanceof InvalidToolArgumentError
              ? error.message
              : "The requesting bot is not authorized for this Google Drive MCP tool.",
        };
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Shared response mapping
// ---------------------------------------------------------------------------------------------

export interface DriveFile {
  id?: unknown;
  name?: unknown;
  mimeType?: unknown;
  size?: unknown;
  modifiedTime?: unknown;
  createdTime?: unknown;
  webViewLink?: unknown;
  parents?: unknown;
  trashed?: unknown;
  description?: unknown;
}

export function toFileSummary(file: DriveFile) {
  const mimeType = String(file.mimeType ?? "");
  return {
    id: String(file.id ?? ""),
    name: String(file.name ?? ""),
    mimeType,
    isFolder: mimeType === FOLDER_MIME,
    size: typeof file.size === "string" ? file.size : "",
    modifiedTime: String(file.modifiedTime ?? ""),
    webViewLink: String(file.webViewLink ?? ""),
  };
}

export const LIST_FIELDS = "files(id,name,mimeType,size,modifiedTime,webViewLink),nextPageToken";

export function exportMimeFor(mimeType: string): string | null {
  if (mimeType === DOC_MIME) return "text/plain";
  if (mimeType === "application/vnd.google-apps.spreadsheet") return "text/csv";
  if (mimeType === "application/vnd.google-apps.presentation") return "text/plain";
  return null;
}

export function multipartUpload(metadata: Record<string, unknown>, content: string, contentType: string): { body: string; contentType: string } {
  const boundary = `rimora-${randomUUID()}`;
  const body = [
    `--${boundary}`,
    "content-type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    `content-type: ${contentType}; charset=UTF-8`,
    "",
    content,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}
