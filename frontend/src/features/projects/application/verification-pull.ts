import type { ActionResult } from "@/shared/result";
import { canPullVerification, type ActingRole } from "../domain/project-policy";

export interface VerificationPullProject {
  id: number;
  code: string;
  leadId: number | null;
  memberIds: number[];
  currentPhase: string | null;
  phases: { phase: string; updatedAt: string | null }[];
}

export interface VerificationPullLink {
  id: number;
  projectId: number;
  targetRef: string;
  targetName: string;
  lane: string;
  archivedAt: Date | null;
}

export interface VerificationPullPolicy {
  baseUrl: string | null;
  timeoutMs: number;
  staleAfterHours: number;
}

export interface VerificationPullResult {
  verdict: string;
  snapshotId: number;
  truncated: boolean;
  digest: string;
  previousVerdict: string | null;
  snapshot: unknown;
}

export interface VerificationPullDeps {
    context(projectId: number): Promise<{
      role: ActingRole;
    bot: { id: number; name: string } | null;
    projects: VerificationPullProject[];
    workspace: unknown;
  }>;
  policy(): VerificationPullPolicy;
  configured(policy: VerificationPullPolicy): boolean;
  findLink(projectId: number, linkId: number): Promise<VerificationPullLink | null>;
  latestFetchedAt(linkId: number): Promise<Date | null>;
  ingest(input: {
    policy: VerificationPullPolicy;
    link: VerificationPullLink;
    actor: { actorId: number | null; actorName: string };
    phaseUpdatedAt: string | null;
    projectId: number;
  }): Promise<VerificationPullResult>;
  notify(input: {
    workspace: unknown;
    project: VerificationPullProject;
    link: VerificationPullLink;
    result: VerificationPullResult;
  }): Promise<void>;
  worsening(previous: string | null, current: string): boolean;
  revalidate(): void;
  failure(error: unknown, policy: VerificationPullPolicy | null, previousFetchedAt: Date | null): ActionResult<never>;
}

const refusal = (error: string): ActionResult<never> => ({ ok: false, error, fields: { code: "unauthorised" } });

/** Preserve verification authorization, configuration, project/link checks, ingestion and notice order. */
export async function pullVerificationEvidence(
  projectId: number,
  linkId: number,
  deps: VerificationPullDeps,
): Promise<ActionResult<{ verdict: string; snapshotId: number; truncated: boolean; digest: string; warning?: string }>> {
  let policy: VerificationPullPolicy | null = null;
  let previousFetchedAt: Date | null = null;
  try {
    const context = await deps.context(projectId);
    const rule = canPullVerification(context.role);
    if (!rule.ok) return refusal(rule.error ?? "Your role cannot pull verification evidence.");
    policy = deps.policy();
    if (!deps.configured(policy)) return refusal("Verification evidence is not configured on this workspace, so nothing was pulled.");

    const link = await deps.findLink(projectId, linkId);
    if (!link) return refusal("That target is no longer linked to this project.");
    if (link.archivedAt) return refusal("That target is archived; restore the project before pulling evidence.");
    const project = context.projects.find((entry) => entry.id === projectId);
    if (!project) return refusal("That project is no longer on the board.");

    previousFetchedAt = await deps.latestFetchedAt(link.id);
    const currentPhase = project.phases.find((phase) => phase.phase === project.currentPhase);
    const result = await deps.ingest({
      policy,
      link,
      actor: { actorId: context.bot?.id ?? null, actorName: context.bot?.name ?? "" },
      phaseUpdatedAt: currentPhase?.updatedAt ?? null,
      projectId,
    });

    if (deps.worsening(result.previousVerdict, result.verdict)) {
      try {
        await deps.notify({ workspace: context.workspace, project, link, result });
      } catch (notifyError) {
        console.error("verification notification failed", notifyError);
      }
    }

    deps.revalidate();
    return {
      ok: true,
      data: {
        verdict: result.verdict,
        snapshotId: result.snapshotId,
        truncated: result.truncated,
        digest: result.digest,
        warning: result.truncated ? "This pull was capped at 25 workflows and 50 runs, so the counts below are a partial view." : undefined,
      },
    };
  } catch (error) {
    return deps.failure(error, policy, previousFetchedAt);
  }
}
