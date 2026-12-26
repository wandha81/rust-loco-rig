import "server-only";
import { z } from "zod";
import {
  isGuestGender,
  normalizeAccessWindowHours,
  normalizeGuestName,
  type GuestGender,
  type staffAccess,
} from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { checkIn, checkInFailed, checkOut, issueFailed, reissuePass, visitorGone, type VisitorRepository } from "../application/visits";
import { toVisitor, VISIT_PURPOSES } from "../domain/visitor";

export interface CheckInForm {
  fullName: string;
  company: string;
  purpose: string;
  gender?: string;
  accessHours?: number | string;
  hostId: number | null;
}

// Use the original integer domain (not Zod's safe-integer range) and preserve field order.
const integer = z.custom<number>(Number.isInteger);
const hours = z.preprocess((value) => normalizeAccessWindowHours(value), z.number());
const checkInInput = z.preprocess((input: CheckInForm) => ({
  fullName: normalizeGuestName(input.fullName) ?? "",
  company: typeof input.company === "string" ? input.company.trim().slice(0, 80) : "",
  purpose: typeof input.purpose === "string" ? input.purpose.trim().slice(0, 40) : "",
  gender: input.gender === undefined ? "neutral" : input.gender,
  accessHours: input.accessHours,
  hostId: input.hostId,
}), z.object({
  fullName: z.string().min(2, "Tell the guard your full name."),
  company: z.string().max(80),
  purpose: z.enum(VISIT_PURPOSES, { error: "Choose the reason for your visit." }),
  gender: z.custom<GuestGender>(isGuestGender, "Choose feminine, masculine or neutral."),
  accessHours: hours,
  hostId: integer,
}));

const visitorPaths = [["/", "layout"], ["/visitors"]] as const;

export function visitorHandlers(access: typeof staffAccess, repo: VisitorRepository) {
  return {
    checkIn: defineAction({
      access,
      input: checkInInput,
      invalid({ issues }) {
        const fields: Record<string, string> = {};
        for (const issue of issues) {
          const key = String(issue.path[0]);
          if (key === "accessHours") fields.accessHours = "Choose an access window from 1 to 168 hours.";
          else if (key === "hostId") fields.hostId = "Choose who you are here to see.";
          else fields[key] = issue.message;
        }
        return { ok: false, error: "A few details are missing.", fields };
      },
      run: input => checkIn(input, repo),
      revalidate: visitorPaths,
      present: toVisitor,
      // Database errors can contain generated guest codes. Do not log them.
      unexpected: checkInFailed,
    }),
    checkOut: defineAction({
      access,
      input: integer,
      invalid: "Unknown visitor.",
      run: id => checkOut(id, repo),
      revalidate: visitorPaths,
      present: toVisitor,
      unexpected: () => ({ ok: false, error: "The check-out could not be saved. Please try again." }),
    }),
    reissue: defineAction({
      access,
      input: z.object({ visitorId: integer, accessHours: hours }),
      invalid: ({ issues }) => ({ ok: false, error: issues[0].path[0] === "visitorId" ? visitorGone : issueFailed }),
      run: ({ visitorId, accessHours }) => reissuePass(visitorId, accessHours, repo),
      revalidate: [["/visitors"]],
      present: date => ({ accessExpiresAt: date.toISOString() }),
    }),
  };
}
