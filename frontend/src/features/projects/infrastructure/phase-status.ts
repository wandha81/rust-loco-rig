import "server-only";
import { writeProjectPhaseStatus } from "./phase-service";
import type { PhaseStatus, SdlcPhaseKey } from "@/shared/sdlc";
import type { PhaseStatusDeps } from "../application/phase-status";

export const phaseStatusRepository: Pick<PhaseStatusDeps, "write"> = {
  write(input) {
    return writeProjectPhaseStatus({
      ...input,
      phase: input.phase as SdlcPhaseKey,
      status: input.status as PhaseStatus,
    });
  },
};
