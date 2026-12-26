"use client";

import { useChatToolGates, type ChatToolGatesConsoleProps } from "./use-chat-tool-gates";
import { ChatToolGatesIntro } from "./ChatToolGatesIntro";
import { ChatToolGatesMatrix } from "./ChatToolGatesMatrix";
import { ChatToolGatesSaveBar } from "./ChatToolGatesSaveBar";

export function ChatToolGatesConsole(props: ChatToolGatesConsoleProps) {
  const panel = useChatToolGates(props);
  return (
    <div className="mt-4 space-y-4">
      <section className="card space-y-3 p-4">
        <ChatToolGatesIntro panel={panel} />
        <ChatToolGatesMatrix panel={panel} />
        <ChatToolGatesSaveBar panel={panel} />
      </section>
    </div>
  );
}
