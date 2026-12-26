import "server-only";
import { and } from "drizzle-orm";
import { recordTraceSpan } from "@/platform/db/repositories/ai-call-spans";
import { runWithAiTraceSpans } from "@/ai/tracing/with-ai-trace-spans";
import { type Provider } from "@/shared/model"; import { isRank, rankLevel, type Rank } from "@/shared/rank";;
import { isSdlcPhaseKey, type PhaseFacts, type SdlcPhaseKey } from "@/shared/sdlc";
import { deepagentReportsEnabled } from "@/platform/config/delegation-flags";
import { authorizeDeepAgentRunBinding, createDeepAgentRunBinding, resolveActiveProjectCto, type DeepAgentRunBinding, type DeepAgentRunPrincipal } from "./deepagent/run-bindings";
import { runDeepAgentReportReview, type DeepAgentChildTaskLifecycle } from "@/features/delivery/server/report-actions";
import {claimDurableChildTask, completeDurableChildTask, failDurableChildTask, settleUnusedDurableChildTasks} from "@/features/delivery/server/harness-actions";

import { MAX_REPORT_BRIEF_BYTES, buildReviewBrief, clean, providerModelFingerprint, sameRunBinding } from "./deepagent-report-briefs";
import { loadProviderModels, resolveProjectMembers, selectRelevantCandidates, MAX_SPECIALIST_NAME_CHARS } from "./deepagent-report-candidates";
import { candidateContext, childReadTools, ensureDurableChildTasks, specialistSpec } from "./deepagent-report-specialist-assembly";

export const DEEPAGENT_REPORT_REVIEW_SOURCE_LABEL = "DeepAgents CTO and specialists — advisory only";
export interface DeepAgentPhaseReviewResult {
  runId: string | null;
  review: {
    kind: "review";
    summary: string;
    body: string;
    source: "model";
    sourceLabel: string;
  } | null;
}

