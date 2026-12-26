"use client";

import { Chip } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { PanelHeader } from "./panel-shared";
import { useChatPanel, type ChatPanelProps } from "./use-chat-panel";
import { useChatActions, type ChatPanelModel } from "./use-chat-actions";
import { ChatComposerArea } from "./ChatComposerArea";
import { ChatMessageList } from "./ChatMessageList";
import { ChatSessionBar } from "./ChatSessionBar";
import { ChatSteerSection } from "./ChatSteerSection";

export function ChatPanel(props: ChatPanelProps) {
  const chat = useChatPanel(props);
  const actions = useChatActions(chat);
  const panel: ChatPanelModel = { ...chat, ...actions };
  const { agent, archived, providerName, session } = panel;
  const { connected, model, onBack } = props;
  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[420px] flex-col lg:h-full">
      <PanelHeader onBack={onBack}>
        <div className="flex min-w-0 items-center gap-3">
          <BotAvatar agent={agent} size={40} />
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg leading-tight font-bold">{agent.name}</h2>
            <p className="truncate text-[13px] text-ink-2">{session?.title || agent.title}</p>
          </div>
        </div>
      </PanelHeader>
      <ChatSessionBar panel={panel} />
      <div className="border-b border-line bg-paper px-4 py-2.5 text-[13px] leading-snug text-ink-2">
        {connected && model ? (
          <p className="flex flex-wrap items-center gap-2">
            <Chip tone="mint" dot>
              Connected
            </Chip>
            <span>
              Answers come from <strong className="font-semibold text-ink">{model.label}</strong> via {providerName}.
            </span>
          </p>
        ) : (
          <div className="flex items-start gap-2">
            <span className="mt-px shrink-0">
              <Chip tone="sun" dot>
                Local assistant
              </Chip>
            </span>
            <p>
              {model ? (
                <>
                  {agent.name} is set to <strong className="font-semibold text-ink">{model.label}</strong>, but no{" "}
                  {providerName} key is configured on the server. Local replies use role, skills, assigned work, and scoped notes.
                </>
              ) : (
                <>No model is assigned to {agent.name}. Local replies use role, skills, assigned work, and scoped notes.</>
              )}
            </p>
          </div>
        )}
      </div>
      <ChatSteerSection panel={panel} />
      {archived && (
        <div className="border-b border-line bg-sun-100 px-4 py-2 text-[12px] font-medium text-sun-800">
          This conversation is archived and read-only. Restore it to keep talking.
        </div>
      )}
      <ChatMessageList panel={panel} />
      <ChatComposerArea panel={panel} />
    </div>
  );
}
