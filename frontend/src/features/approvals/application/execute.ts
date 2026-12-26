import { RemoteActionFailure } from "@/shared/remote-execution";

export type RemoteExecutionChannel = "telegram" | "discord" | "whatsapp" | "email";
export type RemoteExecutionPrincipal =
  | { kind: "provider"; actorRef: string }
  | { kind: "session"; actorId: number; actorName: string };
export interface RemoteExecutionInput {
  reference?: string | null;
  token?: string | null;
  channel: RemoteExecutionChannel;
  principal: RemoteExecutionPrincipal;
  eventId: string;
}
export interface RemoteExecutionActor { actorRefHash: string; actorId: number | null; actorName: string }
export interface RemoteExecutionCandidate {
  id: number;
  action: string;
  payloadJson: unknown;
  projectId: number | null;
  actorId: number | null;
  actorName: string;
  channel: string;
  channelRef: string;
}
export type RemoteExecutionDecision<TJob> =
  | { kind: "applied" | "duplicate" | "conflict"; job: TJob }
  /** N2.2: the action ran and failed; the job is terminal `failed`, never a success. */
  | { kind: "failed"; job: TJob }
  | { kind: "refused"; reason: "disabled" | "invalid" | "wrong_channel" | "wrong_actor" | "expired" | "malformed" };

export interface RemoteExecutionPorts<TCandidate extends RemoteExecutionCandidate, TJob, TDTO, TPayload extends Record<string, unknown>> {
  enabled(): boolean;
  validEventId(eventId: string): boolean;
  resolve(input: RemoteExecutionInput): Promise<TCandidate | null>;
  channelMatches(candidate: TCandidate, channel: RemoteExecutionChannel): boolean;
  principalMatches(candidate: TCandidate, principal: RemoteExecutionPrincipal): boolean;
  actionPayload(candidate: TCandidate): { action: string; payload: TPayload } | null;
  payloadMatchesProject(candidate: TCandidate, payload: TPayload): boolean;
  normalizeActorRef(channel: RemoteExecutionChannel, value: string): string | null;
  hashActorRef(value: string): string;
  newClaimId(): string;
  claim(candidate: TCandidate, input: RemoteExecutionInput, actor: RemoteExecutionActor, claimId: string): Promise<
    | { kind: "applied"; job: TJob }
    | { kind: "duplicate" | "conflict"; job: TJob }
    | { kind: "refused"; reason: "expired"; job?: TJob }
  >;
  execute(input: { candidate: TCandidate; action: string; payload: TPayload; principal: { jobId: number; actorId: number; actorName: string; channel: RemoteExecutionChannel; approvalEvidence: { claimId: string; eventId: string } } }): Promise<unknown>;
  complete(candidate: TCandidate, claimId: string, actorId: number | null, actorName: string, result: unknown): Promise<TJob | null>;
  fail(candidate: TCandidate, claimId: string, actorId: number | null, actorName: string, safeError: string): Promise<TJob | null>;
  toDTO(job: TJob): TDTO;
}

/** Policy and ordering for the remote job funnel; persistence and project action are injected. */
export function createRemoteExecutionUseCase<
  TCandidate extends RemoteExecutionCandidate,
  TJob,
  TDTO,
  TPayload extends Record<string, unknown>,
>(ports: RemoteExecutionPorts<TCandidate, TJob, TDTO, TPayload>) {
  return async function executeRemoteJob(input: RemoteExecutionInput): Promise<RemoteExecutionDecision<TDTO>> {
    if (!ports.enabled()) return { kind: "refused", reason: "disabled" };
    if (Boolean(input.reference) === Boolean(input.token) || !ports.validEventId(input.eventId)) {
      return { kind: "refused", reason: "malformed" };
    }
    const candidate = await ports.resolve(input);
    if (!candidate) return { kind: "refused", reason: "invalid" };
    if (!ports.channelMatches(candidate, input.channel)) return { kind: "refused", reason: "wrong_channel" };
    if (!ports.principalMatches(candidate, input.principal)) return { kind: "refused", reason: "wrong_actor" };
    const actionPayload = ports.actionPayload(candidate);
    if (!actionPayload || !ports.payloadMatchesProject(candidate, actionPayload.payload)) {
      return { kind: "refused", reason: "malformed" };
    }

    const actorRef = input.principal.kind === "provider" ? input.principal.actorRef : candidate.channelRef;
    const actor = {
      actorRefHash: ports.hashActorRef(ports.normalizeActorRef(input.channel, actorRef) ?? "invalid"),
      actorId: input.principal.kind === "session" ? input.principal.actorId : candidate.actorId,
      actorName: input.principal.kind === "session" ? input.principal.actorName.slice(0, 120) : candidate.actorName,
    };
    const claimId = ports.newClaimId();
    const claimed = await ports.claim(candidate, input, actor, claimId);
    if (claimed.kind === "duplicate" || claimed.kind === "conflict") {
      return { kind: claimed.kind, job: ports.toDTO(claimed.job) };
    }
    if (claimed.kind === "refused") return { kind: "refused", reason: claimed.reason };

    const principal = {
      jobId: candidate.id,
      actorId: actor.actorId ?? 0,
      actorName: actor.actorName,
      channel: input.channel,
      approvalEvidence: { claimId, eventId: input.eventId },
    };
    try {
      const result = await ports.execute({ candidate, action: actionPayload.action, payload: actionPayload.payload, principal });
      const completed = await ports.complete(candidate, claimId, actor.actorId, actor.actorName, result);
      return { kind: "applied", job: ports.toDTO(completed ?? claimed.job) };
    } catch (error) {
      const safeError = error instanceof RemoteActionFailure ? error.message.slice(0, 300) : "execution_failed";
      const failed = await ports.fail(candidate, claimId, actor.actorId, actor.actorName, safeError);
      return { kind: "failed", job: ports.toDTO(failed ?? claimed.job) };
    }
  };
}
