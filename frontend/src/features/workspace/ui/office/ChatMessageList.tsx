"use client";

import { RefreshCw } from "lucide-react";
import { Bubble } from "./panel-shared";
import { ChatAssistantMessage } from "./ChatAssistantMessage";
import type { ChatPanelModel } from "./use-chat-actions";

export function ChatMessageList({ panel }: { panel: ChatPanelModel }) {
  const { agent, archived, connected, decisionNote, load, logRef, messages, pending, send, sessionId, status, suggestions, toolOutcomes, visitorName } = panel;
  return (
    <div ref={logRef} role="log" aria-live="polite" aria-label={`Conversation with ${agent.name}`} className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
      {status === "loading" && (
        <div className="space-y-3" aria-hidden="true">
          <div className="h-14 w-4/5 animate-pulse rounded-2xl bg-paper" />
          <div className="ml-auto h-10 w-3/5 animate-pulse rounded-2xl bg-paper" />
        </div>
      )}

      {status === "failed" && (
        <div className="rounded-2xl border border-line bg-paper p-4 text-sm">
          <p className="font-semibold">The earlier conversation could not be loaded.</p>
          <p className="mt-1 text-ink-2">You can still send a new message, or try loading it again.</p>
          <button type="button" className="btn btn-sm btn-outline mt-3" onClick={() => void load(sessionId)}>
            <RefreshCw size={14} aria-hidden="true" />
            Try again
          </button>
        </div>
      )}

      {status === "ready" && messages.length === 0 && (
        <div>
          <Bubble>
            {visitorName ? `Welcome, ${visitorName.split(" ")[0]}. ` : "Hello. "}
            I&apos;m {agent.name}, {agent.title} at RIMORA.{" "}
            {agent.tier === "concierge"
              ? "Ask me about our projects, who to talk to, working hours or where to find things."
              : "Ask me about my work, my projects or anything else in the office."}
          </Bubble>
          <ul className="mt-4 flex flex-col items-start gap-2">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => void send(s)}
                  disabled={pending || archived}
                  className="min-h-10 rounded-full border border-line-2 bg-surface px-3.5 text-left text-[13px] font-medium text-ink hover:border-mint-600 hover:bg-mint-50"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex justify-end">
            <p className="max-w-[86%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-on-ink">
              {m.content}
            </p>
          </div>
        ) : (
          <ChatAssistantMessage key={m.id} panel={panel} message={m} />
        ),
      )}

      {connected && toolOutcomes.length > 0 && (
        <div className="rounded-xl border border-line bg-paper px-3 py-2 text-[12px] text-ink-2">
          <p className="font-semibold text-ink">Tool activity</p>
          <ul className="mt-1 space-y-1">
            {toolOutcomes.map((outcome, index) => (
              <li key={`${outcome.name}-${index}`}>
                <span className="font-semibold text-ink">{outcome.name}</span>{" "}
                {outcome.status.replace(/_/g, " ")}
                {outcome.error && <span className="text-ink-3"> — {outcome.error}</span>}
                {outcome.status === "awaiting_approval" && outcome.requestId && (
                  <>
                    {" · "}
                    <a className="font-semibold text-lake-700 hover:underline" href={`/tool-approvals/${outcome.requestId}`}>
                      review request
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pending && (
        <div className="flex w-fit items-center gap-1.5 rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-3.5" aria-label={`${agent.name} is typing`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot size-1.5 rounded-full bg-ink-3" style={{ animationDelay: `${i * 0.16}s` }} />
          ))}
        </div>
      )}
      {decisionNote && (
        <p role="status" className="w-fit rounded-xl border border-line bg-paper px-3 py-1.5 text-[12px] text-ink-2">
          {decisionNote}
        </p>
      )}
    </div>
  );
}
