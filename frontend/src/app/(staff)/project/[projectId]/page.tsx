import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ProjectDetailView from "@/features/projects/ui/ProjectDetailView";
import { verificationForProject } from "@/features/delivery/infrastructure/verification-reads";;
import { projectPortfolioReadRepository } from "@/features/projects/infrastructure/portfolio-read-model";
import { getActingRole } from "@/features/identity";
import { todayUtc } from "@/features/projects";
import { normalizeVerificationPolicy, isConfigured } from "@/features/retrieval";
import { phaseGatesEnabled, riskAcceptanceEnabled } from "@/features/delivery/infrastructure/gates/flags";
import { requireStaffAccess } from "@/features/identity";
import { getDelegationCockpit } from "@/features/delegation/infrastructure/delegation-cockpit";
import { actingBotFor } from "@/features/projects";
import type { VerificationLinkDTO, VerificationSnapshotDTO } from "@/features/delivery";
import { envSnapshot } from "@/platform/config/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Project detail" };

/**
 * The detail of one project — the destination of the dashboard's "Lifecycle, team and tasks"
 * button and of every `/dashboard?project=…` cross-link.
 *
 * Serves the seven-phase lifecycle, team, tasks and governance detail, plus the two decisions
 * fixed at project creation: the delivery style and the LangChain/DeepAgents delegation
 * workflow — the latter as the LangGraph execution cockpit (interactive topology, execution
 * stream with the HITL approval drawer, and the state / virtual-filesystem / trace inspector).
 */
export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const gatesOn = phaseGatesEnabled();
  const [route, workspace, role, policy, access] = await Promise.all([
    params,
    projectPortfolioReadRepository.load(),
    getActingRole(),
    normalizeVerificationPolicy(envSnapshot()),
    // The staff layout already establishes access. Avoid an extra auth read on the
    // legacy flag-off path.
    gatesOn ? requireStaffAccess() : Promise.resolve(null),
  ]);
  const projectId = Number(route.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();
  const project = workspace.projects.find((entry) => entry.id === projectId);
  if (!project) notFound();

  // Verification evidence is fetched only for this project, server-side.
  // A page render never calls RASQ-Ai; it reads persisted rows only.
  let verificationLink: VerificationLinkDTO | null = null;
  let verificationSnapshot: VerificationSnapshotDTO | null = null;
  let verificationRasqHref: string | null = null;
  const { links } = await verificationForProject(project.id);
  const link = links[0];
  if (link) {
    verificationLink = link;
    verificationSnapshot = link.snapshot ?? null;
    if (isConfigured(policy) && policy.baseUrl) {
      verificationRasqHref = `${policy.baseUrl}/projects/${encodeURIComponent(link.targetRef)}`;
    }
  }

  const cockpit = await getDelegationCockpit(project.id);

  return (
    <ProjectDetailView
      project={project}
      projects={workspace.projects}
      agents={workspace.agents}
      role={role}
      actor={actingBotFor(role, workspace.agents)}
      today={new Date(todayUtc()).toISOString().slice(0, 10)}
      maxProjectsPerStaff={workspace.projectPolicy.maxProjectsPerStaff}
      verificationLink={verificationLink}
      verificationSnapshot={verificationSnapshot}
      verificationConfigured={isConfigured(policy)}
      verificationRasqHref={verificationRasqHref}
      phaseGatesEnabled={gatesOn}
      gateAuthenticated={access?.mode === "session"}
      gateCanDecide={access?.mode === "session" && role === "manager"}
      gateRiskAcceptanceEnabled={gatesOn && riskAcceptanceEnabled()}
      cockpit={cockpit}
    />
  );
}
