import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { resolveProjectStatusRequest, type StatusRequestResolutionDeps } from "../application/status-request-resolution";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.status-request-resolution");
const input = z.preprocess((raw: unknown) => {
  const value = raw as { id?: unknown; outcome?: unknown } | null | undefined;
  return { id: value?.id, outcome: value?.outcome === undefined ? "done" : value.outcome };
}, z.object({
  id: z.number().int(),
  outcome: z.enum(["done", "cancelled"]),
}));

export function statusRequestResolutionHandler(access: typeof staffAccess, deps: StatusRequestResolutionDeps) {
  return defineAction({
    access,
    input,
    invalid({ issues }) {
      return issues.some(issue => issue.path[0] === "id")
        ? { ok: false, error: "Unknown request." }
        : { ok: false, error: "Unknown outcome." };
    },
    run: ({ id, outcome }) => resolveProjectStatusRequest(id, outcome, deps),
    revalidate: [["/dashboard"]],
    unexpected(error) {
      log.error("resolveprojectstatusrequest_failed", { error: error });
      return { ok: false, error: "The request could not be closed. Please try again." };
    },
  });
}
