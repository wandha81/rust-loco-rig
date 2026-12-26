export interface ApprovalDeliveryRequest {
  requestId: string;
  toolName: string;
  toolVersion: number;
  principalNameSnapshot: string;
  argumentsHash: string;
  createdAt: Date;
}

export interface ApprovalDeliveryResult {
  sent: boolean;
  reason?: string;
  recipients: number;
}

export interface ApprovalDeliveryPorts {
  recipients(): string[];
  sign(input: {
    requestId: string;
    decision: "approved" | "rejected";
    toolVersion: number;
    argumentsHash: string;
    expiresAt: Date;
    approverEmail: string;
  }): string | null;
  hash(token: string): string;
  storeChallenge(input: {
    requestId: string;
    approveHash: string;
    rejectHash: string;
    expiresAt: Date;
  }): Promise<boolean>;
  expire(request: ApprovalDeliveryRequest): Promise<void>;
  emailReady(): boolean;
  sendEmail(input: {
    to: string;
    requestId: string;
    toolName: string;
    toolVersion: number;
    principalName: string;
    summary: string;
    approveLink: string;
    rejectLink: string;
    expiresAt: Date;
  }): Promise<{ ok: boolean; error?: string }>;
  recordDelivery(request: ApprovalDeliveryRequest, recipients: string[], ok: boolean, error?: string): Promise<void>;
  notifyPending(request: ApprovalDeliveryRequest, expiresAt: Date): Promise<void>;
  summary(toolName: string, principalName: string): string;
  approvalUrl(): string;
  ttlMs: number;
  now(): number;
}

function approvalLink(baseUrl: string, requestId: string, token: string): string {
  return `${baseUrl}/tool-approvals/${encodeURIComponent(requestId)}?token=${encodeURIComponent(token)}`;
}

/** Creates and delivers approval capabilities while keeping persistence and providers behind ports. */
export function createApprovalDeliveryUseCase(ports: ApprovalDeliveryPorts) {
  return async function deliver(request: ApprovalDeliveryRequest): Promise<ApprovalDeliveryResult> {
    const recipients = ports.recipients();
    if (!recipients.length) {
      return { sent: false, reason: "No approval recipient is configured (TOOL_APPROVER_EMAILS).", recipients: 0 };
    }
    const expiresAt = new Date(request.createdAt.getTime() + ports.ttlMs);
    if (expiresAt.getTime() <= ports.now()) {
      await ports.expire(request);
      return { sent: false, reason: "The approval window for this request has already expired.", recipients: 0 };
    }

    const tokens = new Map<"approved" | "rejected", { token: string; hash: string }>();
    for (const decision of ["approved", "rejected"] as const) {
      const token = ports.sign({
        requestId: request.requestId,
        decision,
        toolVersion: request.toolVersion,
        argumentsHash: request.argumentsHash,
        expiresAt,
        approverEmail: recipients[0],
      });
      if (!token) {
        return { sent: false, reason: "Approval links are disabled: APPROVAL_TOKEN_SECRET is not configured.", recipients: 0 };
      }
      tokens.set(decision, { token, hash: ports.hash(token) });
    }
    const approve = tokens.get("approved");
    const reject = tokens.get("rejected");
    if (!approve || !reject) return { sent: false, reason: "Approval challenge could not be issued.", recipients: 0 };

    const stored = await ports.storeChallenge({
      requestId: request.requestId,
      approveHash: approve.hash,
      rejectHash: reject.hash,
      expiresAt,
    });
    if (!stored) {
      return { sent: false, reason: "The request was resolved before its approval could be sent.", recipients: 0 };
    }
    if (!ports.emailReady()) {
      const reason = "Email is not configured, so no approval notice was sent.";
      await ports.recordDelivery(request, recipients, false, reason);
      return { sent: false, reason, recipients: 0 };
    }

    let delivered = 0;
    let lastError: string | undefined;
    for (const recipient of recipients) {
      const result = await ports.sendEmail({
        to: recipient,
        requestId: request.requestId,
        toolName: request.toolName,
        toolVersion: request.toolVersion,
        principalName: request.principalNameSnapshot,
        summary: ports.summary(request.toolName, request.principalNameSnapshot),
        approveLink: approvalLink(ports.approvalUrl(), request.requestId, approve.token),
        rejectLink: approvalLink(ports.approvalUrl(), request.requestId, reject.token),
        expiresAt,
      });
      if (result.ok) delivered += 1;
      else lastError = result.error;
    }
    await ports.recordDelivery(request, recipients, delivered > 0, lastError);
    if (!delivered) {
      return { sent: false, reason: lastError ?? "The approval notice could not be delivered.", recipients: recipients.length };
    }
    await ports.notifyPending(request, expiresAt).catch(() => undefined);
    return { sent: true, recipients: delivered };
  };
}
