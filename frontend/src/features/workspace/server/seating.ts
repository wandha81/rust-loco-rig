import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import {
  ASSIGNMENT_ERROR, SLOT_ROOM_ERROR, ReadableError, addWorkstation, removeWorkstation,
  saveOfficeFloorplan, updateOfficeLayout, type Assignment, type SeatingRepository,
} from "../application/seating";
import type { OfficeLayoutConfig } from "../domain/floor-plan";
import { validateOfficeLayout } from "../domain/office-layout";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.workspace.server.seating");
const room = z.string().max(48);
const assignment = z.object({ agentId: z.number().refine(Number.isInteger), room: z.string() });
// Check the limit before walking the list. Do not sort or deduplicate the submitted assignments.
const assignments = z.custom<Assignment[]>(list => Array.isArray(list) && list.length <= 50 &&
  list.every(item => assignment.safeParse(item).success));

const floorPlan = z.transform((input: OfficeLayoutConfig, ctx) => {
  const error = !input || !input.rooms || !Array.isArray(input.objects) || input.objects.length > 100
    ? "The office layout is invalid."
    : validateOfficeLayout(input);
  if (!error) return input;
  ctx.addIssue({ code: "custom", message: error });
  return z.NEVER;
});

function seatingFailure(label: string, fallback: string) {
  return (err: unknown) => {
    if (err instanceof ReadableError) return { ok: false as const, error: err.message };
    log.error("log", { message: label, error: err });
    return { ok: false as const, error: fallback };
  };
}

export function seatingHandlers(access: typeof staffAccess, repo: SeatingRepository) {
  const revalidate = [["/", "layout"], ["/floorplan"], ["/agents"]] as const;
  return {
    updateOfficeLayout: defineAction({
      access, input: assignments, invalid: ASSIGNMENT_ERROR, revalidate: [["/", "layout"]],
      run: input => updateOfficeLayout(input, repo),
      unexpected: seatingFailure("updateOfficeLayout failed", "The office layout could not be saved. Refresh and try again."),
    }),
    addWorkstation: defineAction({
      access, input: room, invalid: SLOT_ROOM_ERROR, revalidate,
      run: key => addWorkstation(key, repo),
      unexpected: seatingFailure("addWorkstation failed", "The workstation could not be added. Please try again."),
    }),
    removeWorkstation: defineAction({
      access, input: room, invalid: SLOT_ROOM_ERROR, revalidate,
      run: key => removeWorkstation(key, repo),
      unexpected: seatingFailure("removeWorkstation failed", "The workstation could not be removed. Please try again."),
    }),
    saveOfficeFloorplan: defineAction({
      access, input: floorPlan, invalid: error => ({ ok: false, error: error.issues[0].message }), revalidate,
      run: input => saveOfficeFloorplan(input, repo),
      // A full save has always logged even the size limit and returned a generic refusal.
      unexpected(err) {
        log.error("saveofficefloorplan_failed", { error: err });
        return { ok: false, error: "The office floor plan could not be saved." };
      },
    }),
  };
}
