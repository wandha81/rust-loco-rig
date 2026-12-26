"use client";

import { X, Bot } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TourAgentDTO } from "@/features/agents";
import type { ChatMessageDTO } from "@/features/chat";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { EmployeeChatContent } from "@/features/employee/ui/EmployeeChatContent";
import { ChatComposer } from "@/features/chat/ui/ChatComposer";
import { ListenButton } from "@/features/chat/ui/ListenButton";
import { useVoiceChat } from "@/features/chat/ui/use-voice-chat";
import type { VoicePhase } from "@/features/chat/ui/voice";

const STORAGE_KEY_PREFIX = "rimora.employee-chat.v1";

/**
 * Browser chat state is scoped by employee account: on a shared workstation the
 * next employee never inherits the previous employee's conversation key (and the
 * server would refuse that key for their account anyway). The legacy unscoped key
 * is only used when no account is known, never as an adoption fallback.
 */
function storageKeyFor(accountId: string): string {
  const clean = accountId.replace(/[^A-Za-z0-9_-]/g, "");
  return clean ? `${STORAGE_KEY_PREFIX}:${clean}` : STORAGE_KEY_PREFIX;
}
const SESSION_HEADER = "emp-";
const SESSION_ID_PATTERN = /^emp-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * localStorage-backed session id exposed through useSyncExternalStore so the server
 * snapshot (null) is used during hydration and the real id resolves on the client —
 * no setState inside an effect and no hydration mismatch.
 */
const sessionStore = { cached: new Map<string, string>() };
const subscribeNoop = () => () => {};

function readOrCreateSessionId(accountId: string): string {
  const storageKey = storageKeyFor(accountId);
  const cached = sessionStore.cached.get(storageKey);
  if (cached) return cached;
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    // Private browsing or storage disabled — fall back to a fresh thread.
  }
  const id = saved && SESSION_ID_PATTERN.test(saved) ? saved : `${SESSION_HEADER}${crypto.randomUUID()}`;
  sessionStore.cached.set(storageKey, id);
  try {
    window.localStorage.setItem(storageKey, id);
  } catch {
    // Persistence is best-effort; chat still works for this tab.
  }
  return id;
}
const getServerSnapshot = () => null;

const SUGGESTIONS = [
  "What am I working on right now?",
  "Summarize my open tasks",
  "What should I focus on today?",
];

