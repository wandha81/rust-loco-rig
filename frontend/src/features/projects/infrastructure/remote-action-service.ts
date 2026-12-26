/**
 * Domain execution for the legacy remote-job compatibility path.
 *
 * This module never imports `src/app`, Next request state, cookies, or server actions. It receives
 * an explicit server-created service principal and re-reads the actor, workspace, project and
 * current policy before performing one allowlisted action.
 */

import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import * as s from "@/platform/db/schema/index";
import { toPhaseReport } from "./phase-reports";;
import { agentRosterRepository } from "@/features/agents";
import { scrumReadRepository, type ScrumProjectFacts } from "@/features/projects/infrastructure/scrum-read-model";
import { contextPromptBlock } from "@/features/knowledge";
import type { PhaseArtifactWorkspace } from "@/features/delivery/server/phase-report-actions";
import {
  canPullVerification,
  canRequestStatusUpdate,
  canUpdateProjectStatus,
  statusRequestTargets,
  type ActingRole,
} from "@/features/projects/domain/project-policy";
import { writeProjectPhaseStatus } from "./phase-service";
import { generatePhaseArtifacts } from "@/features/delivery/server/phase-report-actions";
import { isPhaseStatus, isSdlcPhaseKey, nextPhaseKey, phaseMeta } from "@/shared/sdlc";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import { notifyGateClosed, notifyStatusRequest } from "@/features/notifications";
import { incidentRecipients } from "@/features/notifications";
import { ingestVerificationEvidence, PullFailure } from "@/features/retrieval/server/verification-actions";
import { isConfigured, normalizeVerificationPolicy } from "@/features/retrieval";
import { rasqSource } from "@/features/retrieval/server/verification-actions";
import { sumExecutedCounts, verdictRank, VERDICT_METHOD } from "@/features/delivery";
import type { ContextDocumentDTO } from "@/features/knowledge";
import { RemoteActionFailure, type RemoteAction, type RemoteServicePrincipal } from "@/shared/remote-execution";

import { createLogger } from "@/platform/logging/logger";
import { envSnapshot } from "@/platform/config/env";

const log = createLogger("features.projects.infrastructure.remote-action-service");
type Role = ActingRole;
type RemoteActionWorkspace = PhaseArtifactWorkspace & {
  project: ScrumProjectFacts;
  contexts: ContextDocumentDTO[];
  sharedNotes: string;
};

function roleForRank(rank: string): Role | null {
  if (rank === "cto") return "cto";
  if (rank === "manager" || rank === "gm" || rank === "vp") return "manager";
  return null;
}

function requireProject(workspace: RemoteActionWorkspace, projectId: number): ScrumProjectFacts {
  if (!Number.isSafeInteger(projectId) || projectId < 1 || workspace.project.id !== projectId) {
    throw new RemoteActionFailure("That project is no longer on the board.");
  }
  if (workspace.project.archivedAt) throw new RemoteActionFailure("Restore the project before running this action.");
  return workspace.project;
}

function requireRule(rule: { ok: boolean; error?: string }): void {
  if (!rule.ok) throw new RemoteActionFailure(rule.error ?? "The current policy does not allow this action.");
}

