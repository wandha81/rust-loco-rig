"use client";

import Link from "next/link";
import { ChevronRight, ClipboardCheck, Inbox, Loader2 } from "lucide-react";
import { HitlDialog } from "@/features/approvals/ui/HitlDialog";
import { ageLabel } from "./hitl-center-helpers";
import { MeetingDecision } from "./HitlMeetingDecision";
import { ToolDecision } from "./HitlToolDecision";
import type { HitlCenterModel } from "./use-hitl-center";

/**
 * The HITL inbox launcher and dialog, destructuring the center hook
 * model so the body stays byte-identical (slice 4ao).
 */
export function HitlCenterView({ panel }: { panel: HitlCenterModel }) {
  const { items, open, setOpen, selectedId, loading, busy, error, notice, selected, openQueue, selectItem, decideMeeting, decideTool } = panel;
  return (
    <>
      <button
        type="button"
        onClick={openQueue}
        aria-label={items.length ? `Open ${items.length} pending decisions` : "Open decision inbox"}
        className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2 rounded-full border border-ink/10 bg-ink px-3.5 py-2.5 text-[12px] font-semibold text-on-ink shadow-float transition-transform hover:scale-[1.02] sm:right-6 lg:bottom-6"
      >
        <span className="relative">
          <Inbox size={16} aria-hidden="true" />
          {items.length > 0 && (
            <span className="absolute -top-2 -right-2 grid min-w-4 place-items-center rounded-full bg-clay-500 px-1 font-mono text-[9px] leading-4 font-bold text-white">
              {items.length > 99 ? "99+" : items.length}
            </span>
          )}
        </span>
        <span className="hidden sm:inline">{items.length ? `${items.length} decision${items.length === 1 ? "" : "s"}` : "Decisions"}</span>
      </button>

      <HitlDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Human decisions"
        description="Pending human-in-the-loop items for the acting CEO. Choose an item, then act. Nothing is decided until you confirm."
        size="xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-3">
            <span>
              {loading
                ? "Loading pending items…"
                : items.length
                  ? `${items.length} item${items.length === 1 ? "" : "s"} waiting · updates every 20s`
                  : "No pending items. This queue refreshes automatically."}
            </span>
            <Link href="/meetings" className="font-semibold text-lake-700 hover:underline">
              All meetings
            </Link>
          </div>
        }
      >
        {loading && items.length === 0 ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-2">
            <Loader2 size={15} className="animate-spin" aria-hidden="true" /> Reading pending decisions…
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-2 p-8 text-center">
            <ClipboardCheck size={28} className="mx-auto text-mint-600" aria-hidden="true" />
            <p className="mt-2 text-[14px] font-semibold">You are all caught up</p>
            <p className="mt-1 text-[12px] text-ink-2">
              New meeting confirmations and tool approvals will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
            <ul className="space-y-1.5" aria-label="Pending decisions">
              {items.map((item) => {
                const active = item.id === selectedId;
                return (
                  <li key={`${item.kind}-${item.id}`}>
                    <button
                      type="button"
                      onClick={() => selectItem(item.id)}
                      aria-current={active ? "true" : undefined}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? "border-ink bg-paper"
                          : "border-line bg-surface hover:border-ink-3 hover:bg-paper/60"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${item.kind === "meeting" ? "bg-lake-100 text-lake-800" : "bg-sun-100 text-sun-800"}`}>
                          {item.kind === "meeting" ? "Meeting" : "Tool"}
                        </span>
                        <ChevronRight size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
                      </span>
                      <span className="mt-1 block truncate text-[13px] font-semibold text-ink">{item.title}</span>
                      <span className="mt-0.5 block text-[11px] text-ink-3">
                        {ageLabel(item.createdAt)} · {item.kind === "meeting" ? item.place : "tool request"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="min-w-0 rounded-xl border border-line bg-paper p-3.5">
              {notice && (
                <p role="status" className="mb-3 rounded-lg bg-mint-100 px-3 py-2 text-[12px] font-medium text-mint-800">
                  {notice}
                </p>
              )}
              {error && (
                <p role="alert" className="mb-3 rounded-lg bg-clay-100 px-3 py-2 text-[12px] font-medium text-clay-800">
                  {error}
                </p>
              )}
              {selected ? (
                selected.kind === "meeting" ? (
                  <MeetingDecision
                    key={selected.id}
                    item={selected}
                    busy={busy}
                    onDecide={(action, extra) => void decideMeeting(selected, action, extra)}
                  />
                ) : (
                  <ToolDecision key={selected.id} item={selected} busy={busy} onDecide={(decision) => void decideTool(selected, decision)} />
                )
              ) : (
                <p className="text-[13px] text-ink-2">Select a pending item to see its actions.</p>
              )}
            </div>
          </div>
        )}
      </HitlDialog>
    </>
  );
}
