"use client";

import Link from "next/link";
import { Archive, Plus, RotateCcw } from "lucide-react";
import { TITLE_MAX } from "@/features/chat";;
import type { ChatPanelModel } from "./use-chat-actions";

export function ChatSessionBar({ panel }: { panel: ChatPanelModel }) {
  const { activeSessions, archivedSessions, busy, panelError, rename, renaming, session, sessionId, sessions, setRenaming, setTitleDraft, startNew, switchTo, titleDraft, toggleArchive } = panel;
  return (
    <div className="border-b border-line bg-paper px-3 py-2">
      {renaming ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <label htmlFor="chat-title" className="sr-only">
            Conversation name
          </label>
          <input
            id="chat-title"
            className="field h-9 min-w-0 flex-1 py-1 text-[13px]"
            maxLength={TITLE_MAX}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn btn-sm btn-primary" disabled={busy !== null || !titleDraft.trim()}>
            {busy === "rename" ? "Saving…" : "Save"}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenaming(false)} disabled={busy !== null}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor="chat-session" className="sr-only">
            Conversation
          </label>
          <select
            id="chat-session"
            className="field h-9 min-w-0 flex-1 py-1 text-[12px]"
            value={sessions.some((s) => s.sessionId === sessionId) ? sessionId : ""}
            onChange={(e) => switchTo(e.target.value)}
          >
            {!sessions.some((s) => s.sessionId === sessionId) && <option value="">New conversation</option>}
            {activeSessions.map((s) => (
              <option key={s.sessionId} value={s.sessionId}>
                {s.title} · {s.messageCount} {s.messageCount === 1 ? "message" : "messages"}
              </option>
            ))}
            {archivedSessions.length > 0 && (
              <optgroup label="Archived">
                {archivedSessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.title} · archived
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button type="button" className="btn btn-sm btn-ghost" onClick={startNew} title="Start a new conversation" aria-label="Start a new conversation">
            <Plus size={14} aria-hidden="true" />
          </button>
          {session && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setTitleDraft(session.title);
                setRenaming(true);
              }}
              disabled={busy !== null}
            >
              Rename
            </button>
          )}
          {session && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void toggleArchive()} disabled={busy !== null}>
              {session.archived ? <RotateCcw size={14} aria-hidden="true" /> : <Archive size={14} aria-hidden="true" />}
              {session.archived ? "Restore" : "Archive"}
            </button>
          )}
          <Link href="/chats" className="text-[12px] font-semibold text-ink-2 underline-offset-2 hover:text-ink hover:underline">
            All
          </Link>
        </div>
      )}
      {panelError && (
        <p role="alert" className="mt-1.5 text-[12px] font-medium text-clay-800">
          {panelError}
        </p>
      )}
    </div>
  );
}
