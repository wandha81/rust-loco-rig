export interface ExpiredToolApproval {
  requestId: string;
  argumentsHash: string;
  principalNameSnapshot: string;
  expiresAt: Date;
}

export interface ToolApprovalExpiryPorts {
  now(): number;
  expire(input: Omit<ExpiredToolApproval, "expiresAt">, now: Date): Promise<boolean>;
}

/** Deadline policy for lazy expiry; persistence owns the conditional status/event write. */
export function createToolApprovalExpiryUseCase(ports: ToolApprovalExpiryPorts) {
  return async function expireIfDue(request: ExpiredToolApproval): Promise<boolean> {
    const now = ports.now();
    if (request.expiresAt.getTime() > now) return false;
    return ports.expire({
      requestId: request.requestId,
      argumentsHash: request.argumentsHash,
      principalNameSnapshot: request.principalNameSnapshot,
    }, new Date(now));
  };
}

export interface ExpiredExecutionClaim { id: number; claimId: string | null; actorId: number | null; actorName: string }
export interface RemoteExecutionRecoveryPorts<TClaim extends ExpiredExecutionClaim> {
  findExpired(now: Date, limit: number): Promise<TClaim[]>;
  failExpired(claim: TClaim, now: Date): Promise<boolean>;
}

/** Explicit bounded crash recovery. Never schedules itself or redispatches a claimed action. */
export function createRemoteExecutionRecoveryUseCase<TClaim extends ExpiredExecutionClaim>(
  ports: RemoteExecutionRecoveryPorts<TClaim>,
) {
  return async function recover(now = new Date(), limit = 50): Promise<number> {
    const bounded = Math.min(Math.max(limit, 1), 200);
    const stale = await ports.findExpired(now, bounded);
    let reconciled = 0;
    for (const claim of stale) if (await ports.failExpired(claim, now)) reconciled += 1;
    return reconciled;
  };
}
