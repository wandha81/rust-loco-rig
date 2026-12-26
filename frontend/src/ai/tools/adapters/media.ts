import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { findMediaAuditActorName } from "@/features/audit";
import { recordAiCall, type AiCallAttempt } from "@/features/telemetry";
import { defineTool } from "@/ai/tools/define-tool";
import type { JsonSchema, RegisteredToolEntry, ToolExecutionContext } from "@/ai/tools/contracts";
import { ToolExecutionError } from "@/features/tooling";
import { downloadPublicImage, readLimitedImageResponse, validateImageDimensions } from "@/ai/tools/adapters/media-transport";
import { postProviderMedia } from "@/ai/model/gateway";
import { splitEndpointUrl } from "@/platform/ai/provider-endpoints";
import { BoundedResponseTooLargeError, readBoundedResponse } from "@/shared/bounded-response";
import { envValue } from "@/platform/config/env";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
/** Cumulative caps for the provider's text bodies (WP3 slice 3n): the error
 * diagnostic only needs a prefix; a JSON image payload may legitimately
 * exceed the 8 MiB binary cap once base64-wrapped, hence the wider bound. */
const MAX_PROVIDER_ERROR_BYTES = 64 * 1024;
const MAX_PROVIDER_JSON_BYTES = 16 * 1024 * 1024;
const DEFAULT_ARTIFACTS_DIR = path.resolve(process.cwd(), "toolspace-dev", "artifacts");

export function getArtifactsDir(): string {
  const custom = envValue("TOOL_MEDIA_ARTIFACTS_DIR")?.trim();
  return custom ? path.resolve(custom) : DEFAULT_ARTIFACTS_DIR;
}

async function saveArtifact(ext: string, data: Buffer | string): Promise<{
  artifactId: string;
  url: string;
  downloadUrl: string;
}> {
  const dir = getArtifactsDir();
  await mkdir(dir, { recursive: true });
  const artifactId = `${randomUUID().replace(/-/g, "").slice(0, 16)}.${ext}`;
  const target = path.join(dir, artifactId);
  await writeFile(target, data);
  return {
    artifactId,
    url: `/api/tools/artifacts/${artifactId}`,
    downloadUrl: `/api/tools/artifacts/${artifactId}?download=1`,
  };
}

interface MediaCallInput {
  context: ToolExecutionContext;
  modelId: string;
  startedAt: number;
  requestHeaders: Record<string, string>;
  requestBody: string;
  responseHeaders?: Record<string, string> | null;
  responseBody?: string | null;
  responseJson?: unknown;
  httpStatus?: number | null;
  status: AiCallAttempt["status"];
  error?: unknown;
  errorCategory?: AiCallAttempt["errorCategory"];
  endpoint?: AiCallAttempt["endpoint"];
}

/**
 * Record one multimodal provider attempt in `ai_calls`, best-effort.
 *
 * The endpoint is OpenAI-compatible (the default model is `gpt-image-1`), so the row is filed
 * under the `openai` provider with the `tools` workflow. The actor is the bot that requested
 * the write, resolved from the execution context. This never throws: telemetry must not change
 * a generated image or a tool error.
 */
