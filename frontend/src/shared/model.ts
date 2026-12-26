export type Provider = "openai" | "anthropic" | "google" | "opencode" | "opencode_payg";
export type ModelApiType = "chat_completions" | "responses";

/** How a custom request header gets its value on each provider call. */
export type HeaderValueMode = "static" | "prefix-random" | "prefix-session";

export const HEADER_VALUE_MODES: HeaderValueMode[] = ["static", "prefix-random", "prefix-session"];

/** One custom request header on a model. Secrets never belong here. */
export interface ModelHeader {
  /** Lowercase header name, validated against `HEADER_NAME_RE`. */
  name: string;
  mode: HeaderValueMode;
  /** Used by the two prefix modes. */
  prefix: string;
  /** Used by `static`. */
  value: string;
}

export interface ModelDTO {
  id: number;
  label: string;
  provider: Provider;
  /** Provider endpoint root, without the API route suffix. Empty uses the provider default. */
  baseUrl: string;
  /** OpenAI-compatible API protocol override; null uses Chat Completions. */
  apiType: ModelApiType | null;
  modelId: string;
  note: string;
  /** Numeric API-key slot selector only; environment-variable names stay server-side. */
  keySlotIndex: number | null;
  /** Custom request headers sent with every call for this model. */
  headers: ModelHeader[];
  /** Per-model User-Agent override; empty falls back to the workspace default. */
  userAgent: string;
}

/** JSON Schema shape carried by tool contracts and provider tool advertisements. */
export type JsonSchema = {
  type: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null"
    | readonly ("object" | "array" | "string" | "number" | "integer" | "boolean" | "null")[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: readonly (string | number | boolean | null)[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  additionalProperties?: false;
};

/** Lifecycle status of a project task. */
export type TaskStatus = "todo" | "in_progress" | "review" | "blocked" | "done";

export const TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "review", "blocked", "done"];

export const PROVIDERS: Provider[] = ["openai", "anthropic", "google", "opencode", "opencode_payg"];

export const PROVIDER_LABEL: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google Gemini",
  opencode: "OpenCode Go",
  opencode_payg: "OpenCode (Pay-as-you-go)",
};

export const HEADER_VALUE_MODE_LABEL: Record<HeaderValueMode, string> = {
  static: "Fixed value",
  "prefix-random": "Prefix + new token per request",
  "prefix-session": "Prefix + conversation session id",
};

/** OpenCode Console / Inference API metadata and provider endpoint helpers. */
export const OPENCODE_DOCS_MODELS_URL = "https://opencode.ai/docs/models/";
export const OPENCODE_MODELS_LIST_URL = "https://opencode.ai/inference/v1/models";
export const OPENCODE_PAYG_BASE_URL = "https://opencode.ai/inference/openai/v1";
export const OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
export const OPENCODE_PAYG_ENDPOINT = `${OPENCODE_PAYG_BASE_URL}/chat/completions`;
export const OPENCODE_GO_ENDPOINT = `${OPENCODE_GO_BASE_URL}/chat/completions`;
export const OPENAI_BASE_URL = "https://api.openai.com/v1";

export interface OpenCodePresetModel {
  modelId: string;
  label: string;
  family: string;
}

export const OPENCODE_PAYG_PRESET_MODELS: readonly OpenCodePresetModel[] = [
  { modelId: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", family: "Anthropic" },
  { modelId: "claude-opus-5-5", label: "Claude Opus 5.5", family: "Anthropic" },
  { modelId: "claude-haiku-5-5", label: "Claude Haiku 5.5", family: "Anthropic" },
  { modelId: "gpt-6.2-astra", label: "GPT 6.2 Astra", family: "OpenAI" },
  { modelId: "gpt-6.1-sol", label: "GPT 6.1 Sol", family: "OpenAI" },
  { modelId: "gpt-6-luna", label: "GPT 6 Luna", family: "OpenAI" },
  { modelId: "gemini-4-argon", label: "Gemini 4 Argon", family: "Google" },
  { modelId: "gemini-3.8-flash", label: "Gemini 3.8 Flash", family: "Google" },
  { modelId: "kimi-k3", label: "Kimi K3", family: "Moonshot" },
  { modelId: "glm-5.3", label: "GLM 5.3", family: "Z.AI" },
  { modelId: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", family: "DeepSeek" },
  { modelId: "qwen3.8-max", label: "Qwen3.8 Max", family: "Qwen" },
  { modelId: "minimax-m3", label: "MiniMax M3", family: "MiniMax" },
  { modelId: "grok-4.7", label: "Grok 4.7", family: "xAI" },
  { modelId: "mistral-large-4", label: "Mistral Large 4", family: "Mistral" },
];

export function isOpenCodeProvider(provider: Provider | string): boolean {
  return provider === "opencode" || provider === "opencode_payg";
}

export function supportsModelApiType(provider: Provider | string): boolean {
  return provider === "openai" || isOpenCodeProvider(provider);
}

export function normalizeBaseUrl(input: unknown): string {
  return typeof input === "string" ? input.trim().replace(/\/+$/, "") : "";
}

export function validateBaseUrl(input: unknown): string | null {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "string") return "Enter a valid base URL.";
  const value = normalizeBaseUrl(input);
  if (value.length > 300) return "Base URL must be 300 characters or fewer.";
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) {
      return "Use an HTTP(S) base URL without credentials, query parameters, or a fragment.";
    }
    return null;
  } catch {
    return "Enter a valid HTTP(S) base URL.";
  }
}

export function normalizeModelApiType(provider: Provider | string, apiType: unknown): ModelApiType {
  return supportsModelApiType(provider) && apiType === "responses" ? "responses" : "chat_completions";
}

export function defaultProviderBaseUrl(provider: Provider): string {
  switch (provider) {
    case "openai":
      return OPENAI_BASE_URL;
    case "opencode":
      return OPENCODE_GO_BASE_URL;
    case "opencode_payg":
      return OPENCODE_PAYG_BASE_URL;
    case "anthropic":
      return "https://api.anthropic.com/v1";
    case "google":
      return "https://generativelanguage.googleapis.com/v1beta";
  }
}
