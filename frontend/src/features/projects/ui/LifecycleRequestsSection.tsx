"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { requestProjectStatusUpdate, resolveProjectStatusRequest } from "@/features/projects/server/actions";
import { phaseHandoff } from "../domain/project-policy";
import { Chip, LocalTime } from "@/components/ui";
import { canRequestStatusUpdate, canUpdateProjectStatus, statusRequestTargets, type ActingRole } from "@/features/projects";
import { type AgentRosterDTO } from "@/features/agents";
import { type ProjectDTO } from "../domain/project-dto";
import { REQUEST_TONE } from "./project-lifecycle-helpers";

/**
 The status-update requests section: open requests and targets.
 */
export function RequestsSection({
  project,
  agents,
  role,
  actor,
}: {
  project: ProjectDTO;
  agents: AgentRosterDTO[];
  role: ActingRole;
  actor: AgentRosterDTO | null;
}) {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const canRequest = canRequestStatusUpdate(role).ok;
  const canResolve = canUpdateProjectStatus(role).ok;
  const targets = useMemo(() => statusRequestTargets(agents, actor?.id ?? null), [agents, actor?.id]);
  const open = project.statusRequests.filter((request) => request.status === "open");

  async function send() {
    if (!target) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await requestProjectStatusUpdate({ projectId: project.id, targetId: Number(target), note });
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: `Asked ${res.data.targetName} for a status update.` });
        setNote("");
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "The request could not be sent. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function close(id: number, outcome: "done" | "cancelled") {
    setBusy(true);
    setMessage(null);
    try {
      const res = await resolveProjectStatusRequest(id, outcome);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else router.refresh();
    } catch {
      setMessage({ tone: "error", text: "The request could not be closed. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  const handoff = phaseHandoff(role);

  return (
    <div id={`status-requests-${project.id}`} className="scroll-mt-24">
      <h3 className="eyebrow mb-2">Status update requests</h3>
      <p className="mb-3 text-[13px] leading-relaxed text-ink-2">
        {canRequest
          ? "Ask IT Management (Manager and above) to refresh the SDLC status. The request is stored until a manager answers it, and closes automatically when they move the phase."
          : "IT Management answers the CTO's status requests by moving the phase status above; open requests close automatically."}
      </p>
      {handoff.action === "move" && open.length > 0 && (
        <p className="mb-3 rounded-lg bg-sun-100 px-2.5 py-2 text-[12px] font-medium text-sun-800">
          {open.length === 1 ? "1 request is" : `${open.length} requests are`} waiting on you. Moving the phase status closes {open.length === 1 ? "it" : "them"}.
        </p>
      )}

      {project.statusRequests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-2 p-3 text-[13px] text-ink-2">No status requests on this project.</p>
      ) : (
        <ul className="space-y-2">
          {project.statusRequests.slice(0, 5).map((request) => (
            <li key={request.id} className="rounded-xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={REQUEST_TONE[request.status] ?? "neutral"} dot={request.status === "open"}>
                  {request.status === "open" ? "Open" : request.status === "done" ? "Answered" : "Cancelled"}
                </Chip>
                <p className="min-w-0 flex-1 text-[13px] font-medium">
                  {request.requestedByName} → {request.targetName}
                </p>
                <span className="text-[11px] text-ink-3">
                  <LocalTime iso={request.createdAt} mode="datetime" />
                </span>
              </div>
              {request.note && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{request.note}</p>}
              <p className="mt-1 text-[11px] text-ink-3">
                {request.status === "open" ? (
                  "Waiting on IT Management."
                ) : request.resolvedAt ? (
                  <>
                    {request.status === "done" ? "Closed" : "Cancelled"} by {request.resolvedByName || "IT Management"} ·{" "}
                    <LocalTime iso={request.resolvedAt} mode="datetime" />
                  </>
                ) : (
                  "Closed"
                )}
              </p>
              {canResolve && request.status === "open" && (
                <div className="mt-2 flex gap-2">
                  <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => void close(request.id, "done")}>
                    <Check size={14} aria-hidden="true" /> Mark answered
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void close(request.id, "cancelled")}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canRequest && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <label>
            <span className="mb-1 block text-[12px] font-medium text-ink-2">Who should update it?</span>
            <select className="field" value={target} disabled={busy} onChange={(event) => setTarget(event.target.value)}>
              <option value="">Choose a manager…</option>
              {targets.map((agent) => (
                <option key={agent.id} value={String(agent.id)}>
                  {agent.name} · {agent.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-[12px] font-medium text-ink-2">What needs refreshing? (optional)</span>
            <div className="flex gap-2">
              <input
                className="field min-w-0 flex-1"
                maxLength={200}
                value={note}
                disabled={busy}
                placeholder="e.g. Testing slipped after the regression run"
                onChange={(event) => setNote(event.target.value)}
              />
              <button type="button" className="btn btn-dark shrink-0" disabled={busy || !target} onClick={() => void send()}>
                Ask
              </button>
            </div>
          </label>
        </div>
      )}
      {open.length > 0 && (
        <p className="mt-2 text-[12px] font-medium text-sun-800">{open.length} open request{open.length === 1 ? "" : "s"} on this project.</p>
      )}
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-[12px] font-medium ${message.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

/** Everything the dashboard needs to run a project's lifecycle, staffing and governance. */
