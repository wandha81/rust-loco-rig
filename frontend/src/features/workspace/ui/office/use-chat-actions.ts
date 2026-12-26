"use client";

import { useVoiceChat } from "@/features/chat/ui/use-voice-chat";
import { archiveConversation, renameConversation, saveConversationSteer } from "@/features/chat/server/actions";
import { feedbackTargetForSegment } from "@/features/chat";;
import { hasNoToolsDirective } from "@/features/chat";;
import { ChatContentSegment } from "@/features/chat";;
import type { ChatDecisionContextDTO, ChatMessageDTO, ChatSessionDTO } from "@/features/chat";
import type { ChatAvailableTool, ChatSuggestedTool } from "@/features/chat";
import { SESSION_KEY_RE, makeSessionId, sendChatFeedback, writeChatFeedback, type ChatVote } from "./chat-panel-storage";
import type { ChatPanelState } from "./use-chat-panel";

export type ChatPanelModel = ChatPanelState & ReturnType<typeof useChatActions>;

/**
 * Chat panel actions on top of useChatPanel state: voice, sending, harness
 * decision confirmation, session switching/rename/archive, steer saving,
 * and optimistic feedback votes/clicks. Extracted verbatim from ChatPanel
 * (slice 4z); the voice hook is created here exactly as in the original
 * component, where `send` was a hoisted function declaration.
 */
