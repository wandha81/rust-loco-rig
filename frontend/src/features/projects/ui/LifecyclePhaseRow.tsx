"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ClipboardList } from "lucide-react";
import { generateProjectPhaseReports, setProjectPhaseStatus } from "@/features/projects/server/actions";
import { reviewPhaseDecision } from "@/features/approvals";
import { phaseHandoff } from "../domain/project-policy";
import { Chip, LocalTime } from "@/components/ui";
import { PHASE_STATUS_LABEL, phaseMeta, type PhaseStatus } from "@/shared/sdlc";
import { canUpdateProjectStatus, type ActingRole } from "@/features/projects";
import { type AgentRosterDTO } from "@/features/agents";
import { type ProjectDTO, type ProjectPhaseDTO } from "../domain/project-dto";
import { PHASE_TONE } from "./project-lifecycle-helpers";
import { ReportCard } from "./LifecycleReportCard";
import PocAdvisoryReviews from "@/features/approvals/ui/PocAdvisoryReviews";
import PhaseGatePanel from "@/features/delivery/ui/PhaseGatePanel";

/**
 One SDLC phase row: status, reports, gate panel, handoff, and evidence.
 */
export function PhaseRow({
  project,
  phase,
  role,
  actor,
  agents,
  phaseGatesEnabled = false,
  gateAuthenticated = false,
  gateCanDecide = false,
  gateRiskAcceptanceEnabled = false,
}: {
  project: ProjectDTO;
  phase: ProjectPhaseDTO;
  role: ActingRole;
  actor: AgentRosterDTO | null;
  agents: AgentRosterDTO[];
  phaseGatesEnabled?: boolean;
  gateAuthenticated?: boolean;
  gateCanDecide?: boolean;
  gateRiskAcceptanceEnabled?: boolean;
}) {
  const router = useRouter();
  const meta = phaseMeta(phase.phase);
  const [busy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<PhaseStatus>("completed");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const canMove = canUpdateProjectStatus(role).ok;
  const handoff = phaseHandoff(role);
  const gateAvailable = phaseGatesEnabled && gateAuthenticated;
  const reviewers = agents
    .filter((agent) => project.memberIds.includes(agent.id) || project.leadId === agent.id)
    .map((agent) => ({ id: agent.id, name: agent.name }));
  const reviewCount = phase.reports.filter((report) => report.kind === "review").length;
  const reportCount = phase.reports.filter((report) => report.kind === "report").length;

  async function writeReports() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await generateProjectPhaseReports(project.id, phase.phase);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: res.data.review.source === "model" ? "Review and report saved." : "Review and report generated from workspace records." });
        setOpen(true);
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "The review and report could not be generated. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function moveStatus(status: PhaseStatus) {
    setStatusBusy(true);
    setMessage(null);
    try {
      const res = await setProjectPhaseStatus(project.id, phase.phase, status);
      if (!res.ok) setMessage({ tone: "error", text: res.error });
      else router.refresh();
    } catch {
      setMessage({ tone: "error", text: "The status could not be updated. Check your connection and try again." });
    } finally {
      setStatusBusy(false);
    }
  }

  return (
    <li className="rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-paper font-mono text-[12px] font-bold text-ink-2 ring-1 ring-line ring-inset">
          {phase.position}
        </span>
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-[15px] font-bold">{phase.name}</p>
            <Chip tone={PHASE_TONE[phase.status]} dot={phase.status !== "completed"}>
              {PHASE_STATUS_LABEL[phase.status]}
            </Chip>
            <span className="text-[12px] text-ink-3">{meta.deliverable}</span>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{meta.goal}</p>
          <p className="mt-1 text-[11px] text-ink-3">
            {phase.completedAt ? (
              <>
                Completed <LocalTime iso={phase.completedAt} mode="datetime" />
              </>
            ) : phase.startedAt ? (
              <>
                Started <LocalTime iso={phase.startedAt} mode="datetime" />
              </>
            ) : (
              "Not started"
            )}
            {reviewCount > 0 || reportCount > 0 ? ` · ${reviewCount} review${reviewCount === 1 ? "" : "s"}, ${reportCount} report${reportCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canMove ? (
            <select
              className="field min-h-9 w-36 py-0 text-[13px]"
              aria-label={`Status of the ${phase.name} phase`}
              value={phase.status}
              disabled={statusBusy}
              onChange={(event) => void moveStatus(event.target.value as PhaseStatus)}
            >
              {(Object.keys(PHASE_STATUS_LABEL) as PhaseStatus[]).map((status) => (
                <option key={status} value={status}>
                  {PHASE_STATUS_LABEL[status]}
                </option>
              ))}
            </select>
          ) : null}
          {gateAvailable && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              aria-expanded={gateOpen}
              onClick={() => setGateOpen((value) => !value)}
            >
              {gateOpen ? "Hide gate" : "Gate"}
            </button>
          )}
          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => void writeReports()}>
            <ClipboardList size={14} aria-hidden="true" />
            {busy ? "Writing…" : "Write review & report"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            {open ? "Hide" : "Open"}
            <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* The CTO reads why the control is absent instead of finding a disabled select. */}
      {!canMove && (
        <p className="mt-2 rounded-lg bg-paper px-2.5 py-2 text-[12px] leading-relaxed text-ink-2">
          {handoff.rule}{" "}
          {handoff.action === "request" && (
            <a href={`#status-requests-${project.id}`} className="font-semibold text-mint-800 underline underline-offset-2">
              {handoff.requestLabel}
            </a>
          )}
        </p>
      )}

      {canMove && (
        <details className="space-y-2 rounded-lg p-3 ring-1 ring-line">
          <summary className="cursor-pointer text-[13px] font-semibold">Review a phase change with CTO and COO (POC)</summary>
          <label className="block text-[13px]">
            Proposed status (preview only)
            <select className="field ml-2" value={reviewStatus} onChange={(event) => setReviewStatus(event.target.value as PhaseStatus)}>
              {(Object.keys(PHASE_STATUS_LABEL) as PhaseStatus[]).map((status) => <option key={status} value={status}>{PHASE_STATUS_LABEL[status]}</option>)}
            </select>
          </label>
          <PocAdvisoryReviews gateLabeled={phaseGatesEnabled} reviews={reviewPhaseDecision(phase.status, reviewStatus, { reviews: reviewCount, reports: reportCount })} />
        </details>
      )}

      {gateAvailable && gateOpen && (
        <PhaseGatePanel
          projectId={project.id}
          phase={phase.phase}
          phaseName={phase.name}
          canDecide={gateCanDecide && canMove}
          riskAcceptanceEnabled={gateRiskAcceptanceEnabled}
          reviewers={reviewers}
        />
      )}

      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={`mt-2 text-[12px] font-medium ${message.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
          {message.text}
        </p>
      )}

      {open && (
        <div className="rise mt-3 space-y-2">
          <ReportCard kind="review" phase={phase} />
          <ReportCard kind="report" phase={phase} />
          <p className="text-[11px] text-ink-3">
            Reviewed by {actor?.name ?? "the project lead"} · every review and report is stored with the project.
          </p>
        </div>
      )}
    </li>
  );
}
