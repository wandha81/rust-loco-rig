import "server-only";
import { and, eq } from "drizzle-orm";
import {db} from "@/platform/db/client";
import {recordTraceSpan} from "@/platform/db/repositories/ai-call-spans";
import { runWithAiTraceSpans } from "@/ai/tracing/with-ai-trace-spans";
import { meetingRuns, meetings } from "@/platform/db/schema/index";
import { meetingWorkerReadRepository } from "@/features/meetings/infrastructure/worker-read-model";
import type { DiscussionKind } from "@/shared/rank";
import { roomName } from "@/features/workspace/ui/office/walk-graph";
import { getLibSQLCheckpointSaver } from "@/features/delegation/server/deepagent-actions";
import {
  resumeMeetingSupervisor,
  runMeetingSupervisor,
  type MeetingSupervisorConfig,
} from "./deepagent/meeting-graph";
import type { MeetingWorkflowTracing } from "./deepagent/workflow-trace";
import { buildMeetingRunners } from "@/features/meetings/infrastructure/runtime";
import { notifyMeetingConfirmationPending } from "@/features/notifications";
import { claimNextMeetingRun, completeMeetingRun, markMeetingRunAwaitingHuman, type MeetingRunRow } from "@/features/meetings/infrastructure/runtime-store";
import { MEETING_RUN_MAX_ATTEMPTS } from "@/features/meetings/domain/meeting";

/**
 * The durable meeting worker.
 *
 * Claims one run, executes (or resumes) the supervisor graph against the workspace, and
 * records the outcome. A graph interrupt leaves the run `awaiting_human` with its draft; only
 * an explicit human decision moves it on. Nothing here trusts the run row for identity: the
 * caller and participants are re-read from the workspace.
 */

export type MeetingWorkerResult =
  | { code: "idle" }
  | { code: "awaiting_human"; runId: string }
  | { code: "approved"; runId: string; meetingId: number }
  | { code: "rejected"; runId: string }
  | { code: "expired"; runId: string }
  | { code: "stale"; runId: string }
  | { code: "failed"; runId: string; reason: string };

function topicOf(agenda: string): string {
  return agenda.split("\n")[0].trim().slice(0, 120);
}

function asKind(value: string): DiscussionKind {
  return value === "summon" ? "summon" : value === "smallTalk" ? "smallTalk" : "discussion";
}

/**
 * Commit the held meeting and the run's terminal state in one transaction.
 *
 * The run update is a CAS on the worker's claim: if another worker took the lease, the whole
 * transaction rolls back, so a crash can never leave a meeting row without its completed run
 * (or let a retry insert a second one).
 */
async function commitHeldMeeting(run: MeetingRunRow, claimId: string, transcript: MeetingRunRow["draftTranscript"]): Promise<number | null> {
  const now = new Date();
  try {
    return await db.transaction(async (tx) => {
      const [meeting] = await tx
        .insert(meetings)
        .values({
          kind: asKind(run.kind),
          place: run.place,
          topic: topicOf(run.agenda),
          callerId: run.callerId as number,
          callerName: run.callerName,
          participantIds: run.participantIds,
          agenda: run.agenda,
          transcript,
          source: "model",
          sourceLabel: "DeepAgents supervisor",
        })
        .returning({ id: meetings.id });
      const changed = await tx
        .update(meetingRuns)
        .set({
          status: "approved",
          meetingId: meeting.id,
          draftTranscript: transcript,
          claimId: null,
          claimedAt: null,
          completedAt: now,
          updatedAt: now,
        })
        .where(and(eq(meetingRuns.id, run.id), eq(meetingRuns.status, "running"), eq(meetingRuns.claimId, claimId)))
        .returning({ id: meetingRuns.id });
      if (!changed.length) throw new Error("The meeting run claim was lost before commit.");
      return meeting.id;
    });
  } catch {
    return null;
  }
}

