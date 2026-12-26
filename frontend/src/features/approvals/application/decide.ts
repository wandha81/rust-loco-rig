export type ApprovalDecision = "approved" | "rejected";

export type ApprovalDecisionError =
  | "unauthenticated"
  | "not_configured"
  | "not_found"
  | "wrong_recipient"
  | "expired"
  | "forged"
  | "malformed"
  | "already_resolved"
  | "changed"
  | "failed";

export interface DecisionRequest {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  principalNameSnapshot: string;
  argumentsJson: unknown;
  createdAt: Date;
  approvalExpiresAt: Date | null;
  argumentsHash: string;
  approvalTokenHash: string | null;
  approvalRejectTokenHash: string | null;
}

export interface DecisionSession {
  agent: { id: number; name: string };
}

export interface DecisionClaims {
  requestId: string;
  toolVersion: number;
  argumentsHash: string;
  decision: ApprovalDecision;
  audience: string;
}

export type DecisionTokenVerification =
  | { ok: true; claims: DecisionClaims }
  | { ok: false; error: ApprovalDecisionError | "disabled"; detail: string };

export interface DecisionView {
  requestId: string;
  toolName: string;
  toolVersion: number;
  status: string;
  principalName: string;
  summary: string;
  argumentKeys: string[];
  createdAt: string;
  expiresAt: string | null;
  tokenValid: boolean;
  tokenDecision: ApprovalDecision | null;
  tokenError: string | null;
  alreadyDecided: boolean;
}

export type DecisionResult =
  | { ok: true; view: DecisionView; status: string; result?: unknown }
  | { ok: false; error: ApprovalDecisionError; message: string; statusCode: 400 | 401 | 403 | 404 | 409 | 410 };

export interface ApprovalDecisionCommand {
  requestId: string;
  decision: ApprovalDecision;
  authenticatedApprover: { id: number; name: string; isOperator: true };
  tokenHash: string;
  argumentsHashAtDecision: string;
  channelEvidence: { source: "email" | "system" };
  expiresAt: Date;
}

export type DecisionTransition =
  | { ok: true; data: { status: string; result?: unknown } }
  | { ok: false; statusCode: number; error: string };

/** Ports needed by the approval decision use case. Adapters own session, token, SQL and CAS. */
export interface ApprovalDecisionPorts {
  session(): Promise<DecisionSession | null>;
  isConfigured(): boolean;
  loadRequest(requestId: string): Promise<DecisionRequest | null>;
  verifyToken(rawToken: string): DecisionTokenVerification;
  matchesApprover(session: DecisionSession, audience: string): boolean;
  hashToken(rawToken: string): string;
  markExpired(requestId: string): Promise<void>;
  transition(command: ApprovalDecisionCommand): Promise<DecisionTransition>;
  readView(requestId: string, rawToken: string): Promise<{ ok: true; view: DecisionView } | { ok: false }>;
  now(): number;
  ttlMs: number;
}

const STATUS_CODE: Record<ApprovalDecisionError, 400 | 401 | 403 | 404 | 409 | 410> = {
  unauthenticated: 401,
  not_configured: 403,
  not_found: 404,
  wrong_recipient: 403,
  expired: 410,
  forged: 401,
  malformed: 400,
  already_resolved: 409,
  changed: 409,
  failed: 409,
};

function refuse(error: ApprovalDecisionError, message: string): DecisionResult {
  return { ok: false, error, message, statusCode: STATUS_CODE[error] };
}

function argumentKeys(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value as Record<string, unknown>).sort().slice(0, 12);
}

function fallbackView(
  request: DecisionRequest,
  status: string,
  decision: ApprovalDecision,
  expiresAt: Date,
): DecisionView {
  return {
    requestId: request.requestId,
    toolName: request.toolName,
    toolVersion: request.toolVersion,
    status,
    principalName: request.principalNameSnapshot,
    summary: `${request.principalNameSnapshot || "A bot"} requests ${request.toolName}.`.slice(0, 300),
    argumentKeys: argumentKeys(request.argumentsJson),
    createdAt: request.createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    tokenValid: true,
    tokenDecision: decision,
    tokenError: null,
    alreadyDecided: true,
  };
}

/** Executes one approval decision while preserving the established fail-closed check order. */
import type {
  ApprovalChannel as RemoteApprovalChannel,
  ApprovalDecisionInput as RemoteDecisionInput,
  ApprovalDecisionOutcome as RemoteDecisionOutcome,
} from "../domain/decision";

