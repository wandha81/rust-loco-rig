import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import type { ProjectStatusRequestDTO } from "../domain/project-dto";
import { defineAction } from "@/platform/actions/define-action";
import { requestProjectStatusUpdate, type StatusRequestDeps } from "../application/status-request";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.status-request");
const input = z.preprocess((raw: unknown) => {
  const value = raw as { projectId?: unknown; targetId?: unknown; note?: unknown } | null | undefined;
  return {
    projectId: Number(value?.projectId),
    targetId: Number(value?.targetId),
    note: typeof value?.note === "string" ? value.note.trim().slice(0, 500) : "",
  };
}, z.object({
  projectId: z.number().int(),
  targetId: z.number().int(),
  note: z.string(),
}));

export function statusRequestHandler(access: typeof staffAccess, deps: StatusRequestDeps) {
  return defineAction({
    access,
    input,
    invalid: "Choose who should update the status.",
    run: ({ projectId, targetId, note }) => requestProjectStatusUpdate(projectId, targetId, note, deps),
    revalidate: [["/dashboard"], ["/notifications"]],
    unexpected(error) {
      log.error("requestprojectstatusupdate_failed", { error: error });
      return { ok: false, error: "The status request could not be saved. Please try again." };
    },
  }) as (raw: unknown) => Promise<import("@/shared/result").ActionResult<ProjectStatusRequestDTO>>;
}
