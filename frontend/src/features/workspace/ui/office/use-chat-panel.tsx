"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PROVIDER_LABEL } from "@/shared/model";
import type { ChatAvailableTool, ChatSuggestedTool } from "@/features/chat";
import type { ChatDecisionContextDTO, ChatMessageDTO, ChatSessionDTO, ChatVerifiedDecision } from "@/features/chat";
import type { AgentRosterDTO } from "@/features/agents";
import type { ModelDTO } from "@/shared/model";
import { SESSION_KEY_RE, makeSessionId, readChatFeedback, rememberSessionId, storedSessionId, type LocalChatFeedback } from "./chat-panel-storage";

export interface ChatPanelProps {
  agent: AgentRosterDTO;
  model: ModelDTO | null;
  connected: boolean;
  visitorName: string | null;
  suggestions: string[];
  onBack: () => void;
  initialSessionId?: string;
}

export type ChatPanelState = ReturnType<typeof useChatPanel>;

/**
 * Chat panel state: session/message stores, load + resume effects, session
 * merging, and derived session lists. Extracted verbatim from ChatPanel
 * (slice 4z); the action handlers live in useChatActions on top of this
 * state, and the JSX sections destructure the merged panel model.
 */
export function useChatPanel({ agent, connected, initialSessionId, model, suggestions, visitorName }: ChatPanelProps) {
  const [sessionId, setSessionId] = useState(initialSessionId ?? "");
  const [session, setSession] = useState<ChatSessionDTO | null>(null);
  const [sessions, setSessions] = useState<ChatSessionDTO[]>([]);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Tool outcomes for the last turn: names, statuses and links only — never arguments or results.
  const [toolOutcomes, setToolOutcomes] = useState<{ name: string; status: string; requestId?: string; error?: string }[]>([]);
  // Tool suggestions returned after a text-first inference turn when this bot has tools available.
  const [availableTools, setAvailableTools] = useState<ChatAvailableTool[]>([]);
  const [suggestedTools, setSuggestedTools] = useState<ChatSuggestedTool[]>([]);
  const [lastUserMessage, setLastUserMessage] = useState("");
  const [toolsExpanded, setToolsExpanded] = useState(false);
  // Optimistic validation signals; acknowledged events are also kept in the owner-scoped trail.
  const [feedback, setFeedback] = useState<Record<string, LocalChatFeedback>>({});
  // Explicit harness decisions: a marker only becomes a button when the server verified the row.
  const [decisionContext, setDecisionContext] = useState<ChatDecisionContextDTO | null>(null);
  const [pendingDecision, setPendingDecision] = useState<{ messageId: number; decision: ChatVerifiedDecision } | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionNote, setDecisionNote] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<null | "rename" | "archive">(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [steerOpen, setSteerOpen] = useState(false);
  const [steerDraft, setSteerDraft] = useState("");
  const [steerBusy, setSteerBusy] = useState(false);
  const [steerNote, setSteerNote] = useState<string | null>(null);
  const [steerError, setSteerError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const archived = session?.archived ?? false;

  const load = useCallback(
    async (key: string) => {
      setStatus("loading");
      try {
        const res = await fetch(`/api/chat?agentId=${agent.id}&sessionId=${encodeURIComponent(key)}`, { cache: "no-store" });
        if (!res.ok) throw new Error("load failed");
        const data = (await res.json()) as {
          messages?: ChatMessageDTO[];
          session?: ChatSessionDTO | null;
          sessions?: ChatSessionDTO[];
          decisionContext?: ChatDecisionContextDTO;
        };
        setMessages(data.messages ?? []);
        setDecisionContext(data.decisionContext ?? null);
        setPendingDecision(null);
        setSession(data.session ?? null);
        setSessions(data.sessions ?? []);
        setSteerDraft(data.session?.steer ?? "");
        setSteerError(null);
        setSteerNote(null);
        setPanelError(null);
        setToolOutcomes([]);
        setAvailableTools([]);
        setSuggestedTools([]);
        setLastUserMessage("");
        setToolsExpanded(false);
        setStatus("ready");
      } catch {
        setStatus("failed");
      }
    },
    [agent.id],
  );

  // Pick the conversation to open: the one the URL names, else the last one this browser was in.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!sessionId) setSessionId(storedSessionId() || makeSessionId());
  }, [sessionId]);

  useEffect(() => {
    if (!SESSION_KEY_RE.test(sessionId)) return;
    rememberSessionId(sessionId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(sessionId);
  }, [sessionId, load]);

  // Read browser-only votes after mount so the server and first client render agree.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFeedback(readChatFeedback(agent.id));
  }, [agent.id]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, pending, status, toolOutcomes]);

  function mergeSession(updated: ChatSessionDTO) {
    setSession(updated);
    setSessions((list) => {
      const rest = list.filter((s) => s.sessionId !== updated.sessionId);
      const next = [updated, ...rest];
      return next.sort((a, b) => {
        if (a.archived !== b.archived) return a.archived ? 1 : -1;
        return (b.lastActivityAt ?? b.updatedAt).localeCompare(a.lastActivityAt ?? a.updatedAt);
      });
    });
  }

  const providerName = model ? PROVIDER_LABEL[model.provider] : null;
  const activeSessions = sessions.filter((s) => !s.archived);
  const archivedSessions = sessions.filter((s) => s.archived);

  return {
    activeSessions, agent, archived, archivedSessions, availableTools, busy, connected,
    decisionBusy, decisionContext, decisionNote, draft, error, feedback, inputRef,
    lastUserMessage, load, logRef, mergeSession, messages, model, notice, panelError,
    pending, pendingDecision, providerName, renaming, session, sessionId, sessions, setAvailableTools,
    setBusy, setDecisionBusy, setDecisionContext, setDecisionNote, setDraft, setError,
    setFeedback, setLastUserMessage, setMessages, setNotice, setPanelError, setPending,
    setPendingDecision, setRenaming, setSession, setSessionId, setSessions, setSteerBusy,
    setSteerDraft, setSteerError, setSteerNote, setSteerOpen, setStatus, setSuggestedTools,
    setTitleDraft, setToolOutcomes, setToolsExpanded, steerBusy, steerDraft, steerError,
    steerNote, steerOpen, status, suggestedTools, suggestions, titleDraft, toolOutcomes,
    toolsExpanded, visitorName,
  };
}
