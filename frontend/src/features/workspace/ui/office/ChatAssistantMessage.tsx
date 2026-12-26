"use client";

import Link from "next/link";
import { ArrowUpRight, Check, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { ListenButton } from "@/features/chat/ui/ListenButton";
import { HitlDialog } from "@/features/approvals/ui/HitlDialog";
import { parseChatContent } from "@/features/chat";;
import type { ChatMessageDTO } from "@/features/chat";
import type { ChatPanelModel } from "./use-chat-actions";

export function ChatAssistantMessage({ panel, message: m }: { panel: ChatPanelModel; message: ChatMessageDTO }) {
  const { confirmDecision, decisionBusy, feedback, noteInteraction, pendingDecision, setDecisionNote, setPendingDecision, voice, voteOn } = panel;
    const parsed = parseChatContent(m.content, m.verifiedActions, m.verifiedDecisions);
    const local = feedback[String(m.id)] ?? { vote: null, clicks: 0, saved: false };
    return (
      <div key={m.id} className="max-w-[92%]">
        <p className="rounded-2xl rounded-tl-md border border-line bg-paper px-4 py-3 text-[15px] leading-relaxed break-words whitespace-pre-wrap">
          {parsed.segments.map((segment, index) => {
            if (segment.kind === "action") {
              return (
                <Link
                  key={index}
                  href={segment.href}
                  title={segment.hint}
                  onClick={() => noteInteraction(m.id, segment)}
                  className="mx-0.5 inline-flex items-center gap-1 rounded-full border border-mint-300 bg-mint-50 px-2 py-0.5 align-baseline text-[12px] font-semibold text-mint-800 hover:bg-mint-100"
                >
                  {segment.label}
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              );
            }
            if (segment.kind === "decision") {
              const approve = segment.decision === "approved";
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    setPendingDecision({ messageId: m.id, decision: segment });
                    setDecisionNote(null);
                  }}
                  aria-label={approve ? "Review approval for this tool request" : "Review rejection for this tool request"}
                  className={`mx-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 align-baseline text-[12px] font-semibold ${
                    approve
                      ? "border-mint-300 bg-mint-50 text-mint-800 hover:bg-mint-100"
                      : "border-clay-300 bg-clay-50 text-clay-800 hover:bg-clay-100"
                  }`}
                >
                  {approve ? <Check size={12} aria-hidden="true" /> : <X size={12} aria-hidden="true" />}
                  {approve ? "Approve request" : "Reject request"}
                </button>
              );
            }
            if (segment.kind === "link") {
              const className = "font-medium text-accent underline decoration-accent/50 underline-offset-2 hover:decoration-accent";
              const onClick = () => noteInteraction(m.id, segment);
              return segment.href.startsWith("/") ? (
                <Link key={index} href={segment.href} onClick={onClick} className={className}>{segment.label}</Link>
              ) : (
                <a key={index} href={segment.href} target="_blank" rel="noopener noreferrer nofollow" onClick={onClick} className={className}>
                  {segment.label}<ArrowUpRight size={11} className="ml-0.5 inline" aria-hidden="true" />
                </a>
              );
            }
            return <span key={index}>{segment.text}</span>;
          })}
        </p>
        {Array.from(new Set(m.content.match(/\/api\/tools\/artifacts\/[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp|svg|mp4)/g) ?? [])).map((artifactUrl) => (
          <div key={artifactUrl} className="mt-2 overflow-hidden rounded-xl border border-line bg-paper p-2">
            {artifactUrl.endsWith(".mp4") ? (
              <video src={artifactUrl} controls className="max-h-80 w-full rounded-lg" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={artifactUrl} alt="Generated artifact" className="max-h-80 w-auto rounded-lg object-contain" />
            )}
            <div className="mt-1.5 flex justify-end">
              <a href={`${artifactUrl}?download=1`} download className="text-xs font-medium text-accent hover:underline">
                Download
              </a>
            </div>
          </div>
        ))}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-1 text-[11px] text-ink-3">
          <ListenButton reply={m} voice={voice} />
          <span>Helpful?</span>
          <button
            type="button"
            onClick={() => voteOn(m.id, "up")}
            aria-pressed={local.vote === "up"}
            aria-label="Mark this reply helpful"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${local.vote === "up" ? "bg-mint-100 text-mint-800" : "hover:bg-paper hover:text-ink"}`}
          >
            <ThumbsUp size={12} aria-hidden="true" /> Yes
          </button>
          <button
            type="button"
            onClick={() => voteOn(m.id, "down")}
            aria-pressed={local.vote === "down"}
            aria-label="Mark this reply not helpful"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${local.vote === "down" ? "bg-clay-100 text-clay-800" : "hover:bg-paper hover:text-ink"}`}
          >
            <ThumbsDown size={12} aria-hidden="true" /> No
          </button>
          {local.clicks > 0 && (
            <span>
              {local.clicks} button or link click{local.clicks === 1 ? "" : "s"}
            </span>
          )}
          <span className="ml-auto">{local.saved ? "Saved in this workspace" : "This browser only"}</span>
        </div>
        {pendingDecision?.messageId === m.id && (
          <HitlDialog
            open
            onClose={() => setPendingDecision(null)}
            title="Confirm harness decision"
            description="One harness decision, runs at most once. Closing this dialog decides nothing."
            size="md"
            footer={
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setPendingDecision(null)} className="btn btn-sm btn-outline" disabled={decisionBusy}>
                  Cancel
                </button>
                <button type="button" onClick={() => void confirmDecision()} className="btn btn-sm btn-primary" disabled={decisionBusy}>
                  {decisionBusy
                    ? "Sending…"
                    : pendingDecision.decision.decision === "approved"
                      ? "Confirm approve"
                      : "Confirm reject"}
                </button>
              </div>
            }
          >
            <p className="text-[13px] leading-relaxed text-ink-2">
              {pendingDecision.decision.decision === "approved" ? "Approve" : "Reject"}{" "}
              <span className="font-semibold text-ink">{pendingDecision.decision.toolName}</span> requested by{" "}
              {pendingDecision.decision.principalName || "a bot"}. No argument or result is shown here.
            </p>
          </HitlDialog>
        )}
        <p className="mt-1 pl-1 text-[11px] font-medium text-ink-3">
          {m.source === "model" ? `Answered by ${m.sourceLabel}` : "Answered by the local assistant"}
        </p>
      </div>
    );
}