async function pullEvidence(input: {
  principal: RemoteServicePrincipal;
  workspace: RemoteActionWorkspace;
  role: Role;
  projectId: number;
  linkId: number;
}) {
  const { principal, workspace, role, projectId, linkId } = input;
  requireRule(canPullVerification(role));
  const policy = normalizeVerificationPolicy(envSnapshot());
  if (!isConfigured(policy)) {
    throw new RemoteActionFailure("Verification evidence is not configured on this workspace, so nothing was pulled.");
  }
  const project = requireProject(workspace, projectId);
  const [link] = await db
    .select()
    .from(s.verificationLinks)
    .where(and(eq(s.verificationLinks.id, linkId), eq(s.verificationLinks.projectId, projectId)))
    .limit(1);
  if (!link) throw new RemoteActionFailure("That target is no longer linked to this project.");
  if (link.archivedAt) throw new RemoteActionFailure("That target is archived; restore the project before pulling evidence.");

  const [previousSnap] = await db
    .select({ fetchedAt: s.verificationSnapshots.fetchedAt })
    .from(s.verificationSnapshots)
    .where(eq(s.verificationSnapshots.linkId, link.id))
    .orderBy(desc(s.verificationSnapshots.fetchedAt), desc(s.verificationSnapshots.id))
    .limit(1);
  const previousFetchedAt = previousSnap?.fetchedAt ?? null;
  const currentPhase = project.phases.find((phase) => phase.phase === project.currentPhase);

  let result: Awaited<ReturnType<typeof ingestVerificationEvidence>>;
  try {
    result = await ingestVerificationEvidence({
      source: rasqSource(policy.baseUrl ?? "", policy.timeoutMs),
      link: { id: link.id, projectId: link.projectId, targetRef: link.targetRef, targetName: link.targetName, surface: link.lane },
      actor: { actorId: principal.actorId, actorName: principal.actorName },
      phaseUpdatedAt: currentPhase?.updatedAt ?? null,
      staleAfterHours: policy.staleAfterHours,
    });
  } catch (error) {
    if (error instanceof PullFailure) {
      if (error.kind === "unreachable" || error.kind === "timeout") {
        const seconds = Math.round(policy.timeoutMs / 1000);
        const age = previousFetchedAt ? Math.max(0, Math.ceil((Date.now() - previousFetchedAt.getTime()) / 86_400_000)) : null;
        throw new RemoteActionFailure(
          `RASQ-Ai ${error.kind === "timeout" ? "timed out" : "could not be reached"} after ${seconds}s; ` +
          `${age === null ? "no previous snapshot is on record" : `the last snapshot is ${age} day(s) old`}.`,
        );
      }
      throw new RemoteActionFailure("The evidence contract did not match; nothing was pulled.");
    }
    throw error;
  }

  try {
    const shouldNotify = result.previousVerdict === null || verdictRank(result.verdict) > verdictRank(result.previousVerdict);
    if (shouldNotify) {
      const recipients = incidentRecipients(project.leadId, project.memberIds, workspace.agents);
      const totals = sumExecutedCounts(result.snapshot.runs);
      const line = result.truncated
        ? "This pull was capped at 25 workflows and 50 runs, so the counts are partial."
        : `${totals.passed} passed${totals.failed > 0 ? ` · ${totals.failed} failed` : ""}${totals.needsReview > 0 ? ` · ${totals.needsReview} needs review` : ""}`.trim();
      await db.insert(s.notifications).values(recipients.map((agentId) => ({
        agentId,
        category: "verification_result",
        title: `Verification evidence: ${link.targetName} — ${result.verdict}`,
        body: `${project.code}: ${link.targetName} is ${result.verdict} under ${VERDICT_METHOD}. ${line}.`,
        href: `/dashboard?project=${project.id}`,
        projectId: project.id,
        sourceTable: "verification_snapshots",
        sourceId: result.snapshotId,
        dedupeKey: `verification_result:${project.id}:${link.id}:${result.verdict}`,
      }))).onConflictDoNothing();
    }
  } catch (notifyError) {
    log.error("remote_verification_notification_failed", { error: notifyError instanceof Error ? notifyError.name : "Error" });
  }

  return {
    verdict: result.verdict,
    snapshotId: result.snapshotId,
    truncated: result.truncated,
    digest: result.digest,
    ...(result.truncated ? { warning: "This pull was capped at 25 workflows and 50 runs, so the counts are partial." } : {}),
  };
}

async function setPhase(input: {
  principal: RemoteServicePrincipal;
  workspace: RemoteActionWorkspace;
  role: Role;
  projectId: number;
  phase: string;
  status: string;
}) {
  const { principal, workspace, role, projectId, phase, status } = input;
  requireRule(canUpdateProjectStatus(role));
  if (!isSdlcPhaseKey(phase) || !isPhaseStatus(status)) throw new RemoteActionFailure("Unknown project, phase or status.");
  const project = requireProject(workspace, projectId);
  if (status === "completed" && (await import("@/features/delivery/server/gate-actions")).phaseGatesEnabled()) {
    throw new RemoteActionFailure("An authenticated staff session is required to complete a gated phase.");
  }
  const written = await writeProjectPhaseStatus({
    projectId,
    phase,
    status,
    actorId: principal.actorId,
    actorName: principal.actorName,
  });
  if (status === "completed") {
    const nextKey = nextPhaseKey(phase);
    await notifyGateClosed(workspace, {
      project,
      phaseId: written.id,
      phaseName: phaseMeta(phase).name,
      nextPhaseName: nextKey ? phaseMeta(nextKey).name : null,
    }).catch((error) => log.error("remote_gate_closed_notification_failed", { error: error instanceof Error ? error.name : "Error" }));
  }
  return null;
}

async function requestStatusUpdate(input: {
  principal: RemoteServicePrincipal;
  workspace: RemoteActionWorkspace;
  role: Role;
  projectId: number;
  targetId: number;
  note: string;
}) {
  const { principal, workspace, role, projectId, targetId, note } = input;
  requireRule(canRequestStatusUpdate(role));
  const project = requireProject(workspace, projectId);
  const target = statusRequestTargets(workspace.agents, principal.actorId).find((agent) => agent.id === targetId);
  if (!target) throw new RemoteActionFailure("Choose a Manager, GM, VP or director to own the update.");
  const [row] = await db.insert(s.projectStatusRequests).values({
    projectId,
    requestedById: principal.actorId,
    requestedByName: principal.actorName,
    targetId: target.id,
    targetName: target.name,
    note: note.slice(0, 500),
    status: "open",
  }).returning();
  await db.insert(s.projectActivity).values({
    projectId,
    actorId: principal.actorId,
    actorName: principal.actorName,
    action: "status_request",
    detail: `Asked ${target.name} to refresh the SDLC status${note ? `: ${note.slice(0, 300)}` : "."}`,
  });
  await notifyStatusRequest(workspace, {
    requestId: row.id,
    targetId: target.id,
    project,
    actorName: principal.actorName,
    note: note.slice(0, 500),
  }).catch((error) => log.error("remote_status_request_notification_failed", { error: error instanceof Error ? error.name : "Error" }));
  return {
    id: row.id,
    projectId: row.projectId,
    note: row.note,
    status: row.status,
    requestedById: row.requestedById,
    requestedByName: principal.actorName,
    targetId: row.targetId,
    targetName: row.targetName,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: null,
    resolvedByName: "",
  };
}

