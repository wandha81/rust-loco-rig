import "server-only";
import { z } from "zod";
import type { staffAccess } from "@/features/identity";
import { defineAction } from "@/platform/actions/define-action";
import { isManagementStyle, normalizeManagementStyle, type ManagementStyleKey } from "@/shared/management-style";
import { isPriorityLevel } from "@/shared/priority";
import type { CreateProjectInput } from "../domain/creation";
import { createProject, type CreationDeps } from "../application/creation";
import { isProjectKind, type ProjectKind } from "../domain/project-policy";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.projects.server.creation");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PROJECT_CODE_RE = /^[A-Z][A-Z0-9]{1,7}$/;
const text = (max: number) => z.string().catch("").transform((value) => value.trim().slice(0, max));
const date = (message: string) => text(10).refine((value) =>
  DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), message);

// Keep the legacy validation sequence: the date-order check is made with the first seven fields only.
const brief = z.object({
  code: text(8).transform((value) => value.toUpperCase()).refine((value) => PROJECT_CODE_RE.test(value),
    "Use 2–8 letters or digits, starting with a letter (for example HEL)."),
  name: text(80).refine((value) => value.length >= 2, "Give the project a name."),
  summary: text(400).refine((value) => value.length >= 10, "Describe the project in at least 10 characters."),
  priorityLevel: z.custom<number>(isPriorityLevel, "Choose a priority level from 1 to 5."),
  kind: z.custom<ProjectKind>(isProjectKind, "Choose a project or a bug fix / patch."),
  startDate: date("Choose a start date."),
  dueDate: date("Choose a due date."),
}).refine((input) => input.dueDate >= input.startDate, {
  message: "The deadline cannot be before the start date.",
  path: ["dueDate"],
  when: (payload) => payload.issues.length === 0,
});

const opening = z.preprocess((raw: unknown) => {
  const input = raw as CreateProjectInput | null | undefined;
  return {
    brief: {
      code: input?.code,
      name: input?.name,
      summary: input?.summary,
      priorityLevel: Number(input?.priorityLevel),
      kind: input?.kind,
      startDate: input?.startDate,
      dueDate: input?.dueDate,
    },
    standupMin: Number(input?.standupMin),
    leadId: input?.leadId ?? null,
    delegationWorkflowId: input?.delegationWorkflowId ?? null,
    deliveryMode: input?.deliveryMode ?? "NEW",
    managementStyle: input?.managementStyle,
  };
}, z.object({
  brief,
  standupMin: z.custom<number>((value) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1439,
    "Choose a stand-up time."),
  leadId: z.custom<number>((value) => typeof value === "number" && Number.isInteger(value), "Choose a lead from the roster.").nullable(),
  delegationWorkflowId: z.custom<number>((value) => typeof value === "number" && Number.isInteger(value) && value > 0,
    "Choose a valid delegation workflow.").nullable(),
  deliveryMode: z.enum(["NEW", "ENHANCEMENT", "BUG_FIX"]),
  managementStyle: z.custom<ManagementStyleKey>(isManagementStyle, "Choose one of the five management styles.")
    .transform(normalizeManagementStyle),
}).transform(({ brief: fields, ...other }) => ({ ...fields, ...other })));

export function creationHandler(access: typeof staffAccess, deps: CreationDeps) {
  return defineAction({
    access,
    input: opening,
    invalid({ issues }) {
      const fields = Object.fromEntries(issues.map((issue) => [String(issue.path.at(-1)), issue.message]));
      return { ok: false, error: "Check the highlighted fields.", fields };
    },
    run: (input) => createProject(input, deps),
    revalidate: (result) => result.queued
      ? [["/dashboard"], ["/management"], ["/delegations"], ["/", "layout"]]
      : [["/dashboard"], ["/management"], ["/", "layout"]],
    present: ({ id }) => ({ id }),
    unexpected(error) {
      log.error("createproject_failed", { error: error });
      return { ok: false, error: "The project could not be created. Please try again." };
    },
  });
}