export async function generateDeepAgentPhaseReview(input: {
  projectId: number;
  phase: SdlcPhaseKey;
  facts: PhaseFacts;
  principal: DeepAgentRunPrincipal;
  defaultUserAgent?: string;
  durable?: { taskId: string; claimToken: string; attempt: number; binding: DeepAgentRunBinding };
}): Promise<DeepAgentPhaseReviewResult> {
  if (!deepagentReportsEnabled()
    || !input
    || !Number.isSafeInteger(input.projectId) || input.projectId <= 0
    || !isSdlcPhaseKey(input.phase)
    || !input.facts || typeof input.facts !== "object" || !Array.isArray(input.facts.tasks)) {
    return { runId: null, review: null };
  }

  const cto = await resolveActiveProjectCto(input.projectId);
  if (!cto || cto.rank !== "cto" || cto.modelId === null) return { runId: null, review: null };
  const coordinatorModels = await loadProviderModels([cto.modelId]);
  const coordinatorModel = coordinatorModels.get(cto.modelId);
  if (!coordinatorModel) return { runId: null, review: null };

  const allCandidates = await resolveProjectMembers(input.projectId);
  if (!allCandidates) return { runId: null, review: null };
  const candidateModelIds = allCandidates.flatMap((candidate) => candidate.modelId === null ? [] : [candidate.modelId]);
  const candidateModels = await loadProviderModels(candidateModelIds);
  const selected = selectRelevantCandidates({
    phase: input.phase,
    facts: input.facts,
    candidates: allCandidates,
    models: candidateModels,
  });
  if (!selected.length) return { runId: null, review: null };

  // Resolve rank-filtered context, then read it again immediately before run creation. Every
  // subsequent child model call repeats this check and refuses if membership, rank, assigned
  // model, or rank-filtered context has changed since graph construction.
  const firstContexts = await Promise.all(selected.map(({ candidate, model }) => candidateContext({
    projectId: input.projectId,
    phase: input.phase,
    candidate,
    expectedModelId: model.id,
  })));
  if (firstContexts.some((context) => context === null)) return { runId: null, review: null };

  const latestCto = await resolveActiveProjectCto(input.projectId);
  if (!latestCto || latestCto.id !== cto.id || latestCto.modelId !== cto.modelId) {
    return { runId: null, review: null };
  }
  const latestCoordinatorModels = await loadProviderModels([latestCto.modelId ?? 0]);
  const latestCoordinatorModel = latestCto.modelId === null ? null : latestCoordinatorModels.get(latestCto.modelId);
  if (!latestCoordinatorModel
    || latestCoordinatorModel.id !== coordinatorModel.id
    || providerModelFingerprint(latestCoordinatorModel.target) !== providerModelFingerprint(coordinatorModel.target)) {
    return { runId: null, review: null };
  }

  const lastContexts = await Promise.all(selected.map(({ candidate, model }) => candidateContext({
    projectId: input.projectId,
    phase: input.phase,
    candidate,
    expectedModelId: model.id,
  })));
  if (lastContexts.some((context) => context === null)) return { runId: null, review: null };
  const latestCandidateModels = await loadProviderModels(selected.map(({ model }) => model.id));
  if (selected.some(({ model }) => {
    const latest = latestCandidateModels.get(model.id);
    const initial = candidateModels.get(model.id);
    return !latest || !initial || providerModelFingerprint(latest.target) !== providerModelFingerprint(initial.target);
  })) return { runId: null, review: null };

  const binding = input.durable?.binding ?? await createDeepAgentRunBinding({
    projectId: input.projectId,
    principal: input.principal,
    expectedCtoAgentId: cto.id,
  });
  if (!binding || binding.ctoAgentId !== cto.id || binding.projectId !== input.projectId
    || binding.agentId !== null || binding.parentRunId !== null) return { runId: null, review: null };
  if (input.durable && !(await authorizeDeepAgentRunBinding({ runId: binding.runId, principal: input.principal }))) {
    return { runId: binding.runId, review: null };
  }

  const authorizeRun = async (): Promise<boolean> => {
    const liveBinding = await authorizeDeepAgentRunBinding({ runId: binding.runId, principal: input.principal });
    if (!liveBinding || !sameRunBinding(liveBinding, binding)) return false;
    const liveCto = await resolveActiveProjectCto(input.projectId);
    if (!liveCto || liveCto.id !== cto.id || liveCto.modelId !== cto.modelId || liveCto.modelId === null) return false;
    const liveModels = await loadProviderModels([liveCto.modelId]);
    const liveModel = liveModels.get(liveCto.modelId);
    return Boolean(liveModel
      && providerModelFingerprint(liveModel.target) === providerModelFingerprint(latestCoordinatorModel.target));
  };

  if (!(await authorizeRun())) return { runId: binding.runId, review: null };
  const durableChildren = input.durable
    ? await ensureDurableChildTasks({
        parentTaskId: input.durable.taskId,
        parentBinding: binding,
        principal: input.principal,
        projectId: input.projectId,
        ctoAgentId: cto.id,
        children: selected.map(({ candidate }, index) => ({ candidate, contextBlock: lastContexts[index]!.promptBlock })),
      })
    : null;
  if (input.durable && !durableChildren) return { runId: binding.runId, review: null };

  const specialists = selected.map(({ candidate, model }, index) => {
    const contextBlock = lastContexts[index]!.promptBlock;
    const expectedModel = latestCandidateModels.get(model.id)!;
    const authorizeCall = async (): Promise<boolean> => {
      const current = await candidateContext({
        projectId: input.projectId,
        phase: input.phase,
        candidate,
        expectedModelId: model.id,
      });
      if (!current
        || current.child.rank !== candidate.rank
        || current.child.model?.id !== model.id
        || current.promptBlock !== contextBlock) return false;
      const currentModels = await loadProviderModels([model.id]);
      const currentModel = currentModels.get(model.id);
      return Boolean(currentModel
        && providerModelFingerprint(currentModel.target) === providerModelFingerprint(expectedModel.target));
    };
    const durableChild = durableChildren?.get(candidate.id);
    const tools = childReadTools({
      projectId: input.projectId,
      agentId: candidate.id,
      runId: durableChild?.binding.runId ?? binding.runId,
      taskId: durableChild?.taskId ?? `review-${binding.runId}-${candidate.id}`,
      authorizeCall,
    });
    return specialistSpec({
      candidate,
      model: expectedModel,
      name: `specialist-${index + 1}`,
      phase: input.phase,
      contextBlock,
      authorizeCall,
      tools,
      ...(input.durable && durableChild
        ? {
            binding: durableChild.binding,
            principal: input.principal,
            asyncTaskId: durableChild.taskId,
          }
        : {}),
    });
  });
  const reviewBrief = buildReviewBrief(input.phase, input.facts);
  if (Buffer.byteLength(reviewBrief, "utf8") > MAX_REPORT_BRIEF_BYTES) {
    return { runId: binding.runId, review: null };
  }

  const durableChildTasks: DeepAgentChildTaskLifecycle | undefined = input.durable && durableChildren
    ? {
        claim: async ({ taskId, assignmentHash }) => {
          if (![...durableChildren.values()].some((entry) => entry.taskId === taskId)) return { ok: false as const, code: "not_authorized" };
          return claimDurableChildTask({
            taskId, parentTaskId: input.durable!.taskId, parentToken: input.durable!.claimToken,
            parentAttempt: input.durable!.attempt, assignmentHash,
          });
        },
        complete: async ({ taskId, token, resultJson }) => {
          if (![...durableChildren.values()].some((entry) => entry.taskId === taskId)) return false;
          return (await completeDurableChildTask({
            taskId, parentTaskId: input.durable!.taskId, parentToken: input.durable!.claimToken,
            parentAttempt: input.durable!.attempt, childToken: token, resultJson,
          })).ok;
        },
        fail: async ({ taskId, token, code }) => {
          if (![...durableChildren.values()].some((entry) => entry.taskId === taskId)) return;
          await failDurableChildTask({
            taskId, parentTaskId: input.durable!.taskId, parentToken: input.durable!.claimToken,
            parentAttempt: input.durable!.attempt, childToken: token, errorCode: code,
          });
        },
      }
    : undefined;

  const output = await runWithAiTraceSpans(
    {
      // The insert-only writer is never invoked when AI_TRACE_SPANS_ENABLED is not
      // the exact literal "true" — the disabled path does no span work at all.
      recordTraceSpan,
      correlation: {
        workflow: "sdlc_report",
        runId: binding.runId,
        agentTaskId: input.durable?.taskId ?? null,
        delegationRunId: binding.runId,
      },
    },
    () => runDeepAgentReportReview({
      config: {
        binding,
        principal: input.principal,
        authorizeRun,
        coordinator: {
          agentId: latestCto.id,
          name: clean(latestCto.name, MAX_SPECIALIST_NAME_CHARS),
          model: latestCoordinatorModel.target,
        },
        specialists,
        defaultUserAgent: input.defaultUserAgent,
        ...(durableChildTasks ? { durableChildTasks } : {}),
        ...(input.durable ? { asyncParentTaskId: input.durable.taskId } : {}),
      },
      reviewBrief,
    }),
  );
  if (input.durable) await settleUnusedDurableChildTasks(input.durable.taskId, input.durable.claimToken, input.durable.attempt);
  if (!output) return { runId: binding.runId, review: null };
  return {
    runId: binding.runId,
    review: {
      kind: "review",
      summary: output.summary,
      body: output.body,
      source: "model",
      sourceLabel: DEEPAGENT_REPORT_REVIEW_SOURCE_LABEL,
    },
  };
}
