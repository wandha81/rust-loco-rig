"use client";

import type { ChatToolGatesConsoleModel } from "./use-chat-tool-gates";

/**
 The gates save bar with status line and save action.
 */
export function ChatToolGatesSaveBar({ panel }: { panel: ChatToolGatesConsoleModel }) {
  const { isPending, status, onSave, isCeo, demoMode } = panel;
  return (
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <button
          type="button"
          onClick={onSave}
          disabled={!isCeo || isPending}
          className="rounded-lg bg-mint-700 px-3 py-2 text-[13px] font-semibold text-white hover:bg-mint-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? "Saving…" : "Save chat tool gates"}
        </button>
        {!isCeo && !demoMode && (
          <p className="text-[12px] text-ink-3">Only the owner CEO can change chat tool gates.</p>
        )}
        {demoMode && !isCeo && (
          <p className="text-[12px] text-ink-3">Demo mode: sign in as the owner CEO to change chat tool gates.</p>
        )}
        {status.kind === "ok" && <p className="text-[12px] font-medium text-mint-700">{status.message}</p>}
        {status.kind === "error" && <p className="text-[12px] font-medium text-clay-700">{status.message}</p>}
      </div>
  );
}
