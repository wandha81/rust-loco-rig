"use client";

import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Decision = "approve" | "stop";

/**
 * Quick approve/reject controls for one meeting run on the `/meetings` queue.
 *
 * The decision still goes through the same CSRF-guarded HITL endpoint as the review card:
 * a GET mints the token for this run, then the POST queues the decision for the durable
 * worker. Nothing is held or stopped inside the request.
 */
export function MeetingRunActions({ runId, status }: { runId: string; status: string }) {
  const router = useRouter();
  const [localStatus, setLocalStatus] = useState(status);
  const [busy, setBusy] = useState<Decision | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  if (localStatus !== "awaiting_human") {
    if (!notice) return null;
    return <p className="text-[12px] font-medium text-mint-800">{notice}</p>;
  }

  async function decide(action: Decision) {
    if (busy) return;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      const read = await fetch(`/api/meetings/${encodeURIComponent(runId)}/resume`, { cache: "no-store" });
      const readData = (await read.json().catch(() => ({}))) as {
        ok?: boolean;
        csrfToken?: string;
        run?: { status?: string };
        error?: string;
      };
      if (!read.ok || !readData.ok || typeof readData.csrfToken !== "string") {
        throw new Error(typeof readData.error === "string" ? readData.error : "The meeting could not be read.");
      }
      if (readData.run?.status && readData.run.status !== "awaiting_human") {
        setLocalStatus(readData.run.status);
        throw new Error("This meeting is no longer waiting for a decision.");
      }

      const res = await fetch(`/api/meetings/${encodeURIComponent(runId)}/resume`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": readData.csrfToken },
        body: JSON.stringify({ action, csrf_token: readData.csrfToken }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "The decision could not be recorded.");
      }

      setLocalStatus("queued");
      setNotice(
        action === "approve"
          ? "Approved. The worker will hold the meeting shortly."
          : "Rejected. The worker will close the run shortly.",
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The decision could not be sent.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="btn btn-sm btn-primary"
        disabled={busy !== null}
        onClick={() => void decide("approve")}
      >
        <Check size={14} aria-hidden="true" />
        {busy === "approve" ? "Approving…" : "Approve"}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline"
        disabled={busy !== null}
        onClick={() => void decide("stop")}
        title="Stop this run without holding the meeting"
      >
        <X size={14} aria-hidden="true" />
        {busy === "stop" ? "Rejecting…" : "Reject"}
      </button>
      {notice && <span className="text-[12px] font-medium text-mint-800">{notice}</span>}
      {error && <span className="text-[12px] font-medium text-clay-800">{error}</span>}
    </div>
  );
}