export function useChatActions(chat: ChatPanelState) {
  const { agent, archived, busy, decisionBusy, decisionContext, draft, feedback, inputRef, load, mergeSession, pending, pendingDecision, session, sessionId, setAvailableTools, setBusy, setDecisionBusy, setDecisionContext, setDecisionNote, setDraft, setError, setFeedback, setLastUserMessage, setMessages, setNotice, setPanelError, setPending, setPendingDecision, setRenaming, setSession, setSessionId, setSessions, setSteerBusy, setSteerDraft, setSteerError, setSteerNote, setSteerOpen, setStatus, setSuggestedTools, setTitleDraft, setToolOutcomes, setToolsExpanded, steerBusy, titleDraft, visitorName } = chat;

  const voice = useVoiceChat({ draft, setDraft, send });

  /**
   * Second press only. This posts to the harness's own decision route — chat never implements a
   * second executor — and the local marker becomes inert after the refreshed load.
   */
  async function confirmDecision() {
    if (!pendingDecision || decisionBusy) return;
    const token = decisionContext?.csrfToken;
    if (!token) {
      setDecisionNote("Reload the chat to get a fresh approval token before confirming.");
      return;
    }
    setDecisionBusy(true);
    setDecisionNote(null);
    try {
      const res = await fetch(`/api/tool-approvals/${encodeURIComponent(pendingDecision.decision.requestId)}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": token },
        body: JSON.stringify({
          decision: pendingDecision.decision.decision,
          csrf_token: token,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDecisionNote(
          res.status === 401 || res.status === 403
            ? "Your approval form expired. Reload the chat and try again."
            : data.error || "That request could not be decided. Its recorded status is unchanged.",
        );
        return;
      }
      setDecisionNote(
        pendingDecision.decision.decision === "approved" ? "Request approved once." : "Request rejected once.",
      );
      setPendingDecision(null);
      if (sessionId) await load(sessionId);
    } catch {
      setDecisionNote("The decision could not be sent. The request is still pending.");
    } finally {
      setDecisionBusy(false);
    }
  }

  function startNew() {
    voice.end();
    const key = makeSessionId();
    setSessionId(key);
    setSession(null);
    setSessions((list) => list);
    setMessages([]);
    setDraft("");
    setNotice(null);
    setError(null);
    setPanelError(null);
    setToolOutcomes([]);
    setAvailableTools([]);
    setSuggestedTools([]);
    setLastUserMessage("");
    setToolsExpanded(false);
    setRenaming(false);
    setSteerOpen(false);
    setSteerDraft("");
    setSteerError(null);
    setSteerNote(null);
    setStatus("ready");
    inputRef.current?.focus();
  }

  function switchTo(key: string) {
    if (!SESSION_KEY_RE.test(key) || key === sessionId) return;
    voice.end();
    setSessionId(key);
    setRenaming(false);
    setSteerOpen(false);
    setError(null);
    setNotice(null);
    setToolOutcomes([]);
    setAvailableTools([]);
    setSuggestedTools([]);
    setLastUserMessage("");
    setToolsExpanded(false);
  }

  function markSaved(key: string) {
    setFeedback((current) => {
      const entry = current[key];
      if (!entry || entry.saved) return current;
      const next = { ...current, [key]: { ...entry, saved: true } };
      writeChatFeedback(agent.id, next);
      return next;
    });
  }

  function voteOn(messageId: number, vote: ChatVote) {
    const key = String(messageId);
    const current = feedback[key] ?? { vote: null, clicks: 0, saved: false };
    const clearing = current.vote === vote;
    const next = { ...feedback, [key]: { ...current, vote: clearing ? null : vote } };
    setFeedback(next);
    writeChatFeedback(agent.id, next);
    if (!sessionId) return;
    sendChatFeedback(
      {
        sessionId,
        messageId,
        kind: clearing ? "clear_vote" : vote === "up" ? "helpful" : "not_helpful",
      },
      () => markSaved(key),
    );
  }

  function noteInteraction(messageId: number, segment: ChatContentSegment) {
    const key = String(messageId);
    const current = feedback[key] ?? { vote: null, clicks: 0, saved: false };
    const next = { ...feedback, [key]: { ...current, clicks: Math.min(current.clicks + 1, 9999) } };
    setFeedback(next);
    writeChatFeedback(agent.id, next);
    if (!sessionId) return;
    const target = feedbackTargetForSegment(segment);
    sendChatFeedback(
      { sessionId, messageId, kind: "click", targetKind: target.kind, targetRef: target.ref },
      () => markSaved(key),
    );
  }

  async function send(text: string, options?: { useTools?: boolean; preferredTool?: string }): Promise<ChatMessageDTO | null> {
    const message = text.trim();
    if (!message || pending || archived) return null;
    voice.end();
    setPending(true);
    setError(null);
    if (!options?.useTools) setLastUserMessage(message);
    setSuggestedTools([]);
    setAvailableTools([]);
    setToolsExpanded(false);
    const temp: ChatMessageDTO = {
      // This runs only in response to a user sending a message.
      id: -Date.now(),
      role: "user",
      content: message,
      source: "user",
      sourceLabel: "",
      createdAt: new Date().toISOString(),
    };
    setMessages((m) => [...m, temp]);
    if (!options?.useTools) setDraft("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId: agent.id,
          sessionId,
          message,
          visitorName: visitorName ?? "",
          ...(options?.useTools ? { useTools: true } : {}),
          ...(options?.preferredTool ? { preferredTool: options.preferredTool } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: ChatMessageDTO[];
        decisionContext?: ChatDecisionContextDTO;
        notice?: string | null;
        error?: string;
        session?: ChatSessionDTO;
        tools?: { name: string; status: string; requestId?: string; error?: string }[];
        availableTools?: ChatAvailableTool[];
        suggestedTools?: ChatSuggestedTool[];
      };
      if (!res.ok || !data.messages) {
        throw new Error(data.error || "The message could not be sent. Please try again.");
      }
      const saved = data.messages;
      setMessages((m) => [...m.filter((x) => x.id !== temp.id), ...saved]);
      setNotice(data.notice ?? null);
      if (data.decisionContext) setDecisionContext(data.decisionContext);
      setToolOutcomes(data.tools ?? []);
      setAvailableTools(data.availableTools ?? []);
      setSuggestedTools(data.suggestedTools ?? []);
      if (data.session) mergeSession(data.session);
      return saved.findLast((m) => m.role === "assistant") ?? null;
    } catch (err) {
      setMessages((m) => m.filter((x) => x.id !== temp.id));
      if (!options?.useTools) setDraft(message);
      setError(
        err instanceof Error && !(err instanceof TypeError) && err.message
          ? err.message
          : "The message could not be sent. Check your connection and try again.",
      );
      return null;
    } finally {
      setPending(false);
      inputRef.current?.focus();
    }
  }

  async function rename() {
    if (busy) return;
    setBusy("rename");
    setPanelError(null);
    try {
      const result = await renameConversation(sessionId, titleDraft);
      if (!result.ok) {
        setPanelError(result.error);
        return;
      }
      setSession((current) => (current ? { ...current, title: result.data.title } : current));
      setSessions((list) => list.map((s) => (s.sessionId === sessionId ? { ...s, title: result.data.title } : s)));
      setRenaming(false);
    } catch {
      setPanelError("The name could not be saved. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleArchive() {
    if (busy || !session) return;
    voice.end();
    setBusy("archive");
    setPanelError(null);
    try {
      const result = await archiveConversation(sessionId, !session.archived);
      if (!result.ok) {
        setPanelError(result.error);
        return;
      }
      mergeSession({ ...session, archived: result.data.archived });
      setNotice(null);
    } catch {
      setPanelError("The conversation could not be archived. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function saveSteer(value: string, done: string) {
    if (steerBusy) return;
    setSteerBusy(true);
    setSteerError(null);
    setSteerNote(null);
    try {
      const result = await saveConversationSteer(sessionId, value);
      if (!result.ok) {
        setSteerError(result.error);
        return;
      }
      setSteerDraft(result.data.steer);
      setSession((current) => (current ? { ...current, steer: result.data.steer } : current));
      setSessions((list) => list.map((s) => (s.sessionId === sessionId ? { ...s, steer: result.data.steer } : s)));
      if (hasNoToolsDirective(result.data.steer)) {
        setAvailableTools([]);
        setSuggestedTools([]);
        setToolsExpanded(false);
      }
      setSteerNote(done);
    } catch {
      setSteerError("The steer could not be saved. Check your connection and try again.");
    } finally {
      setSteerBusy(false);
    }
  }

  return { confirmDecision, markSaved, noteInteraction, rename, saveSteer, send, startNew, switchTo, toggleArchive, voice, voteOn };
}
