import { withMeetingWorkflowSpan, type MeetingWorkflowTracing } from "./workflow-trace";
import { getAiTraceSpanStore } from "@/platform/ai/span-context";
import "server-only";
import { Command, interrupt, Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph-checkpoint";
import type { DiscussionKind, Rank } from "@/shared/rank";
import type { MeetingDraftSubject, MeetingLine, SupervisorDecision } from "@/shared/meeting";
import { meetingHitlExpired, parseMeetingResumePayload, type MeetingInterruptPayload, type MeetingResumePayload } from "../../domain/meeting";

/**
 * Phases 1–3 of CR-meeting-supervisor-hitl: the supervisor loop, the repeatable turn ledger
 * and the durable HITL interrupt.
 *
 * The graph is the orchestration core only. The convenor's supervisor and each participant are
 * injected as async functions, so this module owns the *rules* (who may be asked, how often,
 * how many turns, when a human must decide) while the DeepAgents coordinator/subagent runtime
 * supplies the implementation. Identity, caps and transcript assembly stay testable without a
 * provider, a database or a browser.
 */

export const MAX_MEETING_TURNS = 12;
export const MAX_TURNS_PER_PARTICIPANT = 3;
export const MAX_SUPERVISOR_ROUNDS = 24;
export const MAX_HITL_ROUNDS = 3;
export const MAX_HITL_ROUNDS_PER_SUBJECT = 2;
export const MAX_SUPERVISOR_QUESTION = 600;
export const MAX_MEETING_TURN_TEXT = 2_000;
export const MAX_MEETING_SUBJECTS = 8;

export interface MeetingSupervisorParticipant {
  agentId: number;
  name: string;
  rank: Rank;
}


export interface SupervisorInput {
  readonly transcript: readonly MeetingLine[];
  readonly perAgent: Readonly<Record<number, number>>;
  readonly remainingTurns: number;
  readonly participants: readonly MeetingSupervisorParticipant[];
  /** Set when the human asked for a deeper dive and the supervisor must pick who answers. */
  readonly deepDive?: { subjectKey: string; question: string };
}

export interface ParticipantInput {
  agentId: number;
  question: string;
  readonly transcript: readonly MeetingLine[];
  /** How many times this participant has already been asked, including this one. */
  turn: number;
}

export interface MeetingHitlConfig {
  /** The confirmation window. Configured from MEETING_HITL_EXPIRY_HOURS by the caller. */
  expiresAt: Date;
  maxRounds?: number;
  maxRoundsPerSubject?: number;
}

export interface MeetingSupervisorConfig {
  participants: readonly MeetingSupervisorParticipant[];
  supervisor: (input: SupervisorInput) => Promise<SupervisorDecision>;
  participant: (input: ParticipantInput) => Promise<{ text: string } | null>;
  /** Meeting metadata used only by the HITL payload. */
  meeting?: { kind: DiscussionKind; place: string; agenda: string };
  runId?: string;
  /** Total participant turns for the run. Defaults to `MAX_MEETING_TURNS`. */
  maxTurns?: number;
  /** Turns per participant. Defaults to `MAX_TURNS_PER_PARTICIPANT`. */
  maxTurnsPerParticipant?: number;
  /** Phase 3: pause at finalize for a human. Requires a checkpointer. */
  hitl?: MeetingHitlConfig;
}

type MeetingAction =
  | { type: "ask"; agentId: number; question: string; subject?: string }
  | { type: "finalize" };

type MeetingStatus = "running" | "finalized" | "approved" | "rejected";

const MeetingState = Annotation.Root({
  calls: Annotation<number>({ reducer: (_prev, next) => next, default: () => 0 }),
  rounds: Annotation<number>({ reducer: (_prev, next) => next, default: () => 0 }),
  hitlRounds: Annotation<number>({ reducer: (_prev, next) => next, default: () => 0 }),
  subjectRounds: Annotation<Record<string, number>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  perAgent: Annotation<Record<number, number>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  action: Annotation<MeetingAction | null>({ reducer: (_prev, next) => next, default: () => null }),
  pendingDeepDive: Annotation<{ subjectKey: string; question: string } | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  transcript: Annotation<MeetingLine[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  subjects: Annotation<MeetingDraftSubject[]>({ reducer: (_prev, next) => next, default: () => [] }),
  status: Annotation<MeetingStatus>({ reducer: (_prev, next) => next, default: () => "running" }),
  stopReason: Annotation<string | null>({ reducer: (_prev, next) => next, default: () => null }),
});

export type MeetingSupervisorStateType = typeof MeetingState.State;

export type MeetingSupervisorStatus = "finalized" | "approved" | "rejected" | "awaiting_human";

export interface MeetingSupervisorResult {
  transcript: MeetingLine[];
  subjects: MeetingDraftSubject[];
  turns: number;
  perAgent: Record<number, number>;
  status: MeetingSupervisorStatus;
  stopReason?: string;
}

export interface MeetingRunOptions {
  checkpointer?: BaseCheckpointSaver;
  /** Required when HITL is enabled: the checkpoint thread for interrupt/resume. */
  threadId?: string;
  tracing?: MeetingWorkflowTracing;
}

/**
 * Deterministic stand-in for semantic subject extraction: one subject per distinct opening
 * line, keyed by its transcript position. A later phase can replace it with a model-assisted
 * extraction without changing the contract.
 */
export function deriveMeetingSubjects(transcript: readonly MeetingLine[]): MeetingDraftSubject[] {
  const seen = new Set<string>();
  const subjects: MeetingDraftSubject[] = [];
  transcript.forEach((line, index) => {
    const label = line.text.split(/[.\n]/)[0].trim().slice(0, 80);
    if (!label || seen.has(label.toLowerCase())) return;
    seen.add(label.toLowerCase());
    subjects.push({ key: `t${index + 1}`, label, raisedByAgentId: line.agentId });
  });
  return subjects.slice(0, MAX_MEETING_SUBJECTS);
}

function normalizeDecision(decision: SupervisorDecision): MeetingAction {
  if (decision && decision.type === "ask") {
    const question = typeof decision.question === "string" ? decision.question.trim() : "";
    if (Number.isSafeInteger(decision.agentId) && decision.agentId > 0 && question) {
      return {
        type: "ask",
        agentId: decision.agentId,
        question: question.slice(0, MAX_SUPERVISOR_QUESTION),
        ...(typeof decision.subject === "string" && decision.subject.trim()
          ? { subject: decision.subject.trim().slice(0, 120) }
          : {}),
      };
    }
  }
  return { type: "finalize" };
}

function validateConfig(config: MeetingSupervisorConfig): void {
  if (!config || !Array.isArray(config.participants) || config.participants.length === 0) {
    throw new TypeError("A meeting supervisor needs at least one participant.");
  }
  const ids = new Set<number>();
  for (const participant of config.participants) {
    if (!participant || !Number.isSafeInteger(participant.agentId) || participant.agentId <= 0) {
      throw new TypeError("Every meeting participant needs a positive agent id.");
    }
    if (ids.has(participant.agentId)) throw new TypeError("Meeting participants must be distinct.");
    ids.add(participant.agentId);
  }
  if (typeof config.supervisor !== "function" || typeof config.participant !== "function") {
    throw new TypeError("The meeting supervisor and participant runners must be functions.");
  }
}

/** Compiles the loop. A checkpointer is required for the HITL interrupt to be durable. */
export function buildMeetingSupervisorGraph(
  config: MeetingSupervisorConfig,
  options: { checkpointer?: BaseCheckpointSaver } = {},
) {
  validateConfig(config);
  const maxTurns = Math.max(1, Math.trunc(config.maxTurns ?? MAX_MEETING_TURNS));
  const maxPerParticipant = Math.max(1, Math.trunc(config.maxTurnsPerParticipant ?? MAX_TURNS_PER_PARTICIPANT));
  const maxHitlRounds = Math.max(0, Math.trunc(config.hitl?.maxRounds ?? MAX_HITL_ROUNDS));
  const maxHitlPerSubject = Math.max(0, Math.trunc(config.hitl?.maxRoundsPerSubject ?? MAX_HITL_ROUNDS_PER_SUBJECT));
  const participants = new Map(config.participants.map((participant) => [participant.agentId, participant]));
  const runId = config.runId ?? "meeting-run";
  const meeting = config.meeting ?? { kind: "discussion" as DiscussionKind, place: "scrum", agenda: "" };

  const workflow = new StateGraph(MeetingState)
    .addNode("supervisor_plan", async (state: MeetingSupervisorStateType) => {
      if (state.calls >= maxTurns || state.rounds >= MAX_SUPERVISOR_ROUNDS) {
        // The cap, not the model, ended the meeting: still surface its subjects for HITL.
        return {
          action: { type: "finalize" } as MeetingAction,
          subjects: deriveMeetingSubjects(state.transcript),
        };
      }
      const decision = await config.supervisor({
        transcript: state.transcript,
        perAgent: state.perAgent,
        remainingTurns: maxTurns - state.calls,
        participants: config.participants,
        ...(state.pendingDeepDive ? { deepDive: state.pendingDeepDive } : {}),
      });
      if (decision && decision.type === "finalize") {
        return {
          action: { type: "finalize" } as MeetingAction,
          rounds: state.rounds + 1,
          subjects: decision.subjects?.length ? decision.subjects.slice(0, MAX_MEETING_SUBJECTS) : deriveMeetingSubjects(state.transcript),
        };
      }
      const action = normalizeDecision(decision);
      if (action.type === "ask") {
        if (!participants.has(action.agentId) || (state.perAgent[action.agentId] ?? 0) >= maxPerParticipant) {
          return {
            action: { type: "finalize" } as MeetingAction,
            rounds: state.rounds + 1,
            subjects: deriveMeetingSubjects(state.transcript),
          };
        }
        return { action, pendingDeepDive: null, rounds: state.rounds + 1 };
      }
      // A malformed model decision finalizes too; it must still offer the raised subjects.
      return {
        action,
        pendingDeepDive: null,
        rounds: state.rounds + 1,
        subjects: deriveMeetingSubjects(state.transcript),
      };
    })
    .addNode("participant_turn", async (state: MeetingSupervisorStateType) => {
      const action = state.action;
      if (!action || action.type !== "ask") return {};
      const participant = participants.get(action.agentId);
      if (!participant) return {};
      const turn = (state.perAgent[action.agentId] ?? 0) + 1;
      const reply = await config.participant({
        agentId: action.agentId,
        question: action.question,
        transcript: state.transcript,
        turn,
      });
      const text = reply && typeof reply.text === "string" ? reply.text.trim() : "";
      const transcript: MeetingLine[] = text
        ? [{
            agentId: participant.agentId,
            name: participant.name,
            rank: participant.rank,
            text: text.slice(0, MAX_MEETING_TURN_TEXT),
          }]
        : [];
      return { transcript, action: null, calls: state.calls + 1, perAgent: { [action.agentId]: turn } };
    })
    .addNode("supervisor_finalize", async (state: MeetingSupervisorStateType) => {
      const subjects = state.subjects;
      if (!config.hitl) return { status: "finalized" as const, subjects };

      const payload: MeetingInterruptPayload = {
        kind: "meeting_confirmation",
        runId,
        meeting: {
          kind: meeting.kind,
          place: meeting.place,
          participantIds: config.participants.map((participant) => participant.agentId),
          agenda: meeting.agenda,
        },
        draftTranscript: state.transcript,
        subjects,
        expiresAt: config.hitl.expiresAt.toISOString(),
      };
      const raw = interrupt<MeetingInterruptPayload, unknown>(payload);
      const resume: MeetingResumePayload | null = parseMeetingResumePayload(raw);
      if (!resume) return { status: "rejected" as const, stopReason: "The resume payload was not valid.", subjects };
      if (meetingHitlExpired(config.hitl.expiresAt)) {
        return { status: "rejected" as const, stopReason: "The confirmation window expired.", subjects };
      }
      if (resume.action === "approve") return { status: "approved" as const, subjects };
      if (resume.action === "stop") {
        return { status: "rejected" as const, stopReason: resume.reason ?? "Stopped by the operator.", subjects };
      }
      if (!subjects.some((subject) => subject.key === resume.subjectKey)) {
        return { status: "rejected" as const, stopReason: "The requested subject was not part of this meeting.", subjects };
      }
      const usedForSubject = state.subjectRounds[resume.subjectKey] ?? 0;
      if (state.hitlRounds >= maxHitlRounds || usedForSubject >= maxHitlPerSubject) {
        return { status: "rejected" as const, stopReason: "The deep-dive limit was reached.", subjects };
      }
      return {
        status: "running" as const,
        pendingDeepDive: { subjectKey: resume.subjectKey, question: resume.question },
        hitlRounds: state.hitlRounds + 1,
        subjectRounds: { [resume.subjectKey]: usedForSubject + 1 },
        subjects,
      };
    })
    .addEdge(START, "supervisor_plan")
    .addConditionalEdges(
      "supervisor_plan",
      (state: MeetingSupervisorStateType) => (state.action?.type === "ask" ? "participant_turn" : "supervisor_finalize"),
      ["participant_turn", "supervisor_finalize"],
    )
    .addEdge("participant_turn", "supervisor_plan")
    .addConditionalEdges(
      "supervisor_finalize",
      (state: MeetingSupervisorStateType) => (state.pendingDeepDive ? "supervisor_plan" : END),
      ["supervisor_plan", END],
    );

  if (config.hitl && !options.checkpointer) {
    throw new TypeError("A checkpointer is required when meeting HITL is enabled.");
  }
  return options.checkpointer ? workflow.compile({ checkpointer: options.checkpointer }) : workflow.compile();
}

function toResult(state: MeetingSupervisorStateType & { __interrupt__?: unknown }): MeetingSupervisorResult {
  const interrupted = Array.isArray(state.__interrupt__) && state.__interrupt__.length > 0;
  const status: MeetingSupervisorStatus = interrupted
    ? "awaiting_human"
    : state.status === "approved"
      ? "approved"
      : state.status === "rejected"
        ? "rejected"
        : "finalized";
  return {
    transcript: state.transcript,
    subjects: state.subjects,
    turns: state.calls,
    perAgent: state.perAgent,
    status,
    ...(state.stopReason ? { stopReason: state.stopReason } : {}),
  };
}

/** Run one bounded meeting loop. With HITL it returns `awaiting_human` and stays checkpointed. */
export async function runMeetingSupervisor(
  config: MeetingSupervisorConfig,
  options: MeetingRunOptions = {},
): Promise<MeetingSupervisorResult> {
  return withMeetingWorkflowSpan(options.tracing, "run", async () => {
    if (config.hitl && !options.threadId) {
      throw new TypeError("A thread id is required when meeting HITL is enabled.");
    }
    const graph = buildMeetingSupervisorGraph(config, options.checkpointer ? { checkpointer: options.checkpointer } : {});
    // Design B: register the request-local span writer exactly once on the root config.
    const spanHandler = getAiTraceSpanStore()?.session.handler;
    const final = await graph.invoke(
      {},
      {
        ...(options.threadId ? { configurable: { thread_id: options.threadId } } : {}),
        ...(spanHandler ? { callbacks: [spanHandler] } : {}),
      },
    );
    return toResult(final as MeetingSupervisorStateType & { __interrupt__?: unknown });
  });
}

/** Resume an interrupted meeting with a validated human decision. */
export async function resumeMeetingSupervisor(
  config: MeetingSupervisorConfig,
  options: { checkpointer: BaseCheckpointSaver; threadId: string; resume: unknown; tracing?: MeetingWorkflowTracing },
): Promise<MeetingSupervisorResult> {
  return withMeetingWorkflowSpan(options.tracing, "resume", async () => {
    const graph = buildMeetingSupervisorGraph(config, { checkpointer: options.checkpointer });
    const spanHandler = getAiTraceSpanStore()?.session.handler;
    const final = await graph.invoke(
      new Command({ resume: options.resume }),
      {
        configurable: { thread_id: options.threadId },
        ...(spanHandler ? { callbacks: [spanHandler] } : {}),
      },
    );
    return toResult(final as MeetingSupervisorStateType & { __interrupt__?: unknown });
  });
}
