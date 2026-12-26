import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { isManagementStyle } from "@/shared/management-style";;
import type { ManagementStyleKey } from "@/shared/management-style";
import { archiveProject, setProjectManagementStyle, type PortfolioDeps } from "../application/portfolio";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.portfolio");
const integer = z.number().refine(Number.isInteger);
const archive = z.object({ id: integer, restore: z.coerce.boolean() });
const changeStyle = z.object({ projectId: integer, style: z.custom<ManagementStyleKey>(isManagementStyle) });

export function portfolioHandlers(access: typeof staffAccess, deps: PortfolioDeps) {
  return {
    archive: defineAction({
      access, input: archive, invalid: "Unknown project.",
      run: ({ id, restore }) => archiveProject(id, restore, deps), revalidate: [["/dashboard"], ["/", "layout"]],
      unexpected(err) {
        log.error("archiveproject_failed", { error: err });
        return { ok: false, error: "The project could not be updated. Please try again." };
      },
    }),
    style: defineAction({
      access, input: changeStyle, invalid: "Choose one of the five management styles.",
      run: ({ projectId, style }) => setProjectManagementStyle(projectId, style, deps),
      revalidate: ({ changed }) => changed ? [["/dashboard"], ["/management"], ["/", "layout"]] : [],
      present: ({ managementStyle }) => ({ managementStyle }),
      unexpected(err) {
        log.error("setprojectmanagementstyle_failed", { error: err });
        return { ok: false, error: "The delivery style could not be changed. Please try again." };
      },
    }),
  };
}
