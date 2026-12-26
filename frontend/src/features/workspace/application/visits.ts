import type { ActionFailure, ActionResult } from "@/shared/result";
import type { VisitorRecord } from "../domain/visitor";

export interface Visit {
  fullName: string;
  company: string;
  purpose: string;
  gender: string;
  hostId: number;
  accessHours: number;
}

interface Credential {
  accessCode: string;
  accessExpiresAt: Date;
}

export interface VisitorRepository {
  activeHost(id: number): Promise<{ id: number } | undefined>;
  credential(hours: number): Credential | null;
  insert(visit: Visit, credential: Credential): Promise<VisitorRecord | undefined>;
  checkOut(id: number): Promise<VisitorRecord | undefined>;
  reissue(id: number, hours: number): Promise<{ ok: true; accessExpiresAt: Date } | { ok: false }>;
}

export const checkInFailed = (): ActionFailure => ({ ok: false, error: "The check-in could not be saved. Please try again." });
export const visitorGone = "That visitor is no longer in the log.";
export const issueFailed = "A pass could not be issued for that visitor.";

export async function checkIn(visit: Visit, repo: VisitorRepository): Promise<ActionResult<VisitorRecord>> {
  const host = await repo.activeHost(visit.hostId);
  if (!host) return { ok: false, error: "That host no longer works here.", fields: { hostId: "Choose another host." } };

  for (let attempt = 0; attempt < 5; attempt++) {
    const credential = repo.credential(visit.accessHours);
    if (!credential) break;
    try {
      const row = await repo.insert({ ...visit, hostId: host.id }, credential);
      if (row) return { ok: true, data: row };
    } catch {
      // Retry only with a fresh cryptographic code; never log the failed insert payload.
    }
  }
  return checkInFailed();
}

export async function checkOut(id: number, repo: VisitorRepository): Promise<ActionResult<VisitorRecord>> {
  const row = await repo.checkOut(id);
  if (!row) return { ok: false, error: visitorGone };
  return { ok: true, data: row };
}

export async function reissuePass(id: number, hours: number, repo: VisitorRepository): Promise<ActionResult<Date>> {
  const result = await repo.reissue(id, hours);
  if (!result.ok) return { ok: false, error: issueFailed };
  return { ok: true, data: result.accessExpiresAt };
}
