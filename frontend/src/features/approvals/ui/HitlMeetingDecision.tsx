"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { type HitlMeetingItem } from "@/features/approvals";
import { shortStamp } from "./hitl-center-helpers";

/**
 The meeting-decision form inside the HITL dialog (approve / stop / deep-dive).
 */
export function MeetingDecision({
  item,
  busy,
  onDecide,
}: {
  item: HitlMeetingItem;
  busy: boolean;
  onDecide: (action: "approve" | "stop" | "deep_dive", extra?: Record<string, unknown>) => void;
}) {
  const [deepOpen, setDeepOpen] = useState(false);
  const [subjectKey, setSubjectKey] = useState(item.subjects[0]?.key ?? "");
  const [question, setQuestion] = useState("");

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Meeting confirmation</p>
        <h3 className="mt-1 font-display text-lg font-bold tracking-tight">{item.title}</h3>
        <p className="mt-1 text-[12px] text-ink-2">{item.subtitle}</p>
        <p className="mt-1 text-[11px] text-ink-3">
          Room “{item.place}” · {item.participantCount} participant{item.participantCount === 1 ? "" : "s"} · expires{" "}
          {shortStamp(item.expiresAt)}
        </p>
      </div>

      <div className="rounded-lg bg-surface p-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Agenda</p>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.detail}</p>
      </div>

      {item.subjects.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Raised subjects</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {item.subjects.map((subject) => (
              <li key={subject.key} className="rounded-full bg-lake-100 px-2 py-0.5 text-[11px] font-medium text-lake-800">
                {subject.label}
              </li>
            ))}
          </ul>
        </div>
      )}

      {deepOpen && (
        <div className="space-y-2 rounded-xl border border-line bg-surface p-2.5">
          <label className="label" htmlFor={`hitl-subject-${item.id}`}>
            Deep dive into a subject
          </label>
          <select
            id={`hitl-subject-${item.id}`}
            className="field"
            value={subjectKey}
            onChange={(event) => setSubjectKey(event.target.value)}
          >
            {item.subjects.map((subject) => (
              <option key={subject.key} value={subject.key}>
                {subject.label}
              </option>
            ))}
          </select>
          <textarea
            className="field min-h-[60px]"
            maxLength={600}
            placeholder="What should the group dig into?"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-sm btn-outline w-full"
            disabled={busy || !question.trim()}
            onClick={() => onDecide("deep_dive", { subjectKey, question: question.trim() })}
          >
            {busy ? "Queuing…" : "Ask for a deeper dive"}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => onDecide("approve")}>
          <Check size={14} aria-hidden="true" /> {busy ? "Queuing…" : "Approve meeting"}
        </button>
        {item.subjects.length > 0 && (
          <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => setDeepOpen((value) => !value)}>
            {deepOpen ? "Hide deep dive" : "Deep dive"}
          </button>
        )}
        <button type="button" className="btn btn-sm btn-outline" disabled={busy} onClick={() => onDecide("stop")}>
          <X size={14} aria-hidden="true" /> Reject
        </button>
        <Link href={`/meetings/pending/${item.id}`} className="btn btn-sm btn-ghost ml-auto">
          Full review
        </Link>
      </div>
    </div>
  );
}
