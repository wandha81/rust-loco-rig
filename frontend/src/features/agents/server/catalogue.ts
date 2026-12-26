import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { addModel, deleteModel, saveModelRequest, type CatalogueRepository } from "../application/catalogue";
import { addition, highlighted, modelDTO, requestEdit, requestPolicy } from "./model-request";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.agents.server.catalogue");
const deletion = z.object({ id: z.number().refine(Number.isInteger), confirm: z.string().trim().catch("") });

export function catalogueHandlers(access: typeof staffAccess, repo: CatalogueRepository) {
  return {
    add: defineAction({
      access, input: addition,
      invalid({ issues }) {
        return { ok: false, error: highlighted, fields: Object.fromEntries(issues.map(issue => [issue.path[0], issue.message])) };
      },
      run: input => addModel(input, repo, requestPolicy), revalidate: [["/", "layout"]], present: modelDTO,
      unexpected(err) {
        log.error("addmodel_failed", { error: err });
        return { ok: false, error: "The model could not be added. Please try again." };
      },
    }),
    remove: defineAction({
      access, input: deletion, invalid: "Unknown model.",
      run: ({ id, confirm }) => deleteModel(id, confirm, repo), revalidate: [["/", "layout"]],
      unexpected(err) {
        log.error("deletemodel_failed", { error: err });
        return { ok: false, error: "The model could not be deleted. Please try again." };
      },
    }),
    edit: defineAction({
      access, input: requestEdit, invalid: error => ({ ok: false, error: error.issues[0].message }),
      run: input => saveModelRequest(input, repo, requestPolicy), revalidate: [["/", "layout"]], present: modelDTO,
      unexpected(err) {
        log.error("savemodelrequest_failed", { error: err });
        return { ok: false, error: "The request settings could not be saved. Please try again." };
      },
    }),
  };
}