async function recordMediaAiCall(input: MediaCallInput): Promise<void> {
  const actorId = input.context.principal.agentId;
  let actorName = "Tool harness";
  if (actorId !== null) {
    try {
      const name = await findMediaAuditActorName(actorId);
      if (name) actorName = name;
    } catch {
      // The actor label is cosmetic; keep the generic name.
    }
  }
  await recordAiCall({
    provider: "openai",
    modelId: input.modelId,
    workflow: "tools",
    actorId,
    actorName,
    status: input.status,
    latencyMs: Date.now() - input.startedAt,
    error: input.error,
    errorCategory: input.errorCategory ?? null,
    httpStatus: input.httpStatus ?? null,
    requestHeaders: input.requestHeaders,
    requestBody: input.requestBody,
    responseHeaders: input.responseHeaders ?? null,
    responseBody: input.responseBody ?? null,
    responseJson: input.responseJson,
    endpoint: input.endpoint ?? null,
  }).catch(() => undefined);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const renderChartSchema = z
  .object({
    title: z.string().trim().min(1).max(120).describe("Chart title."),
    type: z.enum(["bar", "line"]).describe("Chart type (bar or line).").default("bar"),
    labels: z.array(z.string().trim().min(1).max(40)).min(1).max(24).describe("X-axis category labels."),
    values: z.array(z.number().finite()).min(1).max(24).describe("Numeric values matching labels."),
  })
  .strict()
  .refine((d) => d.labels.length === d.values.length, {
    message: "labels and values must have the same length.",
  });

// The published schemas predate runtime limits and the chart length refinement.
// Remove only those generated keywords while keeping the parser unchanged.
function projectMediaWireSchema(schema: JsonSchema): JsonSchema {
  const { type, additionalProperties, required, properties, ...rest } = schema;
  const text = properties!.title ?? properties!.prompt;
  delete text.minLength;
  delete text.maxLength;
  const choice = properties!.type ?? properties!.size;
  delete (choice as JsonSchema & { default?: string }).default;
  if (properties!.labels) {
    for (const array of [properties!.labels, properties!.values] as (JsonSchema & { minItems?: number; maxItems?: number })[]) {
      delete array.minItems;
      delete array.maxItems;
    }
    delete properties!.labels.items!.minLength;
    delete properties!.labels.items!.maxLength;
  }
  return { type, additionalProperties, required, properties, ...rest };
}

export const mediaRenderChartTool: RegisteredToolEntry = defineTool({
  name: "media.render_chart",
  version: 1,
  capability: "media",
  risk: "write",
  approval: "required",
  timeoutMs: 10_000,
  maxResultBytes: 16_384,
  description:
    "Render a deterministic, data-accurate SVG bar or line chart and return its display and download URLs.",
  input: renderChartSchema,
  projectWireSchema: projectMediaWireSchema,
  mapValidationError: () => new ToolExecutionError("validation", "Invalid argument: expected { title, type?, labels, values }."),
  async authorize(args) {
    if (!args) return { ok: true };
    const parsed = renderChartSchema.safeParse(args);
    if (!parsed.success) return { ok: false, reason: "Invalid chart arguments." };
    return { ok: true };
  },
  async execute(rawArgs: unknown) {
    const input = renderChartSchema.parse(rawArgs);
    const width = 720;
    const height = 400;
    const padL = 64;
    const padR = 32;
    const padT = 56;
    const padB = 64;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxVal = Math.max(1, ...input.values);
    const minVal = Math.min(0, ...input.values);
    const span = maxVal - minVal || 1;
    const n = input.values.length;

    const elements: string[] = [];
    elements.push(`<rect width="${width}" height="${height}" fill="#0f172a" rx="12"/>`);
    elements.push(
      `<text x="${width / 2}" y="32" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="18" font-weight="600">${escapeXml(input.title)}</text>`,
    );
    elements.push(
      `<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#475569" stroke-width="1.5"/>`,
    );
    elements.push(
      `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#475569" stroke-width="1.5"/>`,
    );

    if (input.type === "bar") {
      const slot = plotW / n;
      const barW = Math.max(12, slot * 0.6);
      input.values.forEach((v, i) => {
        const barH = ((v - minVal) / span) * plotH;
        const x = padL + i * slot + (slot - barW) / 2;
        const y = padT + plotH - barH;
        elements.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" fill="#38bdf8" rx="4"/>`);
        elements.push(
          `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="11">${v}</text>`,
        );
        elements.push(
          `<text x="${(x + barW / 2).toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="11">${escapeXml(input.labels[i])}</text>`,
        );
      });
    } else {
      const step = n > 1 ? plotW / (n - 1) : 0;
      const pts = input.values.map((v, i) => {
        const x = padL + (n > 1 ? i * step : plotW / 2);
        const y = padT + plotH - ((v - minVal) / span) * plotH;
        return { x, y, v, label: input.labels[i] };
      });
      const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      elements.push(`<polyline fill="none" stroke="#38bdf8" stroke-width="3" points="${poly}"/>`);
      for (const p of pts) {
        elements.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#f8fafc" stroke="#38bdf8" stroke-width="2"/>`);
        elements.push(
          `<text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="11">${p.v}</text>`,
        );
        elements.push(
          `<text x="${p.x.toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="11">${escapeXml(p.label)}</text>`,
        );
      }
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${elements.join("")}</svg>`;
    const saved = await saveArtifact("svg", svg);
    return {
      ...saved,
      mimeType: "image/svg+xml",
      title: input.title,
      type: input.type,
    };
  },
});

const generateImageSchema = z
  .object({
    prompt: z.string().trim().min(1).max(2_000).describe("Detailed text-to-image prompt."),
    size: z.enum(["1024x1024", "1024x1792", "1792x1024"]).describe("Output image dimensions.").default("1024x1024"),
  })
  .strict();

export const mediaGenerateImageTool: RegisteredToolEntry = defineTool({
  name: "media.generate_image",
  version: 1,
  capability: "media",
  risk: "write",
  approval: "required",
  timeoutMs: 30_000,
  maxResultBytes: 16_384,
  description:
    "Generate an image using the configured multimodal AI API and return its display and download URLs.",
  input: generateImageSchema,
  projectWireSchema: projectMediaWireSchema,
  mapValidationError: () => new ToolExecutionError("validation", "Invalid argument: expected { prompt, size? }."),
  async authorize() {
    if (!envValue("TOOL_MEDIA_IMAGE_ENDPOINT")?.trim()) {
      return { ok: false, reason: "TOOL_MEDIA_IMAGE_ENDPOINT is not configured." };
    }
    return { ok: true };
  },
  async execute(rawArgs: unknown, context: ToolExecutionContext) {
    const input = generateImageSchema.parse(rawArgs);
    const endpoint = envValue("TOOL_MEDIA_IMAGE_ENDPOINT")?.trim();
    if (!endpoint) {
      throw new ToolExecutionError("validation", "TOOL_MEDIA_IMAGE_ENDPOINT is not configured.");
    }
    const apiKey = envValue("TOOL_MEDIA_API_KEY")?.trim();
    const model = envValue("TOOL_MEDIA_IMAGE_MODEL")?.trim() || "gpt-image-1";

    // The exact payload and headers sent, so /ai-calls shows what left the building. Headers
    // are redacted at write time; the authorization value is never stored.
    const requestHeaders: Record<string, string> = {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    };
    const requestBody = JSON.stringify({ model, prompt: input.prompt, size: input.size, n: 1 });
    const startedAt = Date.now();
    const endpointInfo = { ...splitEndpointUrl(endpoint), method: "POST" };
    const record = (details: Omit<MediaCallInput, "context" | "modelId" | "startedAt" | "requestHeaders" | "requestBody" | "endpoint">) =>
      recordMediaAiCall({ context, modelId: model, startedAt, requestHeaders, requestBody, endpoint: endpointInfo, ...details });

    let res: Response;
    try {
      res = await postProviderMedia(endpoint, requestHeaders, requestBody);
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      await record({ status: timedOut ? "timeout" : "error", error, errorCategory: timedOut ? "timeout" : undefined });
      throw new ToolExecutionError("internal", "The multimodal API request failed or timed out.");
    }

    const responseHeaders = Object.fromEntries(res.headers.entries());
    const contentType = res.headers.get("content-type") ?? "";

    if (!res.ok) {
      let errorBody = "";
      try {
        errorBody = (await readBoundedResponse(res, { maxBytes: MAX_PROVIDER_ERROR_BYTES, mode: "truncate" })).text;
      } catch { errorBody = ""; }
      await record({ status: "error", httpStatus: res.status, responseHeaders, responseBody: errorBody });
      throw new ToolExecutionError("internal", `Multimodal API returned HTTP ${res.status}.`);
    }

    let imageBuffer: Buffer;
    let responseBody: string | null = null;
    let responseJson: unknown;
    if (contentType.includes("application/json")) {
      let text: string;
      try {
        text = (await readBoundedResponse(res, { maxBytes: MAX_PROVIDER_JSON_BYTES, mode: "throw" })).text;
      } catch (error) {
        if (error instanceof BoundedResponseTooLargeError) {
          await record({ status: "malformed", httpStatus: res.status, responseHeaders, responseBody: error.text, error, errorCategory: "malformed" });
          throw new ToolExecutionError("validation", "Multimodal API response exceeded the byte limit.");
        }
        throw error;
      }
      responseBody = text;
      let json: { data?: Array<{ b64_json?: string; url?: string }> };
      try {
        json = JSON.parse(text) as typeof json;
        responseJson = json;
      } catch (error) {
        await record({ status: "malformed", httpStatus: res.status, responseHeaders, responseBody, error, errorCategory: "malformed" });
        throw new ToolExecutionError("internal", "Multimodal API returned unreadable JSON.");
      }
      const first = json.data?.[0];
      if (first?.b64_json) {
        imageBuffer = Buffer.from(first.b64_json, "base64");
      } else if (first?.url) {
        try { imageBuffer = await downloadPublicImage(first.url); }
        catch {
          await record({ status: "error", httpStatus: res.status, responseHeaders, responseBody, responseJson, errorCategory: "network" });
          throw new ToolExecutionError("internal", "Failed to download generated image safely.");
        }
      } else {
        await record({ status: "malformed", httpStatus: res.status, responseHeaders, responseBody, responseJson, errorCategory: "malformed" });
        throw new ToolExecutionError("internal", "Multimodal API response contained no image data.");
      }
    } else {
      // A binary image cannot be stored as text; keep a bounded descriptor instead.
      const length = res.headers.get("content-length");
      responseBody = `[image response: ${contentType || "unknown type"}${length ? `, ${length} bytes` : ""}]`;
      if (!IMAGE_TYPES.has(contentType.split(";")[0].trim().toLowerCase())) {
        await record({ status: "error", httpStatus: res.status, responseHeaders, responseBody, errorCategory: "malformed" });
        throw new ToolExecutionError("validation", "Unsupported image type.");
      }
      try { imageBuffer = await readLimitedImageResponse(res); }
      catch {
        await record({ status: "error", httpStatus: res.status, responseHeaders, responseBody, errorCategory: "malformed" });
        throw new ToolExecutionError("validation", "Generated image exceeded the byte limit.");
      }
    }
    try { validateImageDimensions(imageBuffer); }
    catch {
      await record({ status: "malformed", httpStatus: res.status, responseHeaders, responseBody, responseJson, errorCategory: "malformed" });
      throw new ToolExecutionError("validation", "Generated image failed format or dimension validation.");
    }

    await record({ status: "success", httpStatus: res.status, responseHeaders, responseBody, responseJson });

    const saved = await saveArtifact("png", imageBuffer);
    return {
      ...saved,
      mimeType: "image/png",
      prompt: input.prompt,
      size: input.size,
    };
  },
});

export const MEDIA_TOOLS: readonly RegisteredToolEntry[] = [
  mediaRenderChartTool,
  mediaGenerateImageTool,
];
