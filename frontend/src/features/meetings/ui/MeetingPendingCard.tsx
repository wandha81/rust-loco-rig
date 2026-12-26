"use client";

import { useState, useEffect } from "react";
import { Check } from "lucide-react";
import { Chip } from "@/components/ui";
import { type MeetingDTO } from "../domain/meeting-dto";

/**
 * The pending-meeting status card: polls one run until it settles.
 * Extracted verbatim (slice 4an).
 */
interface PendingMeetingRun {
  runId: string;
  status: string;
  callerName: string;
  kind: string;
  place: string;
  agenda: string;
  participantIds: number[];
  draftTranscript: MeetingDTO["transcript"];
  subjects: { key: string; label: string; raisedByAgentId: number }[];
  expiresAt: string;
  stopReason: string | null;
}

/**
 * The HITL card for a queued supervisor meeting. It reads the pending draft, lets the operator
 * approve, ask for a deeper dive on a raised subject or stop, and queues the decision for the
 * durable worker. It never runs the meeting itself.
 */
export function MeetingPendingCard({ runId }: { runId: string }) {
  const [run, setRun] = useState<PendingMeetingRun | null>(null);
  const [csrf, setCsrf] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [subjectKey, setSubjectKey] = useState("");
  const [question, setQuestion] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(runId)}/resume`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok || !data.ok) {
          setError(typeof data.error === "string" ? data.error : "The pending meeting could not be read.");
          return;
        }
        const next = data.run as PendingMeetingRun;
        setRun(next);
        setCsrf(typeof data.csrfToken === "string" ? data.csrfToken : "");
        setSubjectKey(next.subjects?.[0]?.key ?? "");
      } catch {
        if (alive) setError("The pending meeting could not be read.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [runId]);

  async function decide(action: "approve" | "stop" | "deep_dive") {
    if (busy) return;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      const payload: Record<string, unknown> = { action, csrf_token: csrf };
      if (action === "deep_dive") {
        payload.subjectKey = subjectKey;
        payload.question = question.trim();
      }
      const res = await fetch(`/api/meetings/${encodeURIComponent(runId)}/resume`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(csrf ? { "x-csrf-token": csrf } : {}) },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(typeof data.error === "string" ? data.error : "The decision could not be recorded.");
        return;
      }
      setNotice("Decision queued. The worker will apply it shortly.");
      setRun((current) => (current ? { ...current, status: "queued" } : current));
    } catch {
      setError("The decision could not be sent. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const awaiting = run?.status === "awaiting_human";
  const canDeepDive = awaiting && (run?.subjects.length ?? 0) > 0;

  return (
    <section className="space-y-3 rounded-2xl border border-lake-500 bg-lake-100/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold">Confirmation needed</p>
        <Chip tone={awaiting ? "lake" : "neutral"} dot>
          {run ? run.status.replace(/_/g, " ") : "loading"}
        </Chip>
      </div>
      {run && (
        <>
          <p className="text-[11px] leading-relaxed text-ink-3">
            {run.callerName} · {run.place} · expires {run.expiresAt.slice(0, 16).replace("T", " ")} UTC
          </p>
          {run.draftTranscript.length > 0 && (
            <ul className="thin-scroll max-h-56 space-y-2 overflow-y-auto pr-1">
              {run.draftTranscript.map((line, index) => (
                <li key={`${line.agentId}-${index}`} className="text-[12px] leading-relaxed">
                  <span className="font-semibold">{line.name}</span>{" "}
                  <span className="text-ink-3">· {line.rank}</span>
                  <span className="block text-ink-2">{line.text}</span>
                </li>
              ))}
            </ul>
          )}
          {run.stopReason && <p className="text-[12px] text-clay-800">{run.stopReason}</p>}
          {awaiting && canDeepDive && (
            <div className="space-y-2 rounded-xl border border-line bg-paper p-2.5">
              <label className="label" htmlFor={`deep-subject-${runId}`}>Deep dive into a subject</label>
              <select
                id={`deep-subject-${runId}`}
                className="field"
                value={subjectKey}
                onChange={(event) => setSubjectKey(event.target.value)}
              >
                {run.subjects.map((subject) => (
                  <option key={subject.key} value={subject.key}>{subject.label}</option>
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
                disabled={!question.trim() || busy !== null}
                onClick={() => decide("deep_dive")}
              >
                {busy === "deep_dive" ? "Queuing…" : "Ask for a deeper dive"}
              </button>
            </div>
          )}
          {awaiting && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-sm btn-primary" disabled={busy !== null} onClick={() => decide("approve")}>
                {busy === "approve" ? "Queuing…" : "Approve meeting"}
              </button>
              <button type="button" className="btn btn-sm btn-outline" disabled={busy !== null} onClick={() => decide("stop")}>
                {busy === "stop" ? "Queuing…" : "Stop"}
              </button>
            </div>
          )}
        </>
      )}
      {notice && <p className="text-[12px] text-mint-800">{notice}</p>}
      {error && <p className="text-[12px] text-clay-800">{error}</p>}
    </section>
  );
}
