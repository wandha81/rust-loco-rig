import type { Provider } from "@/shared/model";

export const MASTER_PROMPT_KEY = "master_prompt";
export const REQUEST_OPTIONS_KEY = "request_options";

/** Request shaping shown in the CEO console. Booleans and names only — never key values. */
export interface RequestOptionsDTO {
  /** Per provider, whether each numeric slot is configured; names never leave the server. */
  keySlots: Record<Provider, boolean[]>;
  /** Workspace-wide fallback User-Agent. Empty means the built-in default. */
  defaultUserAgent: string;
}
