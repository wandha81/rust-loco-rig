import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { recordManualSprint, type ManualSprintRecordDeps } from "../application/sprint-record";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.sprint-record");
const input = z.object({ projectId: z.number().int() });

export function manualSprintRecordHandler(access: typeof staffAccess, deps: ManualSprintRecordDeps) {
  return defineAction({
    access,
    input,
    invalid: "Unknown project.",
    run: ({ projectId }) => recordManualSprint(projectId, deps),
    revalidate: [["/", "layout"]],
    unexpected(error) {
      log.error("recordsprint_failed", { error: error });
      return { ok: false, error: "The sprint could not be recorded. Please try again." };
    },
  });
}
