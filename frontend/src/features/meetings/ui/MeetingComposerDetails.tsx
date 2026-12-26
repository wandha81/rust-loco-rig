"use client";

import { Users } from "lucide-react";
import { Chip } from "@/components/ui";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import { rankLabel } from "@/shared/rank";;
import { MeetingPendingCard } from "./MeetingPendingCard";
import type { MeetingComposerModel } from "./use-meeting-composer";

/**
 The composer details: room/agenda fields, submit button, and submission status.
 */
export function MeetingComposerDetails({ panel }: { panel: MeetingComposerModel }) {
  const { kind, place, setPlace, agenda, setAgenda, status, setStatus, message, setMessage, result, pendingRunId, byId, placeChoices, kindIcon, submitLabel, submit, caller, variant } = panel;
  return (
    <>
  <div>
    <label htmlFor={`meeting-place-${caller.id}`} className="label">
      Meeting place
    </label>
    <select
      id={`meeting-place-${caller.id}`}
      className="field"
      value={place}
      onChange={(event) => {
        setPlace(event.target.value);
        setStatus("idle");
        setMessage("");
      }}
    >
      {placeChoices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
    <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
      Everyone walks to this room in the 3D office. Rooms added on the floor plan appear in this list.
    </p>
  </div>

  <div>
    <label htmlFor={`meeting-agenda-${caller.id}`} className="label">
      {kind === "smallTalk" ? "What do you want to chat about?" : "Agenda"}
    </label>
    <textarea
      id={`meeting-agenda-${caller.id}`}
      className={`field resize-y ${variant === "panel" ? "min-h-[80px]" : "min-h-[86px]"}`}
      maxLength={600}
      value={agenda}
      onChange={(event) => {
        setAgenda(event.target.value);
        setStatus("idle");
        setMessage("");
      }}
      placeholder={
        kind === "smallTalk"
          ? "For example: a quick check on how the invoice download flow is going before the launch."
          : "For example: unblock the Nimbus streaming ingestion before Friday and agree who owns the cut-over runbook."
      }
    />
    <p className="mt-1 text-right font-mono text-[11px] text-ink-3">{agenda.length}/600</p>
  </div>

  <button type="submit" disabled={status === "sending"} className="btn btn-primary w-full">
    {kindIcon}
    {status === "sending" ? "Holding the meeting…" : submitLabel}
  </button>

  {message && (
    <p role="status" className={`text-[13px] leading-relaxed ${status === "error" ? "text-clay-800" : "text-ink-2"}`}>
      {message}
    </p>
  )}

  {result && (
    <div className="rounded-2xl border border-line bg-paper p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Transcript · {result.placeLabel}</p>
        <Chip tone={result.source === "model" ? "mint" : "sun"} dot>
          {result.source === "model" ? result.sourceLabel : "Local assistant"}
        </Chip>
      </div>
      <ul className="mt-2 space-y-2.5">
        {result.transcript.map((line, i) => {
          const speaker = byId.get(line.agentId);
          return (
            <li key={`${line.agentId}-${i}`} className="flex gap-2">
              {speaker ? <BotAvatar agent={speaker} size={variant === "panel" ? 24 : 26} /> : null}
              <div className="min-w-0">
                <p className="text-[12px] font-semibold">
                  {line.name} <span className="font-medium text-ink-3">· {rankLabel(line.rank)}</span>
                </p>
                <p className="text-[13px] leading-relaxed text-ink-2">{line.text}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  )}
  {variant === "card" && result && (
    <p className="flex items-center gap-1.5 text-[11px] text-ink-3">
      <Users size={12} aria-hidden="true" />
      Stored in the workspace · replay it from the office
    </p>
  )}

  {pendingRunId && <MeetingPendingCard runId={pendingRunId} />}
    </>
  );
}
