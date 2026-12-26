import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { isPhaseStatus, isSdlcPhaseKey } from "@/shared/sdlc";
import type { PhaseStatus, SdlcPhaseKey } from "@/shared/sdlc";
import { setProjectPhaseStatus, type PhaseStatusDeps } from "../application/phase-status";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.phase-status");
const integer = z.number().refine(Number.isInteger);
const input = z.object({
  projectId: integer,
  phase: z.custom<SdlcPhaseKey>(isSdlcPhaseKey),
  status: z.custom<PhaseStatus>(isPhaseStatus),
});

export function phaseStatusHandler(access: typeof staffAccess, deps: PhaseStatusDeps) {
  return defineAction({
    access,
    input,
    invalid: "Unknown project, phase or status.",
    run: ({ projectId, phase, status }, principal) => setProjectPhaseStatus(projectId, phase, status, principal, deps),
    revalidate: [["/dashboard"], ["/notifications"]],
    unexpected(error) {
      log.error("setprojectphasestatus_failed", { error: error });
      return { ok: false, error: "The project status could not be saved. Please try again." };
    },
  });
}
