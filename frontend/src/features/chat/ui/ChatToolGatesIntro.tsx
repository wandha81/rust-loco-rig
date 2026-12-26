"use client";

import { Chip } from "@/components/ui";
import type { ChatToolGatesConsoleModel } from "./use-chat-tool-gates";

/**
 The gates intro: title, CEO/demo badges, and the explainer panel.
 */
export function ChatToolGatesIntro({ panel }: { panel: ChatToolGatesConsoleModel }) {
  const { selected, tools, ranks } = panel;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-[16px] font-bold">Challenge-token chat access</h2>
          <p className="max-w-3xl text-[13px] text-ink-2">
            Granted ranks can use selected tools in chat with the same challenge-token guardrails as
            operator-direct chat. For a write-risk tool, the bot pauses and asks for a one-time confirmation
            token before execution. Reads still follow normal tool policy.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip tone="mint">Owner CEO built-in</Chip>
          <Chip tone="mint">CTO built-in</Chip>
        </div>
      </div>

      <div className="rounded-xl bg-paper p-3 text-[12px] text-ink-2 ring-1 ring-line">
        <p className="font-semibold text-ink">Built-in direct chat access</p>
        <p className="mt-1">
          The owner CEO and CTO chats already have operator-direct tool access with challenge-token guardrails.
          Grants below are additive for other ranks.
        </p>
      </div>
    </>
  );
}
