import { z } from "zod";
import { PROJECT_KINDS, isPriorityLevel } from "@/features/projects";
import { MANAGEMENT_STYLES, type ManagementStyleKey } from "@/shared/management-style";;
import { PROJECT_CREATE_FIELDS, managementStyleFromChat, missingFieldLabels, missingProjectCreateFields, projectCreateRequiredFields, projectKindFromChat } from "@/features/projects";
import type { ProjectKind } from "@/features/projects";
import { argumentObject, InvalidToolArgumentError, type JsonSchema } from "@/ai/tools/contracts";
import { parsePositiveInt, parseOptionalInt, parseText, parseDate } from "./input-utils";

const PROJECT_CODE_RE = /^[A-Z][A-Z0-9]{1,7}$/;

import type { RimoraProjectCreateInput } from "@/features/projects";
import { envSnapshot } from "@/platform/config/env";
export type { RimoraProjectCreateInput } from "@/features/projects";

function parseRimoraProjectCreate(value: unknown): RimoraProjectCreateInput {
  const input = argumentObject(value, [...PROJECT_CREATE_FIELDS]);
  // Tolerate absent, null and empty values so the parser is idempotent: the orchestrator
  // re-parses the normalised output on the authorization pass.
  const text = (key: string) => {
    const raw = input[key];
    return raw === undefined || raw === null || String(raw).trim() === "" ? undefined : raw;
  };
  const partial: Record<string, unknown> = {};
  const codeRaw = text("code");
  if (codeRaw !== undefined) {
    const code = parseText(codeRaw, "code", 2, 8).toUpperCase();
    if (!PROJECT_CODE_RE.test(code)) {
      throw new InvalidToolArgumentError("code must be 2-8 letters or digits starting with a letter");
    }
    partial.code = code;
  }
  const name = text("name");
  if (name !== undefined) partial.name = parseText(name, "name", 2, 80);
  const summary = text("summary");
  if (summary !== undefined) partial.summary = parseText(summary, "summary", 10, 400);
  const priorityRaw = text("priorityLevel");
  if (priorityRaw !== undefined) {
    const priorityLevel = parsePositiveInt(priorityRaw, "priorityLevel");
    if (!isPriorityLevel(priorityLevel)) throw new InvalidToolArgumentError("priorityLevel must be 1-5");
    partial.priorityLevel = priorityLevel;
  }
  const kindRaw = text("kind");
  if (kindRaw !== undefined) {
    const kind = projectKindFromChat(kindRaw);
    if (!kind) throw new InvalidToolArgumentError("kind must be feature (epic/story) or bugfix (bug/hotfix)");
    partial.kind = kind;
  }
  const startDateRaw = text("startDate");
  if (startDateRaw !== undefined) partial.startDate = parseDate(startDateRaw, "startDate");
  const dueDateRaw = text("dueDate");
  if (dueDateRaw !== undefined) partial.dueDate = parseDate(dueDateRaw, "dueDate");
  if (partial.startDate !== undefined && partial.dueDate !== undefined && String(partial.dueDate) < String(partial.startDate)) {
    throw new InvalidToolArgumentError("dueDate cannot be before startDate");
  }
  const standupRaw = text("standupMin");
  if (standupRaw !== undefined) partial.standupMin = parseOptionalInt(standupRaw, "standupMin", 0, 1439);
  const leadRaw = text("lead");
  if (leadRaw !== undefined) partial.lead = parseText(leadRaw, "lead", 1, 80);
  const leadIdRaw = text("leadId");
  if (leadIdRaw !== undefined) partial.leadId = parseOptionalInt(leadIdRaw, "leadId", 1, 1_000_000);
  const styleRaw = text("managementStyle");
  if (styleRaw !== undefined) {
    const style = managementStyleFromChat(styleRaw);
    if (!style) {
      throw new InvalidToolArgumentError(
        `managementStyle (delivery type) must be one of ${MANAGEMENT_STYLES.join(", ")} (aliases: scrum, lean, pmbok)`,
      );
    }
    partial.managementStyle = style;
  }
  const workflowRaw = text("delegationWorkflowId");
  if (workflowRaw !== undefined) partial.delegationWorkflowId = parseOptionalInt(workflowRaw, "delegationWorkflowId", 1, 1_000_000);

  const missing = missingProjectCreateFields(partial, projectCreateRequiredFields(envSnapshot()));
  if (missing.length) {
    throw new InvalidToolArgumentError(
      `Collect the missing mandatory fields before offering the create-project link: ${missingFieldLabels(missing).join(", ")}. ` +
        "(The mandatory set is deployment-configured via RIMORA_PROJECT_CREATE_REQUIRED.)",
    );
  }
  return {
    code: (partial.code ?? null) as string | null,
    name: (partial.name ?? null) as string | null,
    summary: (partial.summary ?? null) as string | null,
    priorityLevel: (partial.priorityLevel ?? 3) as number,
    kind: (partial.kind ?? "feature") as ProjectKind,
    startDate: (partial.startDate ?? null) as string | null,
    dueDate: (partial.dueDate ?? null) as string | null,
    standupMin: (partial.standupMin ?? 570) as number,
    lead: (partial.lead ?? null) as string | null,
    leadId: (partial.leadId ?? null) as number | null,
    managementStyle: (partial.managementStyle ?? "agile") as ManagementStyleKey,
    delegationWorkflowId: (partial.delegationWorkflowId ?? null) as number | null,
  };
}

