"use server";

import { z } from "zod";
import { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import type { ActionResult } from "@/shared/result";
import type { WorkflowDTO } from "../domain/workflow-format";
import {
  WORKFLOW_ID_REFUSAL,
  deleteWorkflowDefinition as removeDefinition,
  importWorkflowDefinition as importDefinition,
  saveWorkflowDefinition as saveDefinition,
} from "../application/definitions";
import { workflowDeps } from "./deps";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.workflows.server.actions");
// The published surfaces never narrowed these inputs; the use cases own the rules.
const saveInput = z.transform((raw: { id: number | null; name: string; description: string; category: string; graph: unknown }) => raw);
const importInput = z.transform((raw: { payload: unknown }) => raw);
const idInput = z.transform((raw: number) => raw);
const runSave = (input: Parameters<typeof saveDefinition>[0]) => saveDefinition<WorkflowDTO, unknown>(input, workflowDeps);

const saveAction = defineAction({
  access: staffAccess,
  input: saveInput,
  invalid: WORKFLOW_ID_REFUSAL,
  run: runSave,
  revalidate: [["/workflow"]],
  unexpected(error) {
    log.error("saveworkflowdefinition_failed", { error: error });
    return { ok: false, error: "The workflow could not be saved. Please try again." };
  },
});

const importAction = defineAction({
  access: staffAccess,
  input: importInput,
  invalid: WORKFLOW_ID_REFUSAL,
  run: (input: { payload: unknown }) => importDefinition<WorkflowDTO, unknown>(input, workflowDeps),
  revalidate: [["/workflow"]],
  unexpected(error) {
    log.error("importworkflowdefinition_failed", { error: error });
    return { ok: false, error: "The workflow file could not be imported. Please try again." };
  },
});

const deleteAction = defineAction({
  access: staffAccess,
  input: idInput,
  invalid: WORKFLOW_ID_REFUSAL,
  run: (id: number) => removeDefinition<WorkflowDTO, unknown>(id, workflowDeps),
  revalidate: [["/workflow"]],
  unexpected(error) {
    log.error("deleteworkflowdefinition_failed", { error: error });
    return { ok: false, error: "The workflow could not be deleted. Please try again." };
  },
});

/** Save (or update) a workflow definition. The graph never executes anything. */
export async function saveWorkflowDefinition(input: {
  id: number | null;
  name: string;
  description: string;
  category: string;
  graph: unknown;
}): Promise<ActionResult<WorkflowDTO>> {
  return saveAction(input);
}

/** Import an exported workflow file as a new definition. */
export async function importWorkflowDefinition(input: { payload: unknown }): Promise<ActionResult<WorkflowDTO>> {
  return importAction(input);
}

/** Remove one definition; seeded templates are refused rather than deleted. */
export async function deleteWorkflowDefinition(id: number): Promise<ActionResult> {
  return deleteAction(id);
}
