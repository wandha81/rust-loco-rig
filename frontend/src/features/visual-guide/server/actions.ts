"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import type { SavedMermaidDiagram } from "../domain/diagram-format";
import { DIAGRAM_ID_REFUSAL, deleteDiagram, saveDiagram } from "../application/diagrams";
import { diagramDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.visual-guide.server.actions");
const draftInput = z.transform((raw: { id: number | null; title: unknown; caption: unknown; source: unknown }) => raw);
const idInput = z.transform((raw: number) => raw);

const saveAction = defineAction({
  access: staffAccess,
  input: draftInput,
  invalid: DIAGRAM_ID_REFUSAL,
  run: (input: { id: number | null; title: unknown; caption: unknown; source: unknown }) =>
    saveDiagram<SavedMermaidDiagram>(input, diagramDeps),
  revalidate: [["/visual-guide"]],
  unexpected(error) {
    log.error("savemermaiddiagram_failed", { error: error });
    return { ok: false, error: "The diagram could not be saved. Please try again." };
  },
});

const deleteAction = defineAction({
  access: staffAccess,
  input: idInput,
  invalid: DIAGRAM_ID_REFUSAL,
  run: (id: number) => deleteDiagram(id, diagramDeps),
  revalidate: [["/visual-guide"]],
  unexpected(error) {
    log.error("deletemermaiddiagramaction_failed", { error: error });
    return { ok: false, error: "The diagram could not be deleted. Please try again." };
  },
});

/** Save (or update) a Mermaid source. The server stores validated text; it never renders it. */
export async function saveMermaidDiagram(input: {
  id: number | null;
  title: unknown;
  caption: unknown;
  source: unknown;
}): Promise<ActionResult<SavedMermaidDiagram>> {
  return saveAction(input);
}

/** Remove one saved Mermaid diagram from `/visual-guide`. */
export async function deleteMermaidDiagramAction(id: number): Promise<ActionResult> {
  return deleteAction(id);
}