export const rimoraProjectCreateInput = z.preprocess(parseRimoraProjectCreate, z.strictObject({
  code: z.string().min(2).max(8).nullable().describe("Proposed uppercase project code (2-8 chars, e.g. KIR); the user can change it in the form."),
  name: z.string().min(2).max(80).nullable().describe("Project name."),
  summary: z.string().min(10).max(400).nullable().describe("One or two sentences on the outcome the project delivers."),
  priorityLevel: z.number().int().min(1).max(5).describe("1=Critical, 2=High (CTO/CEO only), 3-5=Standard/Low/Backlog."),
  kind: z.enum([...PROJECT_KINDS, "epic", "story", "bug", "hotfix"]).describe("feature (epic/story) or bugfix (bug/hotfix)."),
  startDate: z.string().nullable().describe("Proposed start date, YYYY-MM-DD."),
  dueDate: z.string().nullable().describe("Proposed due date, YYYY-MM-DD."),
  standupMin: z.number().int().min(0).max(1439).describe("Proposed daily stand-up as minutes from midnight (default 570)."),
  lead: z.string().min(1).max(80).nullable().describe("Team lead assignment as the roster display name (or pass leadId instead); resolved to the roster when possible."),
  leadId: z.number().int().min(1).nullable().describe("Team lead assignment as a roster agent id (or pass lead by name instead)."),
  managementStyle: z.enum([...MANAGEMENT_STYLES, "scrum", "lean", "pmbok"]).describe("Delivery type: prince2, waterfall (pmbok), agile (scrum), hybrid or kanban (lean). Fixed on the project once created."),
  delegationWorkflowId: z.number().int().min(1).nullable().describe("Optional /workflow definition id; when omitted, priority level 1 (critical) defaults to the full gated multi-agent IT project assistant and other priorities to the SDLC workflow."),
}).transform((input) => input as RimoraProjectCreateInput));

// Runtime normalization permits nulls; the historical hand-off schema advertises
// only leadId as nullable and uses the configured mandatory fields.
export function projectRimoraProjectCreateWire(schema: JsonSchema): JsonSchema {
  const { type, properties, additionalProperties } = schema;
  for (const key of ["code", "name", "summary", "startDate", "dueDate", "lead", "leadId", "delegationWorkflowId"]) {
    const field = properties![key] as JsonSchema & { anyOf?: JsonSchema[] };
    const value = field.anyOf?.[0] ?? { type: "string" as const };
    if (key === "leadId") value.type = ["integer", "null"];
    properties![key] = { ...value, description: field.description };
  }
  delete properties!.leadId.maximum;
  delete properties!.delegationWorkflowId.maximum;
  return { type, additionalProperties, required: projectCreateRequiredFields(envSnapshot()), properties };
}