export interface RemoteDecisionCandidate {
  id: number;
  channel: RemoteApprovalChannel;
  channelRef: string;
  expiresAt: Date;
}

export interface RemoteDecisionActor {
  actorRefHash: string;
  actorId: number | null;
  actorName: string;
}

export type RemoteApprovalDecisionResult<TRequest> =
  | { kind: "applied" | "duplicate" | "conflict"; request: TRequest }
  | { kind: "refused"; reason: "disabled" | "invalid" | "wrong_channel" | "wrong_actor" | "expired" | "malformed" };

export interface RemoteApprovalDecisionPorts<TRequest> {
  enabled(): boolean;
  resolve(input: RemoteDecisionInput): Promise<RemoteDecisionCandidate | null>;
  isConfiguredApprover(channelRef: string): boolean;
  normalizeActorRef(channel: RemoteApprovalChannel, actorRef: string): string | null;
  hashActorRef(actorRef: string): string;
  applyAtomically(
    candidate: RemoteDecisionCandidate,
    input: RemoteDecisionInput,
    actor: RemoteDecisionActor,
  ): Promise<RemoteApprovalDecisionResult<TRequest>>;
}

/** Kind-2 transition policy and identity checks; persistence supplies one atomic CAS port. */
export function createRemoteApprovalDecisionUseCase<TRequest>(ports: RemoteApprovalDecisionPorts<TRequest>) {
  return async function decide(input: RemoteDecisionInput): Promise<RemoteApprovalDecisionResult<TRequest>> {
    if (!ports.enabled()) return { kind: "refused", reason: "disabled" };
    if (input.decision !== "approved" && input.decision !== "rejected") return { kind: "refused", reason: "malformed" };
    if (typeof input.eventId !== "string" || !/^[A-Za-z0-9_:.-]{1,200}$/.test(input.eventId)) {
      return { kind: "refused", reason: "malformed" };
    }
    if (Boolean(input.reference) === Boolean(input.token)) return { kind: "refused", reason: "malformed" };

    const candidate = await ports.resolve(input);
    if (!candidate) return { kind: "refused", reason: "invalid" };
    if (candidate.channel !== input.channel) return { kind: "refused", reason: "wrong_channel" };

    let actorRef: string;
    let actorId: number | null;
    let actorName: string;
    if (input.principal.kind === "session") {
      if (!Number.isInteger(input.principal.actorId) || input.principal.actorId <= 0 || !ports.isConfiguredApprover(candidate.channelRef)) {
        return { kind: "refused", reason: "wrong_actor" };
      }
      actorRef = candidate.channelRef;
      actorId = input.principal.actorId;
      actorName = input.principal.actorName.slice(0, 120);
    } else {
      const expected = ports.normalizeActorRef(candidate.channel, candidate.channelRef);
      const actual = ports.normalizeActorRef(candidate.channel, input.principal.actorRef);
      if (!expected || !actual || expected !== actual) return { kind: "refused", reason: "wrong_actor" };
      actorRef = actual;
      actorId = null;
      actorName = `external:${input.channel}:${actual}`.slice(0, 120);
    }

    return ports.applyAtomically(candidate, input, {
      actorRefHash: ports.hashActorRef(ports.normalizeActorRef(input.channel, actorRef) ?? "invalid"),
      actorId,
      actorName,
    });
  };
}

