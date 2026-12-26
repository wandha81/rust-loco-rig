/**
 * Provider endpoint resolution for AI calls. The pure endpoint vocabulary (base URLs,
 * preset models, validation, defaults) lives in `@/shared/model` so browser UI can use
 * it without importing platform transport; this module keeps the resolution rules and
 * re-exports the vocabulary for existing platform callers.
 */
import {
  OPENAI_BASE_URL,
  OPENCODE_DOCS_MODELS_URL,
  OPENCODE_GO_BASE_URL,
  OPENCODE_GO_ENDPOINT,
  OPENCODE_MODELS_LIST_URL,
  OPENCODE_PAYG_BASE_URL,
  OPENCODE_PAYG_ENDPOINT,
  OPENCODE_PAYG_PRESET_MODELS,
  defaultProviderBaseUrl,
  isOpenCodeProvider,
  normalizeBaseUrl,
  normalizeModelApiType,
  supportsModelApiType,
  validateBaseUrl,
  type ModelApiType,
  type OpenCodePresetModel,
  type Provider,
} from "@/shared/model";

export {
  OPENAI_BASE_URL,
  OPENCODE_DOCS_MODELS_URL,
  OPENCODE_GO_BASE_URL,
  OPENCODE_GO_ENDPOINT,
  OPENCODE_MODELS_LIST_URL,
  OPENCODE_PAYG_BASE_URL,
  OPENCODE_PAYG_ENDPOINT,
  OPENCODE_PAYG_PRESET_MODELS,
  defaultProviderBaseUrl,
  isOpenCodeProvider,
  normalizeBaseUrl,
  normalizeModelApiType,
  supportsModelApiType,
  validateBaseUrl,
};
export type { OpenCodePresetModel };

/**
 * Resolve an endpoint from a configurable API root. `baseUrl` is the root before the route
 * suffix (for example `https://api.openai.com/v1`), not a full `/chat/completions` URL.
 * Old catalogue rows have an empty base URL and keep their provider-specific defaults.
 */
export function resolveProviderEndpoint(
  provider: Provider,
  modelId: string,
  baseUrl = "",
  apiType?: ModelApiType | null,
): string {
  const base = (baseUrl.trim() || defaultProviderBaseUrl(provider)).replace(/\/+$/, "");
  if (provider === "anthropic") return `${base}/messages`;
  if (provider === "google") return `${base}/models/${encodeURIComponent(modelId)}:generateContent`;
  const route = normalizeModelApiType(provider, apiType) === "responses" ? "responses" : "chat/completions";
  return `${base}/${route}`;
}

/**
 * The exact wire split of a resolved endpoint URL for AI-call telemetry: `baseUrl` is the
 * origin (scheme://host[:port]) and `path` is everything after it, query included, so
 * `baseUrl + path` reconstructs the URL byte-for-byte. An unparseable URL falls back to the
 * whole string as the base with an empty path rather than losing the endpoint.
 */
export function splitEndpointUrl(fullUrl: string): { baseUrl: string; path: string } {
  try {
    const url = new URL(fullUrl);
    const path = `${url.pathname}${url.search}`;
    return { baseUrl: url.origin, path };
  } catch {
    return { baseUrl: fullUrl, path: "" };
  }
}
