import "server-only";
import { and, desc, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import { notifications, verificationLinks, verificationSnapshots } from "@/platform/db/schema/index";
import { incidentRecipients } from "@/features/notifications";
import { ingestVerificationEvidence } from "@/features/retrieval/server/verification-actions";
import { rasqSource } from "@/features/retrieval/server/verification-actions";
import type { VerificationSnapshot } from "@/features/retrieval";
import { VERDICT_METHOD, verdictRank, sumExecutedCounts } from "@/features/delivery";
import type { VerificationVerdict } from "@/features/delivery";
import type { VerificationPullDeps } from "../application/verification-pull";
import type { Workspace } from "@/features/workspace";
import type { AgentRosterDTO } from "@/features/agents";

export const verificationPullRepository: Pick<VerificationPullDeps, "findLink" | "latestFetchedAt" | "ingest" | "notify" | "worsening"> = {
  async findLink(projectId, linkId) {
    const [link] = await db.select().from(verificationLinks)
      .where(and(eq(verificationLinks.id, linkId), eq(verificationLinks.projectId, projectId))).limit(1);
    return link ?? null;
  },

  async latestFetchedAt(linkId) {
    const [snapshot] = await db.select({ fetchedAt: verificationSnapshots.fetchedAt })
      .from(verificationSnapshots)
      .where(eq(verificationSnapshots.linkId, linkId))
      .orderBy(desc(verificationSnapshots.fetchedAt), desc(verificationSnapshots.id))
      .limit(1);
    return snapshot?.fetchedAt ?? null;
  },

  async ingest({ policy, link, actor, phaseUpdatedAt }) {
    const result = await ingestVerificationEvidence({
      source: rasqSource(policy.baseUrl ?? "", policy.timeoutMs),
      link: { id: link.id, projectId: link.projectId, targetRef: link.targetRef, targetName: link.targetName, surface: link.lane },
      actor,
      phaseUpdatedAt,
      staleAfterHours: policy.staleAfterHours,
    });
    return result;
  },

  async notify({ workspace: rawWorkspace, project, link, result }) {
    const workspace = rawWorkspace as Pick<Workspace, "agents">;
    const recipients = incidentRecipients(project.leadId, project.memberIds, workspace.agents as AgentRosterDTO[]);
    if (!recipients.length) return;
    const snapshot = result.snapshot as VerificationSnapshot;
    const totals = sumExecutedCounts(snapshot.runs);
    const line = result.truncated
      ? "This pull was capped at 25 workflows and 50 runs, so the counts below are a partial view."
      : `${totals.passed} passed${totals.failed > 0 ? ` · ${totals.failed} failed` : ""}${totals.needsReview > 0 ? ` · ${totals.needsReview} needs review` : ""}`.trim();
    const body = `${project.code}: ${link.targetName} is ${result.verdict} under ${VERDICT_METHOD}. ${line}.`;
    await db.insert(notifications).values(recipients.map((agentId) => ({
      agentId,
      category: "verification_result",
      title: `Verification evidence: ${link.targetName} — ${result.verdict}`,
      body,
      href: `/dashboard?project=${project.id}`,
      projectId: project.id,
      sourceTable: "verification_snapshots",
      sourceId: result.snapshotId,
      dedupeKey: `verification_result:${project.id}:${link.id}:${result.verdict}`,
    })));
  },

  worsening(previous, current) {
    return previous === null || verdictRank(current as VerificationVerdict) > verdictRank(previous as VerificationVerdict);
  },
};
