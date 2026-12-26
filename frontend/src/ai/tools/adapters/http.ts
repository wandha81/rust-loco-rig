import "server-only";
import { z } from "zod";
import type { Response as UndiciResponse } from "undici";
import { readBoundedResponse } from "@/shared/bounded-response";
import { defineTool } from "@/ai/tools/define-tool";
import type { JsonSchema, RegisteredToolEntry } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import {
  withEgressGuard,
  type HttpEgressDependencies,
} from "@/features/tooling";
import {
  assertDestinationNameAllowed,
  isPrivateHttpOverrideAllowed,
  parseHttpUrl,
} from "@/features/tooling";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 32_768;

function validateDestination(rawUrl: string): URL {
  const destination = parseHttpUrl(rawUrl);
  assertDestinationNameAllowed(destination, {
    allowPrivate: isPrivateHttpOverrideAllowed(process.env),
  });
  return destination.url;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function readBoundedText(res: UndiciResponse, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  // Streamed cumulative cap (WP3 slice 3n); the egress deadline above
  // still bounds the read through EOF.
  const bounded = await readBoundedResponse(res, { maxBytes, mode: "truncate" });
  return { text: bounded.text, truncated: bounded.truncated };
}

const httpBrowseSchema = z
  .object({
    url: z.string().trim().min(1).max(2_000).describe("Target HTTP or HTTPS URL to browse."),
    timeoutMs: z.number().int().min(500).max(MAX_TIMEOUT_MS).describe("Request timeout in milliseconds (default 10000, max 20000).").optional(),
  })
  .strict();

// Keep the historical, less restrictive provider schemas while parsing with the
// stronger Zod limits. The projection removes only explicitly identified keywords.
function projectHttpWireSchema(schema: JsonSchema): JsonSchema {
  const { type, additionalProperties, required, properties, ...rest } = schema;
  const url = properties!.url;
  delete url.minLength;
  delete url.maxLength;
  if (properties!.method) {
    delete (properties!.method as JsonSchema & { default?: string }).default;
    const headers = properties!.headers as JsonSchema & { propertyNames?: unknown };
    delete headers.propertyNames;
    delete headers.additionalProperties;
    delete properties!.body.maxLength;
  }
  return { type, additionalProperties, required, properties, ...rest };
}

function createBrowseTool(dependencies?: HttpEgressDependencies): RegisteredToolEntry {
  return defineTool({
    name: "http.browse",
    version: 1,
    capability: "http",
    risk: "write",
    approval: "required",
    timeoutMs: MAX_TIMEOUT_MS,
    maxResultBytes: MAX_RESPONSE_BYTES * 2,
    description: "Fetch a web page over HTTP/HTTPS and return bounded readable text for summarization.",
    input: httpBrowseSchema,
    projectWireSchema: projectHttpWireSchema,
    mapValidationError: () => new ToolExecutionError("validation", "Invalid argument: expected { url, timeoutMs? }."),
    async authorize(args) {
      if (!args) return { ok: true };
      const parsed = httpBrowseSchema.safeParse(args);
      if (!parsed.success) return { ok: false, reason: "Invalid browse arguments." };
      try {
        validateDestination(parsed.data.url);
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : "URL blocked." };
      }
      return { ok: true };
    },
    async execute(rawArgs: unknown) {
      const input = httpBrowseSchema.parse(rawArgs);
      const approvedUrl = validateDestination(input.url).toString();
      const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      return withEgressGuard(approvedUrl, {
        method: "GET",
        headers: {
          "user-agent": "rimora-ceo-browser/1.0",
          accept: "text/html,text/plain,application/json",
        },
        timeoutMs,
      }, async (res, metadata) => {
        const contentType = res.headers.get("content-type") ?? "";
        const { text, truncated } = await readBoundedText(res, MAX_RESPONSE_BYTES * 2);
        const cleanText = contentType.includes("html") ? stripHtmlToText(text) : text;
        const bounded = cleanText.slice(0, MAX_RESPONSE_BYTES);
        return {
          url: approvedUrl,
          finalUrl: metadata.finalUrl.toString(),
          redirectCount: metadata.redirectCount,
          status: res.status,
          contentType,
          text: bounded,
          truncated: truncated || cleanText.length > MAX_RESPONSE_BYTES,
        };
      }, dependencies);
    },
  });
}

const httpRequestSchema = z
  .object({
    url: z.string().trim().min(1).max(2_000).describe("Target HTTP or HTTPS URL."),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).describe("HTTP method (default GET).").default("GET"),
    headers: z.record(z.string(), z.string().max(2_000)).describe("Optional HTTP request headers.").optional(),
    body: z.string().max(32_768).describe("Optional request body string (e.g. JSON).").optional(),
    timeoutMs: z.number().int().min(500).max(MAX_TIMEOUT_MS).describe("Request timeout in milliseconds (default 10000, max 20000).").optional(),
  })
  .strict();

function createRequestTool(dependencies?: HttpEgressDependencies): RegisteredToolEntry {
  return defineTool({
    name: "http.request",
    version: 1,
    capability: "http",
    risk: "write",
    approval: "required",
    timeoutMs: MAX_TIMEOUT_MS,
    maxResultBytes: MAX_RESPONSE_BYTES * 2,
    description: "Send a bounded REST HTTP/HTTPS request and return status, headers, and body.",
    input: httpRequestSchema,
    projectWireSchema: projectHttpWireSchema,
    mapValidationError: () => new ToolExecutionError("validation", "Invalid argument: expected { url, method?, headers?, body?, timeoutMs? }."),
    async authorize(args) {
      if (!args) return { ok: true };
      const parsed = httpRequestSchema.safeParse(args);
      if (!parsed.success) return { ok: false, reason: "Invalid HTTP request arguments." };
      try {
        validateDestination(parsed.data.url);
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : "URL blocked." };
      }
      return { ok: true };
    },
    async execute(rawArgs: unknown) {
      const input = httpRequestSchema.parse(rawArgs);
      const approvedUrl = validateDestination(input.url).toString();
      const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      return withEgressGuard(approvedUrl, {
        method: input.method,
        headers: input.headers ?? {},
        body: input.body,
        timeoutMs,
      }, async (res, metadata) => {
        const { text, truncated } = await readBoundedText(res, MAX_RESPONSE_BYTES);
        const responseHeaders: Record<string, string> = {};
        for (const [k, v] of res.headers.entries()) {
          if (k.toLowerCase() === "set-cookie") continue;
          responseHeaders[k] = v;
        }
        return {
          url: approvedUrl,
          finalUrl: metadata.finalUrl.toString(),
          redirectCount: metadata.redirectCount,
          method: input.method,
          status: res.status,
          statusText: res.statusText,
          headers: responseHeaders,
          body: text,
          truncated,
        };
      }, dependencies);
    },
  });
}

export function createHttpTools(
  dependencies?: HttpEgressDependencies,
): readonly [RegisteredToolEntry, RegisteredToolEntry] {
  return [createBrowseTool(dependencies), createRequestTool(dependencies)];
}

export const HTTP_TOOLS = createHttpTools();
export const httpBrowseTool = HTTP_TOOLS[0];
export const httpRequestTool = HTTP_TOOLS[1];