async function generateReports(input: {
  principal: RemoteServicePrincipal;
  workspace: RemoteActionWorkspace;
  projectId: number;
  phase: string;
}) {
  const { principal, workspace, projectId, phase } = input;
  if (!isSdlcPhaseKey(phase)) throw new RemoteActionFailure("Unknown project or phase.");
  const project = requireProject(workspace, projectId);
  const author = workspace.agents.find((agent) => agent.id === principal.actorId);
  const contextBlock = contextPromptBlock({
    shared: workspace.sharedNotes,
    documents: workspace.contexts,
    rank: author?.rank ?? "staff",
  }).slice(0, 3000);
  const artifacts = await generatePhaseArtifacts({
    project,
    workspace,
    phase,
    contextBlock,
    authorId: principal.actorId,
    // A remote service principal is not a browser session and cannot admit session-only runtimes.
    runPrincipal: null,
  });
  const inserted = await db.transaction(async (tx) => {
    const rows = [];
    for (const artifact of [artifacts.review, artifacts.report]) {
      const [row] = await tx.insert(s.projectReports).values({
        projectId,
        phase,
        kind: artifact.kind,
        summary: artifact.summary,
        body: artifact.body,
        source: artifact.source,
        sourceLabel: artifact.sourceLabel,
        authorId: principal.actorId,
      }).returning();
      rows.push(row);
    }
    await tx.insert(s.projectActivity).values({
      projectId,
      actorId: principal.actorId,
      actorName: principal.actorName,
      action: "report",
      detail: `${phaseMeta(phase).name} review and report generated by approved remote job ${principal.jobId}.`,
    });
    return rows;
  });
  return { review: toPhaseReport(inserted[0]), report: toPhaseReport(inserted[1]) };
}

/** Execute one validated allowlisted action through current domain policy. */
export async function executeRemoteAction(input: {
  principal: RemoteServicePrincipal;
  action: RemoteAction;
  payload: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const { principal, action, payload } = input;
  const requestedProjectId = Number(payload.projectId);
  const projectId = Number.isSafeInteger(requestedProjectId) && requestedProjectId > 0 ? requestedProjectId : -1;
  const readModel = await withSqliteBusyRetry(() => scrumReadRepository.load(projectId, {
    includeArchived: true,
    additionalModelAgentIds: [principal.actorId],
  }));
  const agents = readModel?.agents ?? await withSqliteBusyRetry(() => agentRosterRepository.listRoster());
  const actor = agents.find((agent) => agent.id === principal.actorId);
  if (!actor) throw new RemoteActionFailure("The originating actor is no longer active.");
  const role = roleForRank(actor.rank);
  if (!role) throw new RemoteActionFailure("The originating actor no longer has remote-action authority.");
  if (!readModel) throw new RemoteActionFailure("That project is no longer on the board.");
  const workspace: RemoteActionWorkspace = {
    agents: readModel.agents,
    models: readModel.models,
    requestOptions: { defaultUserAgent: readModel.defaultUserAgent },
    contexts: readModel.contexts,
    sharedNotes: readModel.sharedNotes,
    project: readModel.project,
  };

  switch (action) {
    case "pull_verification_evidence":
      return { ok: true, data: await pullEvidence({ principal, workspace, role, projectId: Number(payload.projectId), linkId: Number(payload.linkId) }) };
    case "set_project_phase_status":
      return { ok: true, data: await setPhase({ principal, workspace, role, projectId: Number(payload.projectId), phase: String(payload.phase ?? ""), status: String(payload.status ?? "") }) };
    case "generate_project_phase_reports":
      return { ok: true, data: await generateReports({ principal, workspace, projectId: Number(payload.projectId), phase: String(payload.phase ?? "") }) };
    case "request_project_status_update":
      return { ok: true, data: await requestStatusUpdate({ principal, workspace, role, projectId: Number(payload.projectId), targetId: Number(payload.targetId), note: typeof payload.note === "string" ? payload.note : "" }) };
    default:
      throw new RemoteActionFailure("Action not allowed for remote execution.");
  }
}
