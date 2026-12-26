import "server-only";
import { revalidatePath } from "next/cache";
import { requireStaffAccess } from "@/features/identity";
import { actingContext } from "./acting-context";
import { scrumReadRepository } from "../infrastructure/scrum-read-model";
import { normalizeVerificationPolicy, isConfigured } from "@/features/retrieval";
import { PullFailure } from "@/features/retrieval/server/verification-actions";
import type { ActionResult } from "@/shared/result";
import type { VerificationVerdict } from "@/features/delivery";
import { pullVerificationEvidence, type VerificationPullDeps, type VerificationPullPolicy } from "../application/verification-pull";
import { verificationPullRepository } from "../infrastructure/verification-pull";

import { createLogger } from "@/platform/logging/logger";
import { envSnapshot } from "@/platform/config/env";

const log = createLogger("features.projects.server.verification-pull");
const deps: VerificationPullDeps = {
  async context(projectId) {
    const [{ role, bot, workspace }, readModel] = await Promise.all([
      actingContext(),
      scrumReadRepository.load(projectId, { includeArchived: true }),
    ]);
    const project = readModel?.project;
    return {
      role,
      bot,
      projects: project ? [{
        id: project.id,
        code: project.code,
        leadId: project.leadId,
        memberIds: project.memberIds,
        currentPhase: project.currentPhase,
        phases: project.phases.map(({ phase, updatedAt }) => ({ phase, updatedAt })),
      }] : [],
      workspace: { agents: readModel?.agents ?? workspace.agents },
    };
  },

  policy: () => normalizeVerificationPolicy(envSnapshot()),
  configured: isConfigured,
  ...verificationPullRepository,
  revalidate() {
    revalidatePath("/dashboard");
    revalidatePath("/management");
    revalidatePath("/audit");
    revalidatePath("/notifications");
  },
  failure: verificationPullFailure,
};

function daysAgo(when: Date): string {
  const days = Math.ceil((Date.now() - when.getTime()) / 86400000);
  return days <= 0 ? "today" : `${days} days ago`;
}

function verificationPullFailure(
  error: unknown,
  policy: VerificationPullPolicy | null,
  previousFetchedAt: Date | null,
): ActionResult<never> {
  if (error instanceof PullFailure) {
    const seconds = Math.round((policy?.timeoutMs ?? 8000) / 1000);
    const ageText = previousFetchedAt ? daysAgo(previousFetchedAt) : "no previous snapshot on record";
    let text: string;
    if (error.kind === "unreachable") {
      text = `RASQ-Ai did not answer within ${seconds} seconds. The last snapshot from ${ageText} is unchanged.`;
    } else if (error.kind === "timeout") {
      text = `RASQ-Ai did not answer within ${seconds} seconds. The pull timed out; the last snapshot from ${ageText} is unchanged.`;
    } else {
      text = error.message;
    }
    return { ok: false, error: text, fields: { code: error.kind } };
  }
  log.error("pullverificationevidence_failed", { error: error });
  return { ok: false, error: "The evidence could not be pulled. Please try again." };
}

/** Staff-only pull boundary; authorization remains before Number coercion. */
export async function pullVerificationEvidenceForStaff(input: { projectId: number; linkId: number }): Promise<ActionResult<{ verdict: string; snapshotId: number; truncated: boolean; digest: string; warning?: string }>> {
  await requireStaffAccess();
  const projectId = Number(input?.projectId);
  const linkId = Number(input?.linkId);
  if (!Number.isInteger(projectId) || !Number.isInteger(linkId)) {
    return { ok: false as const, error: "Choose a project and a target to pull evidence for.", fields: { code: "unauthorised" } };
  }
  return pullVerificationEvidence(projectId, linkId, deps);
}
