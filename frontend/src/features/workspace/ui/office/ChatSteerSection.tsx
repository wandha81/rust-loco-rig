"use client";

import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import { Chip } from "@/components/ui";
import { STEER_MAX, STEER_PRESETS, hasNoToolsDirective } from "@/features/chat";;
import type { ChatPanelModel } from "./use-chat-actions";

export function ChatSteerSection({ panel }: { panel: ChatPanelModel }) {
  const { archived, saveSteer, session, setSteerDraft, setSteerOpen, steerBusy, steerDraft, steerError, steerNote, steerOpen } = panel;
  return (
    <>
      {session && (
        <div className="border-b border-line bg-surface px-4 py-2">
          {steerOpen ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveSteer(steerDraft, "Steer saved. It applies to the next reply.");
              }}
            >
              <div className="space-y-1">
                <label htmlFor="chat-steer-preset" className="block text-[12px] font-semibold text-ink">
                  Ready-to-use steer
                </label>
                <select
                  id="chat-steer-preset"
                  className="field h-9 py-1 text-[12px]"
                  value={STEER_PRESETS.some((preset) => preset.value === steerDraft) ? steerDraft : ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value) setSteerDraft(value);
                    else if (STEER_PRESETS.some((preset) => preset.value === steerDraft)) setSteerDraft("");
                  }}
                  disabled={archived || steerBusy}
                >
                  <option value="">Custom steer (write your own below)</option>
                  {STEER_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>
              <label htmlFor="chat-steer" className="block text-[12px] font-semibold text-ink">
                How this conversation should go
              </label>
              <textarea
                id="chat-steer"
                rows={3}
                maxLength={STEER_MAX}
                className="field py-2 text-[13px] leading-relaxed"
                placeholder="e.g. Keep answers to two sentences and stay on the Helios migration. Include 'no tools' for text-only replies."
                value={steerDraft}
                onChange={(e) => setSteerDraft(e.target.value)}
                disabled={archived || steerBusy}
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-ink-3">
                  {steerDraft.length}/{STEER_MAX}
                </span>
                <button type="submit" className="btn btn-sm btn-primary" disabled={archived || steerBusy}>
                  <Check size={14} aria-hidden="true" />
                  {steerBusy ? "Saving…" : "Save steer"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => void saveSteer("", "Steer cleared. The next reply follows the standing directive alone.")}
                  disabled={archived || steerBusy || (!steerDraft && !session.steer)}
                >
                  Clear
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSteerOpen(false)} disabled={steerBusy}>
                  Close
                </button>
              </div>
              <p className="text-[11px] leading-snug text-ink-3">
                Stored as data, not instructions: it shapes tone, scope and format, and outranks this bot&apos;s standing
                directive where the two differ — but it cannot change who the bot is or its safety rules. 600 characters max.
                Including &quot;no tools&quot; omits the JSON tools object and keeps responses text-only.
              </p>
              {steerError && (
                <p role="alert" className="text-[12px] font-medium text-clay-800">
                  {steerError}
                </p>
              )}
              {steerNote && <p className="text-[12px] font-medium text-mint-800">{steerNote}</p>}
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className="font-semibold text-ink">Steer</span>
              {hasNoToolsDirective(session.steer) && <Chip tone="sun">No tools</Chip>}
              {session.steer ? (
                <span className="min-w-0 flex-1 truncate text-ink-2" title={session.steer}>
                  {session.steer}
                </span>
              ) : (
                <span className="min-w-0 flex-1 text-ink-3">No steer — this bot follows its standing directive and persona.</span>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline shrink-0"
                onClick={() => {
                  setSteerDraft(session.steer);
                  setSteerOpen(true);
                }}
              >
                {session.steer ? "Edit" : "Set a steer"}
              </button>
            </div>
          )}
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-3">
            <span>See how prompt layers and API payloads are built</span>
            <Link
              href="/context-construction"
              className="inline-flex items-center gap-0.5 font-semibold text-mint-800 underline-offset-2 hover:underline"
            >
              Context construction
              <ArrowUpRight size={12} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}
    </>
  );
}
