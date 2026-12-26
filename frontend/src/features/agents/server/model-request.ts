import "server-only";
import { z } from "zod";
import { defaultProviderBaseUrl, normalizeBaseUrl, supportsModelApiType, validateBaseUrl } from "@/shared/model";
import { normalizeHeaders, normalizeUserAgent, validateHeaders, validateUserAgent } from "@/platform/ai/request-shaping";
import { isValidKeySlotIndex, keySlotIndexFor, keySlotNameAt } from "@/platform/ai/provider-slots";
import { PROVIDERS } from "@/shared/model";
import type { ModelApiType, ModelDTO, Provider } from "@/shared/model";
import type { CatalogueModel, RequestPolicy } from "../application/catalogue";
import type { AddModelInput, ModelRequestInput } from "../domain/catalogue";

/** Validates everything request-shaping related on a model, so the catalogue and editor agree. */
function checkModelShaping(input: {
  provider: Provider;
  baseUrl?: unknown;
  apiType?: unknown;
  modelId?: string;
  keySlotIndex?: number | null;
  userAgent?: string;
  headers?: unknown;
}): Record<string, string> {
  const fields: Record<string, string> = {};
  const baseUrlError = validateBaseUrl(input.baseUrl);
  if (baseUrlError) fields.baseUrl = baseUrlError;
  if (input.apiType !== undefined && input.apiType !== null && input.apiType !== "" && input.apiType !== "responses" && input.apiType !== "chat_completions") {
    fields.apiType = "Choose a supported API type.";
  } else if (input.apiType && !supportsModelApiType(input.provider)) {
    fields.apiType = "This provider does not use the OpenAI-compatible API type selector.";
  }
  if (input.modelId !== undefined && !/^[A-Za-z0-9._:\-/]{2,100}$/.test(input.modelId)) {
    fields.modelId = "Use the exact model ID from the provider's docs.";
  }
  if (!isValidKeySlotIndex(input.provider, input.keySlotIndex)) {
    fields.keySlotIndex = "Choose an available API key slot.";
  }
  const headerError = validateHeaders(input.headers);
  if (headerError) fields.headers = headerError;
  const userAgentError = validateUserAgent(input.userAgent);
  if (userAgentError) fields.userAgent = userAgentError;
  return fields;
}

const labelText = z.string().catch("").transform(value => value.trim().slice(0, 60));
const modelIdText = z.string().catch("").transform(value => value.trim().slice(0, 100));
const protocol = (value: ModelApiType | null | undefined) => (value as unknown) === "" ? null : value ?? null;
export const highlighted = "Check the highlighted fields.";

export const addition = z.transform((input: AddModelInput, ctx) => {
  const label = labelText.parse(input.label);
  const modelId = modelIdText.parse(input.modelId);
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const provider = input.provider as Provider;
  const apiType = protocol(input.apiType);
  const fields: Record<string, string> = {};
  if (label.length < 2) fields.label = "Give the model a display name.";
  if (!PROVIDERS.includes(provider)) fields.provider = "Choose a provider.";
  if (!Object.keys(fields).length) Object.assign(fields, checkModelShaping({ ...input, provider, apiType, modelId }));
  if (Object.keys(fields).length) {
    for (const [field, message] of Object.entries(fields)) ctx.addIssue({ code: "custom", path: [field], message });
    return z.NEVER;
  }
  return {
    label, provider, baseUrl, apiType, modelId, keySlot: keySlotNameAt(provider, input.keySlotIndex ?? null),
    headers: normalizeHeaders(input.headers), userAgent: normalizeUserAgent(input.userAgent),
  };
});

// Only the ID can refuse before the lookup. Provider, omitted settings and validation depend on that row.
export const requestEdit = z.transform((input: ModelRequestInput, ctx) => {
  if (!Number.isInteger(input.id)) {
    ctx.addIssue({ code: "custom", message: "Unknown model." });
    return z.NEVER;
  }
  return {
    id: input.id, baseUrl: input.baseUrl, apiType: input.apiType === undefined ? undefined : protocol(input.apiType),
    modelId: input.modelId === undefined ? undefined : modelIdText.parse(input.modelId),
    keySlotIndex: input.keySlotIndex, headers: input.headers, userAgent: input.userAgent,
  };
});

export const requestPolicy: RequestPolicy = {
  effectiveRoot: (provider, baseUrl) => normalizeBaseUrl(baseUrl || defaultProviderBaseUrl(provider)),
  resolve(input, existing) {
    const provider = (PROVIDERS.includes(existing.provider as Provider) ? existing.provider : "openai") as Provider;
    const baseUrl = input.baseUrl === undefined ? existing.baseUrl : normalizeBaseUrl(input.baseUrl);
    const modelId = input.modelId === undefined ? existing.modelId : input.modelId;
    const apiType = input.apiType === undefined ? existing.apiType as ModelApiType | null : input.apiType;
    const fields = checkModelShaping({ ...input, provider, baseUrl: input.baseUrl === undefined ? existing.baseUrl : input.baseUrl, apiType, modelId });
    if (Object.keys(fields).length) return { ok: false, error: highlighted, fields };
    return { ok: true, data: { provider, baseUrl, modelId, apiType } };
  },
  options(input, provider, existing) {
    return {
      keySlot: input.keySlotIndex === undefined ? existing.keySlot : keySlotNameAt(provider, input.keySlotIndex ?? null),
      headers: normalizeHeaders(input.headers === undefined ? existing.headers : input.headers),
      userAgent: input.userAgent === undefined ? existing.userAgent : normalizeUserAgent(input.userAgent),
    };
  },
};

export function modelDTO(model: CatalogueModel): ModelDTO {
  const { id, label, provider, baseUrl, apiType, modelId, note, keySlot, headers, userAgent } = model;
  return { id, label, provider, baseUrl, apiType, modelId, note, keySlotIndex: keySlotIndexFor(provider, keySlot), headers, userAgent };
}