export async function processNextMeetingRun(
  workerId: string,
  bounds: { maxTurns?: number; maxTurnsPerParticipant?: number; tracing?: MeetingWorkflowTracing } = {},
): Promise<MeetingWorkerResult> {
  const run = await claimNextMeetingRun(workerId);
  if (!run) return { code: "idle" };
  if (run.attempts > MEETING_RUN_MAX_ATTEMPTS) {
    await completeMeetingRun({
      id: run.id,
      claimId: workerId,
      status: "failed",
      stopReason: "The run exceeded its attempt limit.",
    });
    return { code: "failed", runId: run.runId, reason: "attempts" };
  }

  // Design B: one request-local span session per meeting run (flag-gated).
  return runWithAiTraceSpans(
    {
      recordTraceSpan,
      correlation: { workflow: "meeting", runId: run.runId, agentTaskId: null, delegationRunId: null },
    },
    async () => {
      try {
        if (run.expiresAt.getTime() <= Date.now()) {
          await completeMeetingRun({ id: run.id, claimId: workerId, status: "expired", stopReason: "The confirmation window expired." });
          return { code: "expired", runId: run.runId };
        }

        const workspace = await meetingWorkerReadRepository.load();
        const caller = run.callerId === null ? null : workspace.agents.find((agent) => agent.id === run.callerId) ?? null;
        const participants = workspace.agents.filter((agent) => run.participantIds.includes(agent.id));
        if (!caller || participants.length === 0) {
          await completeMeetingRun({
            id: run.id,
            claimId: workerId,
            status: "failed",
            stopReason: "The convenor or participants are no longer in the workspace.",
          });
          return { code: "failed", runId: run.runId, reason: "identity" };
        }

        const runners = buildMeetingRunners({
          workspace,
          caller,
          participants,
          agenda: run.agenda,
          placeName: roomName(run.place),
          kind: asKind(run.kind),
          defaultUserAgent: workspace.requestOptions.defaultUserAgent,
          // Participants run as isolated DeepAgents subagents; the graph stays the supervisor.
          participantRuntime: "deepagents",
          authorizeCall: async (agentId) => workspace.agents.some((agent) => agent.id === agentId),
          tracing: bounds.tracing,
        });
        const config: MeetingSupervisorConfig = {
          participants: participants.map((participant) => ({
            agentId: participant.id,
            name: participant.name,
            rank: participant.rank,
          })),
          supervisor: runners.supervisor,
          participant: runners.participant,
          meeting: { kind: asKind(run.kind), place: run.place, agenda: run.agenda },
          runId: run.runId,
          hitl: { expiresAt: run.expiresAt },
          ...(bounds.maxTurns !== undefined ? { maxTurns: bounds.maxTurns } : {}),
          ...(bounds.maxTurnsPerParticipant !== undefined ? { maxTurnsPerParticipant: bounds.maxTurnsPerParticipant } : {}),
        };
        const checkpointer = getLibSQLCheckpointSaver();
        const result = run.pendingResume
          ? await resumeMeetingSupervisor(config, { checkpointer, threadId: run.threadId, resume: run.pendingResume, tracing: bounds.tracing })
          : await runMeetingSupervisor(config, { checkpointer, threadId: run.threadId, tracing: bounds.tracing });

        if (result.status === "awaiting_human") {
          const recorded = await markMeetingRunAwaitingHuman({
            id: run.id,
            claimId: workerId,
            draftTranscript: result.transcript,
            subjects: result.subjects,
            expiresAt: run.expiresAt,
          });
          if (recorded) {
            // The owner's inbox is the default one the shell shows; a failure never affects the run.
            const owner = workspace.agents.find((agent) => agent.isOwner) ?? caller;
            await notifyMeetingConfirmationPending({
              runId: run.runId,
              callerName: run.callerName,
              place: roomName(run.place),
              turns: result.transcript.length,
              expiresAt: run.expiresAt,
              agentId: owner.id,
            }).catch(() => 0);
          }
          return { code: "awaiting_human", runId: run.runId };
        }

        if (result.status === "approved") {
          const meetingId = await commitHeldMeeting(run, workerId, result.transcript);
          // Null means another worker owns the run now: it commits, not us.
          if (meetingId === null) return { code: "stale", runId: run.runId };
          return { code: "approved", runId: run.runId, meetingId };
        }

        await completeMeetingRun({
          id: run.id,
          claimId: workerId,
          status: "rejected",
          stopReason: result.stopReason ?? "The meeting was not approved.",
          draftTranscript: result.transcript,
        });
        return { code: "rejected", runId: run.runId };
      } catch (error) {
        await completeMeetingRun({
          id: run.id,
          claimId: workerId,
          status: "failed",
          stopReason: error instanceof Error ? error.name : "Error",
        });
        return { code: "failed", runId: run.runId, reason: error instanceof Error ? error.name : "Error" };
      }
    },
  );
}
