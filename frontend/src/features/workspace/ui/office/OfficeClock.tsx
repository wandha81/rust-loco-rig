"use client";

import { Pause } from "lucide-react";
import { fmtMin } from "@/features/workspace";
import { BOT_ALWAYS_ON, BOT_MOVEMENT, JUMPS, SPEEDS } from "./office-walk-planning";
import { DAY_END, DAY_START } from "./office-view-shared";
import type { OfficeViewModel } from "./use-office-actions";

export function OfficeClock({ panel }: { panel: OfficeViewModel }) {
  const { goLive, minute, mode, replayAt, speed, speedRef } = panel;
  return (
    <div className="z-10 border-b border-line bg-surface px-4 py-3 backdrop-blur-xl sm:absolute sm:top-3 sm:left-3 sm:w-[352px] sm:rounded-2xl sm:border sm:bg-surface/95 sm:p-3.5 sm:shadow-float sm:backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 sm:items-start">
        <div>
          <p className="eyebrow sr-only sm:not-sr-only">Office clock</p>
          <p className="font-mono text-[26px] leading-none font-semibold tracking-tight tabular-nums sm:mt-1.5 sm:text-[28px]">
            {minute === null ? "--:--" : fmtMin(minute)}
          </p>
        </div>
        <div role="group" aria-label="Clock mode" className="flex rounded-xl bg-paper p-1 ring-1 ring-line ring-inset">
          <button
            type="button"
            aria-pressed={mode === "live"}
            onClick={goLive}
            className={`min-h-9 rounded-lg px-3 text-[13px] font-semibold ${mode === "live" ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink"}`}
          >
            Live
          </button>
          <button
            type="button"
            aria-pressed={mode === "replay"}
            onClick={() => replayAt(null)}
            className={`min-h-9 rounded-lg px-3 text-[13px] font-semibold ${mode === "replay" ? "bg-ink text-on-ink" : "text-ink-2 hover:text-ink"}`}
          >
            Replay
          </button>
        </div>
      </div>

      <p className="mt-1.5 hidden text-[12px] text-ink-3 sm:block">
        {mode === "live"
          ? "Following your local time."
          : speed === 0
            ? "Replay paused. Drag the timeline to scrub."
            : `Replaying the day at ${speed}× speed.`}
      </p>

      {BOT_MOVEMENT !== "full" && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
          <span className="rounded-full bg-paper px-2 py-0.5 font-semibold text-ink-2 ring-1 ring-line ring-inset">
            {BOT_MOVEMENT === "off" ? "Static office" : "Calm movement"}
          </span>{" "}
          {BOT_MOVEMENT === "off"
            ? "Every bot stays at its desk. Set NEXT_PUBLIC_OFFICE_BOT_MOVEMENT=full and rebuild to restore movement."
            : "Bots walk at half speed and take fewer optional walks."}
        </p>
      )}

      {BOT_ALWAYS_ON && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-3">
          <span className="rounded-full bg-paper px-2 py-0.5 font-semibold text-ink-2 ring-1 ring-line ring-inset">
            24/7 bots
          </span>{" "}
          Bots work outside their shifts. Meals, stand-ups, and meetings still run on schedule.
        </p>
      )}

      <input
        type="range"
        className="scrub mt-1 sm:mt-1.5"
        min={DAY_START}
        max={DAY_END}
        step={5}
        value={Math.max(DAY_START, Math.min(DAY_END, minute ?? DAY_START))}
        onChange={(e) => replayAt(Number(e.target.value))}
        aria-label="Office time"
        aria-valuetext={minute === null ? undefined : fmtMin(minute)}
      />
      <div className="hidden justify-between font-mono text-[10px] text-ink-3 sm:flex" aria-hidden="true">
        {["06", "10", "14", "18", "22"].map((h) => (
          <span key={h}>{h}:00</span>
        ))}
      </div>

      {mode === "replay" && (
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => replayAt(null, speed === 0 ? 60 : 0)}
            aria-pressed={speed === 0}
            className={`btn btn-sm ${speed === 0 ? "btn-dark" : "btn-outline"}`}
          >
            <Pause size={14} aria-hidden="true" />
            {speed === 0 ? "Paused" : "Pause"}
          </button>
          <div role="group" aria-label="Replay speed" className="flex flex-1 rounded-lg bg-paper p-0.5 ring-1 ring-line ring-inset">
            {SPEEDS.map((s) => (
              <button
                key={s.v}
                type="button"
                aria-pressed={speed === s.v}
                onClick={() => replayAt(null, s.v)}
                className={`min-h-8 flex-1 rounded-md font-mono text-[12px] font-semibold ${speed === s.v ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-ink-3 hover:text-ink"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-2.5 hidden flex-wrap gap-1.5 sm:flex" role="group" aria-label="Jump to a moment in the day">
        {JUMPS.map((j) => (
          <button
            key={j.label}
            type="button"
            onClick={() => replayAt(j.m, speedRef.current === 0 ? 60 : undefined)}
            className="min-h-8 rounded-full border border-line-2 bg-surface px-2.5 text-[12px] font-medium text-ink-2 hover:border-mint-600 hover:bg-mint-50 hover:text-ink"
          >
            {j.label}
          </button>
        ))}
      </div>
    </div>
  );
}
