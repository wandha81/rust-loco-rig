"use client";

import { Wrench } from "lucide-react";
import { ChatComposer } from "@/features/chat/ui/ChatComposer";
import { ChatQuickResponseButtons } from "@/features/chat/ui/ChatQuickResponseButtons";
import { CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS } from "@/features/chat";;
import { hasNoToolsDirective } from "@/features/chat";;
import type { ChatPanelModel } from "./use-chat-actions";

export function ChatComposerArea({ panel }: { panel: ChatPanelModel }) {
  const { agent, archived, availableTools, connected, draft, error, inputRef, lastUserMessage, notice, pending, send, session, setDraft, setToolsExpanded, suggestedTools, toolOutcomes, toolsExpanded, voice } = panel;
  return (
    <div className="border-t border-line p-3">
      {connected && notice && <p className="mb-2 rounded-lg bg-sun-100 px-3 py-2 text-[13px] font-medium text-sun-800">{notice}</p>}
      {connected && !pending && !archived && !hasNoToolsDirective(session?.steer) && toolOutcomes.length === 0 && availableTools.length > 0 && (
        <div className="mb-2 max-h-40 overflow-y-auto rounded-xl border border-line bg-paper px-3 py-2 text-[12px]">
          {suggestedTools.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <Wrench size={13} aria-hidden="true" />
                  Suggested tools for your message
                </span>
                {lastUserMessage && (
                  <button
                    type="button"
                    onClick={() => void send(`Use available tools for: ${lastUserMessage}`.slice(0, 2000), { useTools: true })}
                    className="text-[11px] font-semibold text-mint-800 hover:underline"
                  >
                    Run with tools
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {suggestedTools.map((tool) => (
                  <button
                    key={tool.name}
                    type="button"
                    title={`${tool.reason} — ${tool.description}`}
                    onClick={() =>
                      void send(
                        (lastUserMessage ? `Use ${tool.name}: ${lastUserMessage}` : `Use ${tool.name}`).slice(0, 2000),
                        { useTools: true, preferredTool: tool.name },
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-mint-600 hover:bg-mint-50"
                  >
                    <span className="font-mono font-semibold">{tool.name}</span>
                    <span className="text-[10px] text-ink-3">{tool.risk}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-ink-2">
                  <Wrench size={13} aria-hidden="true" />
                  {availableTools.length} {availableTools.length === 1 ? "tool" : "tools"} available for {agent.name}
                </span>
                <div className="flex items-center gap-2">
                  {lastUserMessage && (
                    <button
                      type="button"
                      onClick={() => void send(`Use available tools for: ${lastUserMessage}`.slice(0, 2000), { useTools: true })}
                      className="text-[11px] font-semibold text-mint-800 hover:underline"
                    >
                      Use tools
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setToolsExpanded((open) => !open)}
                    className="text-[11px] font-medium text-ink-3 hover:text-ink"
                  >
                    {toolsExpanded ? "Hide list" : "Pick tool"}
                  </button>
                </div>
              </div>
              {toolsExpanded && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {availableTools.map((tool) => (
                    <button
                      key={tool.name}
                      type="button"
                      title={tool.description}
                      onClick={() =>
                        void send(
                          (lastUserMessage ? `Use ${tool.name}: ${lastUserMessage}` : `Use ${tool.name}`).slice(0, 2000),
                          { useTools: true, preferredTool: tool.name },
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-mint-600 hover:bg-mint-50"
                    >
                      <span className="font-mono font-semibold">{tool.name}</span>
                      <span className="text-[10px] text-ink-3">{tool.risk}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mb-2 rounded-lg bg-clay-100 px-3 py-2 text-[13px] font-medium text-clay-800">
          {error}
        </p>
      )}
      {!archived && <ChatQuickResponseButtons disabled={pending} onPick={(prompt) => { setDraft((prev) => `${prev.trim() ? `${prev} ` : ""}${prompt}`.slice(0, CHAT_QUICK_RESPONSE_PROMPT_MAX_CHARS)); inputRef.current?.focus(); }} />}
      <ChatComposer
        id="chat-input"
        label={`Message ${agent.name}`}
        placeholder={archived ? "Archived — restore to keep talking" : `Ask ${agent.name} a question`}
        draft={draft}
        setDraft={setDraft}
        voice={voice}
        pending={pending}
        disabled={archived}
        inputRef={inputRef}
      />
    </div>
  );
}
