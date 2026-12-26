/**
 * Browser-side chat storage for the office chat panel: the conversation
 * session key resume (`rimora.session`) and the optimistic per-message
 * feedback cache. Extracted from panels.tsx (slice 4z) with the ChatPanel
 * decomposition; localStorage is an offline cache, never the record.
 */
export const SESSION_KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SESSION_STORAGE = "rimora.session";

export function makeSessionId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The key of the conversation this browser was last in, so a reload resumes it. */
export function storedSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_STORAGE);
    return existing && SESSION_KEY_RE.test(existing) ? existing : "";
  } catch {
    return "";
  }
}

export function rememberSessionId(id: string) {
  try {
    window.localStorage.setItem(SESSION_STORAGE, id);
  } catch {
    /* private mode: the conversation still works, it just will not be resumed next time */
  }
}

/* ---------- optimistic validation feedback; localStorage is an offline cache, not the record ---------- */

export type ChatVote = "up" | "down";
export interface LocalChatFeedback {
  vote: ChatVote | null;
  clicks: number;
  saved: boolean;
}

/** Never block a vote, navigation or the composer: measurement is best-effort. */
export function sendChatFeedback(
  body: Record<string, unknown>,
  onSaved: () => void,
) {
  void fetch("/api/chat/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
    .then((res) => {
      if (res.ok) onSaved();
    })
    .catch(() => {
      /* the local cache still shows the interaction until the next load */
    });
}

const CHAT_FEEDBACK_STORAGE = "rimora.chat-feedback.v1";
const CHAT_FEEDBACK_LIMIT = 200;

function feedbackKey(agentId: number): string {
  return `${CHAT_FEEDBACK_STORAGE}:${agentId}`;
}

export function readChatFeedback(agentId: number): Record<string, LocalChatFeedback> {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(feedbackKey(agentId)) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, LocalChatFeedback> = {};
    for (const [key, value] of Object.entries(parsed).slice(-CHAT_FEEDBACK_LIMIT)) {
      if (!/^-?\d+$/.test(key) || !value || typeof value !== "object") continue;
      const raw = value as Partial<LocalChatFeedback>;
      result[key] = {
        vote: raw.vote === "up" || raw.vote === "down" ? raw.vote : null,
        clicks: Number.isInteger(raw.clicks) && raw.clicks !== undefined && raw.clicks >= 0 ? Math.min(raw.clicks, 9999) : 0,
        saved: false,
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function writeChatFeedback(agentId: number, values: Record<string, LocalChatFeedback>) {
  try {
    const bounded = Object.fromEntries(Object.entries(values).slice(-CHAT_FEEDBACK_LIMIT));
    window.localStorage.setItem(feedbackKey(agentId), JSON.stringify(bounded));
  } catch {
    /* private mode: votes still work for this render, they just are not kept */
  }
}
