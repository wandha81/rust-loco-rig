"use client";

import { Zap } from "lucide-react";
import { chatQuickResponses } from "@/features/chat";;

/**
 * The env-configured quick-response buttons shown above the chat composer (at most two;
 * see `chat-quick-responses.ts`). Renders nothing when no slot is configured. Clicking a
 * button hands its prompt text to the composer, which inserts it into the message box
 * ready to edit and send.
 */
export function ChatQuickResponseButtons({
  disabled,
  onPick,
}: {
  disabled?: boolean;
  onPick: (prompt: string) => void;
}) {
  // Literal member reads: Next.js inlines NEXT_PUBLIC_* only when they appear as written.
  const responses = chatQuickResponses({
    button1: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_1,
    button1Label: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_1_LABEL,
    button1Prompt: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_1_PROMPT,
    button2: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_2,
    button2Label: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_2_LABEL,
    button2Prompt: process.env.NEXT_PUBLIC_CHAT_RESPONSE_BUTTON_2_PROMPT,
  });
  if (!responses.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Quick responses">
      {responses.map((quick) => (
        <button
          key={quick.label}
          type="button"
          disabled={disabled}
          title={quick.prompt}
          onClick={() => onPick(quick.prompt)}
          className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-3 py-1 text-[12px] font-semibold text-ink-2 hover:border-accent hover:text-accent disabled:opacity-50"
        >
          <Zap size={12} aria-hidden="true" />
          {quick.label}
        </button>
      ))}
    </div>
  );
}
