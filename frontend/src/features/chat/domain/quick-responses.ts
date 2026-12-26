/**
 * Quick-response buttons for the chat composer.
 *
 * At most two buttons are shown above the message box. Each is configured by
 * environment variables (build-time `NEXT_PUBLIC_*`, like the other public UI
 * knobs): the base variable (`..._BUTTON_1`) is both the button label and the
 * text inserted into the chat box; the optional `_LABEL` / `_PROMPT` variables
 * override either side independently (e.g. a short "Approve" label that inserts
 * a fuller instruction). A slot with no label and no base value stays hidden,
 * so deployments that configure nothing see no change.
 */
export interface ChatQuickResponse {
  label: string;
  prompt: string;
}

export interface ChatQuickResponseEnv {
  button1?: string | null;
  button1Label?: string | null;
  button1Prompt?: string | null;
  button2?: string | null;
  button2Label?: string | null;
  button2Prompt?: string | null;
}

/** Labels render inside a small pill button; prompts must fit the composer's maxLength. */
export const CHAT_QUICK_RESPONSE_LABEL_MAX_CHARS = 48;
export const CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS = 2000;

function clean(value: string | null | undefined, maxChars: number): string {
  if (!value) return "";
  return value.trim().slice(0, maxChars);
}

function resolveSlot(
  base: string | null | undefined,
  label: string | null | undefined,
  prompt: string | null | undefined,
): ChatQuickResponse | null {
  const resolvedLabel = clean(label, CHAT_QUICK_RESPONSE_LABEL_MAX_CHARS) || clean(base, CHAT_QUICK_RESPONSE_LABEL_MAX_CHARS);
  if (!resolvedLabel) return null;
  const resolvedPrompt =
    clean(prompt, CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS) ||
    clean(base, CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS) ||
    resolvedLabel;
  return { label: resolvedLabel, prompt: resolvedPrompt };
}

/** The configured quick-response buttons, from values the caller read (UI literal reads; see the UI component). */
export function chatQuickResponses(env: ChatQuickResponseEnv): ChatQuickResponse[] {
  return parseChatQuickResponses(env);
}

/** Resolves the (at most two) configured quick-response buttons, in slot order. */
export function parseChatQuickResponses(env: ChatQuickResponseEnv): ChatQuickResponse[] {
  const responses: ChatQuickResponse[] = [];
  const first = resolveSlot(env.button1, env.button1Label, env.button1Prompt);
  if (first) responses.push(first);
  const second = resolveSlot(env.button2, env.button2Label, env.button2Prompt);
  if (second) responses.push(second);
  return responses;
}