export function createApprovalDecisionUseCase(ports: ApprovalDecisionPorts) {
  async function transition(
    request: DecisionRequest,
    session: DecisionSession,
    decision: ApprovalDecision,
    tokenHash: string,
    argumentsHash: string,
    source: "email" | "system",
    expiresAt: Date,
  ): Promise<DecisionTransition> {
    return ports.transition({
      requestId: request.requestId,
      decision,
      authenticatedApprover: { id: session.agent.id, name: session.agent.name, isOperator: true },
      tokenHash,
      argumentsHashAtDecision: argumentsHash,
      channelEvidence: { source },
      expiresAt,
    });
  }

  function transitionRefusal(result: Extract<DecisionTransition, { ok: false }>): DecisionResult {
    if (result.statusCode === 410) return refuse("expired", "The approval window for this request has closed.");
    if (result.statusCode === 403) return refuse("wrong_recipient", result.error);
    if (result.statusCode === 409) return refuse("already_resolved", result.error);
    return refuse("failed", result.error);
  }

  async function decideInApp(
    request: DecisionRequest,
    session: DecisionSession,
    decision: ApprovalDecision,
  ): Promise<DecisionResult> {
    if (request.status !== "awaiting_approval") return refuse("already_resolved", `This request is already ${request.status}.`);
    const expiresAt = request.approvalExpiresAt ?? new Date(request.createdAt.getTime() + ports.ttlMs);
    if (expiresAt.getTime() <= ports.now()) {
      await ports.markExpired(request.requestId);
      return refuse("expired", "The approval window for this request has closed.");
    }
    const consoleToken = `console:${request.requestId}:${decision}`;
    const result = await transition(
      request,
      session,
      decision,
      ports.hashToken(consoleToken),
      request.argumentsHash,
      "system",
      expiresAt,
    );
    if (!result.ok) {
      if (result.statusCode === 410) return refuse("expired", "The approval window for this request has closed.");
      if (result.statusCode === 403) return refuse("wrong_recipient", result.error);
      return refuse("already_resolved", result.error);
    }
    return {
      ok: true,
      view: fallbackView(request, result.data.status, decision, expiresAt),
      status: result.data.status,
      ...(result.data.result !== undefined ? { result: result.data.result } : {}),
    };
  }

  return async function decide(input: {
    requestId: string;
    rawToken?: string | null;
    inApp?: boolean;
    decision: unknown;
  }): Promise<DecisionResult> {
    const session = await ports.session().catch(() => null);
    if (!session) return refuse("unauthenticated", "Sign in to the workspace to confirm this approval.");

    if (!ports.isConfigured()) {
      return refuse("not_configured", "No approval recipient is configured (TOOL_APPROVER_EMAILS), so approvals are disabled.");
    }

    const request = await ports.loadRequest(input.requestId).catch(() => null);
    if (!request) return refuse("not_found", "That tool request was not found.");

    if (input.decision !== "approved" && input.decision !== "rejected") {
      return refuse("malformed", "Choose approve or reject.");
    }
    const expectedDecision = input.decision;
    if (input.inApp) return decideInApp(request, session, expectedDecision);

    const rawToken = typeof input.rawToken === "string" ? input.rawToken : "";
    const verification = ports.verifyToken(rawToken);
    if (!verification.ok) {
      if (verification.error === "expired") {
        await ports.markExpired(request.requestId);
        return refuse("expired", "That approval link has expired. Ask the bot to request the change again.");
      }
      return refuse(
        verification.error === "disabled" ? "not_configured" : verification.error,
        verification.detail,
      );
    }
    const claims = verification.claims;
    if (claims.requestId !== request.requestId.toLowerCase()) {
      return refuse("forged", "That approval link belongs to a different request.");
    }
    if (claims.toolVersion !== request.toolVersion || claims.argumentsHash !== request.argumentsHash) {
      return refuse("changed", "This request changed after the link was sent, so it must be requested again.");
    }
    if (claims.decision !== expectedDecision) {
      return refuse("forged", "That approval link is for a different decision.");
    }
    if (!ports.matchesApprover(session, claims.audience)) {
      return refuse("wrong_recipient", "This approval link was not issued to this workspace account.");
    }

    const storedHash = expectedDecision === "approved" ? request.approvalTokenHash : request.approvalRejectTokenHash;
    if (!storedHash || storedHash !== ports.hashToken(rawToken)) {
      return refuse("forged", "That approval link does not match the challenge issued for this request.");
    }
    if (request.status !== "awaiting_approval") {
      return refuse("already_resolved", `This request is already ${request.status}.`);
    }
    const expiresAt = request.approvalExpiresAt ?? new Date(request.createdAt.getTime() + ports.ttlMs);
    if (expiresAt.getTime() <= ports.now()) {
      await ports.markExpired(request.requestId);
      return refuse("expired", "The approval window for this request has closed.");
    }

    const result = await transition(
      request,
      session,
      expectedDecision,
      ports.hashToken(rawToken),
      claims.argumentsHash,
      "email",
      expiresAt,
    );
    if (!result.ok) return transitionRefusal(result);
    const view = await ports.readView(request.requestId, rawToken);
    return {
      ok: true,
      view: view.ok ? view.view : fallbackView(request, result.data.status, expectedDecision, expiresAt),
      status: result.data.status,
      ...(result.data.result !== undefined ? { result: result.data.result } : {}),
    };
  };
}