/** Employee chat: a deliberately small panel — no tools, no deep links, no approvals, plain text only. Voice turns use the browser Web Speech API; audio never reaches our servers. */
export default function EmployeeChatPanel({
  bot,
  accountId = "",
  onClose,
  onVoicePhaseChange,
}: {
  bot: TourAgentDTO;
  /** Workspace employee id scoping the browser-held conversation key. */
  accountId?: string;
  onClose: () => void;
  /** Reports the voice state so the workstation HUD can show a "voice active" pill. */
  onVoicePhaseChange?: (phase: VoicePhase) => void;
}) {
  const getClientSnapshot = useCallback(() => readOrCreateSessionId(accountId), [accountId]);
  const sessionId = useSyncExternalStore(subscribeNoop, getClientSnapshot, getServerSnapshot);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const voice = useVoiceChat({ draft, setDraft, send });
  useEffect(() => {
    onVoicePhaseChange?.(voice.phase);
    return () => onVoicePhaseChange?.("idle");
  }, [voice.phase, onVoicePhaseChange]);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    fetch(`/api/employee/chat?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return { messages: [] as ChatMessageDTO[] };
        return (await res.json()) as { messages?: ChatMessageDTO[] };
      })
      .then((data) => {
        if (!cancelled) setMessages(data.messages ?? []);
      })
      .catch(() => {
        if (!cancelled) setError("Your conversation could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, pending]);

  async function send(raw: string): Promise<ChatMessageDTO | null> {
    const message = raw.trim();
    if (!message || pending || !sessionId) return null;
    voice.end();
    setDraft("");
    setPending(true);
    setError(null);
    setNotice(null);
    // Optimistic user bubble; the authoritative row replaces it on response.
    setMessages((prev) => [...prev, { id: -Date.now(), role: "user", content: message, source: "user", sourceLabel: "", createdAt: new Date().toISOString() }]);
    try {
      const res = await fetch("/api/employee/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, message }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: ChatMessageDTO[];
        notice?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "The message could not be sent. Please try again.");
        setMessages((prev) => prev.filter((m) => m.id > 0));
        setDraft(message);
        return null;
      }
      const saved = data.messages ?? [];
      setMessages((prev) => [...prev.filter((m) => m.id > 0), ...saved]);
      setNotice(data.notice ?? null);
      return saved.findLast((m) => m.role === "assistant") ?? null;
    } catch {
      setError("You appear to be offline. Your message was not sent.");
      setMessages((prev) => prev.filter((m) => m.id > 0));
      setDraft(message);
      return null;
    } finally {
      setPending(false);
    }
  }

  return (
    <aside
      aria-label={`Chat with ${bot.name}`}
      className="absolute right-0 top-0 z-20 flex h-full w-full flex-col border-l border-line bg-surface/95 backdrop-blur-xl sm:w-[400px]"
    >
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <BotAvatar agent={bot} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold text-ink">{bot.name}</p>
          <p className="truncate text-[12px] text-ink-2">{bot.title} · your AI assistant</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="grid size-10 place-items-center rounded-xl text-ink-2 hover:bg-paper hover:text-ink"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !pending ? (
          <div className="rounded-2xl border border-line bg-paper p-4">
            <p className="text-[15px] leading-relaxed text-ink">
              Hi! I&apos;m {bot.name}. Ask me about your work, your tasks, the projects you&apos;re on or anything in the office.
            </p>
            <ul className="mt-3 flex flex-col items-start gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion}>
                  <button
                    type="button"
                    onClick={() => void send(suggestion)}
                    className="rounded-full border border-line-2 bg-surface px-3.5 py-2 text-left text-[13px] font-medium text-ink hover:border-mint-600 hover:bg-mint-50"
                  >
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
            {voice.canListen ? (
              <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-2">
                Prefer speaking? Tap the mic in the composer — your words appear as you talk, and {bot.name} answers out loud.
              </p>
            ) : (
              <p className="mt-3 border-t border-line pt-3 text-[12px] leading-relaxed text-ink-3">
                Voice input needs Chrome or Edge. Your browser doesn&apos;t offer the Web Speech API, so you can type here instead.
              </p>
            )}
          </div>
        ) : null}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[86%] break-words whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[15px] leading-relaxed text-on-ink">
                {m.content}
              </p>
            </div>
          ) : (
            <div key={m.id} className="flex justify-start">
              <div className="max-w-[86%] rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-2.5">
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink"><EmployeeChatContent content={m.content} verifiedActions={m.verifiedActions} verifiedDecisions={m.verifiedDecisions} /></p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-3">
                    <Bot size={11} aria-hidden="true" />
                    {m.sourceLabel || "Assistant"}
                  </p>
                  <ListenButton reply={m} voice={voice} />
                </div>
              </div>
            </div>
          ),
        )}
        {pending ? (
          <div className="flex w-fit items-center gap-1.5 rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-3" aria-label="Assistant is typing">
            {[0, 1, 2].map((i) => (
              <span key={i} className="typing-dot size-1.5 rounded-full bg-ink-3" style={{ animationDelay: `${i * 0.16}s` }} />
            ))}
          </div>
        ) : null}
      </div>

      <div className="border-t border-line p-3">
        {notice ? <p className="mb-2 rounded-lg bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">{notice}</p> : null}
        {error ? <p role="alert" className="mb-2 rounded-lg bg-clay-100 px-3 py-2 text-[13px] font-medium text-clay-800">{error}</p> : null}
        <ChatComposer
          id="employee-chat-input"
          label="Message your assistant"
          placeholder="Ask your assistant…"
          draft={draft}
          setDraft={setDraft}
          voice={voice}
          pending={pending}
          disabled={pending || !sessionId}
          settingsOpen
        />
      </div>
    </aside>
  );
}
