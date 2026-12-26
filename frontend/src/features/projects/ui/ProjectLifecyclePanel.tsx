"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { pullVerificationEvidence } from "@/features/projects/server/actions";
import { LocalTime, Progress } from "@/components/ui";
import { type ActionResult } from "@/shared/result";
import { PHASE_STATUS_LABEL } from "@/shared/sdlc";
import { priorityLevelLabel, PROJECT_KIND_LABEL, type ActingRole } from "@/features/projects";
import { type VerificationLinkDTO, type VerificationSnapshotDTO } from "@/features/delivery";
import { type AgentRosterDTO } from "@/features/agents";
import { type ProjectDTO } from "../domain/project-dto";
import { PhaseRow } from "./LifecyclePhaseRow";
import { StaffSection } from "./LifecycleStaffSection";
import { RequestsSection } from "./LifecycleRequestsSection";
import ProjectionPanel from "@/features/delivery/ui/ProjectionPanel";
import VerificationPanel from "@/features/projects/ui/VerificationPanel";
export { LifecycleStrip } from "./LifecycleStrip";

export default function ProjectLifecyclePanel({
  project,
  projects,
  agents,
  role,
  maxProjectsPerStaff,
  actor,
  today,
  verificationLink,
  verificationSnapshot,
  verificationConfigured,
  verificationRasqHref,
  phaseGatesEnabled = false,
  gateAuthenticated = false,
  gateCanDecide = false,
  gateRiskAcceptanceEnabled = false,
}: {
  project: ProjectDTO;
  projects: ProjectDTO[];
  agents: AgentRosterDTO[];
  role: ActingRole;
  maxProjectsPerStaff: number;
  actor: AgentRosterDTO | null;
  /** Today as an ISO day, so the delivery projection is reproducible. */
  today: string;
  verificationLink: VerificationLinkDTO | null;
  verificationSnapshot: VerificationSnapshotDTO | null;
  verificationConfigured: boolean;
  verificationRasqHref: string | null;
  /** Server-read gate flag; false preserves the legacy panel exactly. */
  phaseGatesEnabled?: boolean;
  /** Authenticated staff may read a dossier; only IT Management may decide. */
  gateAuthenticated?: boolean;
  gateCanDecide?: boolean;
  gateRiskAcceptanceEnabled?: boolean;
}) {
  const router = useRouter();
  const completed = project.phases.filter((phase) => phase.status === "completed").length;
  const current = project.phases.find((phase) => phase.phase === project.currentPhase);
  const [pullMessage, setPullMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function handlePullVerification(linkId: number): Promise<ActionResult<{ verdict: string; snapshotId: number; truncated: boolean; digest: string }>> {
    setPullMessage(null);
    try {
      const res = await pullVerificationEvidence({ projectId: project.id, linkId });
      if (!res.ok) {
        setPullMessage({ tone: "error", text: res.error });
        return res;
      }
      setPullMessage({
        tone: "ok",
        text: `Evidence pulled: ${res.data.verdict} (${res.data.truncated ? "partial view" : res.data.digest.slice(0, 8)})`,
      });
      router.refresh();
      return res;
    } catch {
      setPullMessage({ tone: "error", text: "The evidence could not be pulled. Check your connection and try again." });
      return { ok: false, error: "The evidence could not be pulled. Check your connection and try again." };
    }
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby={`projection-${project.id}`}>
        <h3 id={`projection-${project.id}`} className="eyebrow mb-2">
          Delivery risk projection
        </h3>
        <ProjectionPanel project={project} today={today} variant="full" />
      </section>

      <section aria-labelledby={`lifecycle-${project.id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={`lifecycle-${project.id}`} className="eyebrow">
            SDLC lifecycle
          </h3>
          <p className="text-[12px] text-ink-2">
            {completed} of 7 phases complete
            {current ? ` · ${current.name} is ${PHASE_STATUS_LABEL[current.status].toLowerCase()}` : " · every phase is complete"}
          </p>
        </div>
        <div className="mt-2">
          <Progress value={project.phaseProgress} label={`${project.name} SDLC progress`} />
        </div>
        <ol className="mt-3 space-y-2">
          {project.phases.map((phase) => (
            <PhaseRow
              key={phase.phase}
              project={project}
              phase={phase}
              role={role}
              actor={actor}
              agents={agents}
              phaseGatesEnabled={phaseGatesEnabled}
              gateAuthenticated={gateAuthenticated}
              gateCanDecide={gateCanDecide}
              gateRiskAcceptanceEnabled={gateRiskAcceptanceEnabled}
            />
          ))}
        </ol>
      </section>

      <StaffSection project={project} projects={projects} agents={agents} role={role} maxProjectsPerStaff={maxProjectsPerStaff} />

      <RequestsSection project={project} agents={agents} role={role} actor={actor} />

      <section>
        <h3 className="eyebrow mb-2">Activity</h3>
        {project.activity.length === 0 ? (
          <p className="text-[13px] text-ink-2">Nothing logged for this project yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {project.activity.slice(0, 8).map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-baseline gap-x-2 text-[12px] leading-relaxed">
                <span className="font-semibold">{entry.actorName}</span>
                <span className="min-w-0 flex-1 text-ink-2">{entry.detail}</span>
                <span className="text-[11px] text-ink-3">
                  <LocalTime iso={entry.createdAt} mode="datetime" />
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-ink-3">
          {PROJECT_KIND_LABEL[project.kind]} · {priorityLevelLabel(project.priorityLevel)} · every discussion, review and status change is stored with the project.
        </p>
      </section>

      <section aria-labelledby={`verification-${project.id}`}>
        <h3 id={`verification-${project.id}`} className="eyebrow mb-2">
          Verification evidence
        </h3>
        <VerificationPanel
          link={verificationLink}
          snapshot={verificationSnapshot}
          configured={verificationConfigured}
          rasqHref={verificationRasqHref}
          onPull={handlePullVerification}
        />
        {pullMessage && (
          <p role={pullMessage.tone === "error" ? "alert" : "status"} className={`mt-2 text-[12px] font-medium ${pullMessage.tone === "error" ? "text-clay-800" : "text-mint-800"}`}>
            {pullMessage.text}
          </p>
        )}
      </section>
    </div>
  );
}
