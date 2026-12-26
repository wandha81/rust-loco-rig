export const VISIT_PURPOSES = [
  "Meeting",
  "Interview",
  "Vendor or maintenance",
  "Delivery",
  "Office tour",
] as const;

export interface VisitorDTO {
  id: number;
  fullName: string;
  company: string;
  purpose: string;
  gender: string;
  hostId: number | null;
  badgeCode: string;
  checkedInAt: string;
  checkedOutAt: string | null;
}

export type VisitorRecord = Omit<VisitorDTO, "checkedInAt" | "checkedOutAt"> & {
  checkedInAt: Date;
  checkedOutAt: Date | null;
};

/** Explicit projection: never spread a persisted visitor's guest pass into a response. */
export function toVisitor(row: VisitorRecord): VisitorDTO {
  return {
    id: row.id,
    fullName: row.fullName,
    company: row.company,
    purpose: row.purpose,
    gender: row.gender,
    hostId: row.hostId,
    badgeCode: row.badgeCode,
    checkedInAt: row.checkedInAt.toISOString(),
    checkedOutAt: row.checkedOutAt ? row.checkedOutAt.toISOString() : null,
  };
}

/** Server-only front-desk record; access codes are never part of the shared VisitorDTO. */
export interface VisitorLogRecord {
  visitor: VisitorDTO;
  accessCode: string | null;
  accessExpiresAt: Date | null;
  accessExpired: boolean;
}
