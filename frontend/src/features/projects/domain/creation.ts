import { MANAGEMENT_STYLES, isManagementStyle, type ManagementStyleKey } from "@/shared/management-style";
import { isPriorityLevel } from "@/shared/priority";
import { isProjectKind, type ProjectKind } from "./project-policy";

/** Input accepted by the staff-only project creation action. */
export interface CreateProjectInput {
  code: string;
  name: string;
  summary: string;
  priorityLevel: number;
  kind: string;
  startDate: string;
  dueDate: string;
  standupMin: number;
  leadId: number | null;
  /** How delivery is run: prince2 | waterfall | agile | hybrid | kanban. */
  managementStyle: string;
  /** Lifecycle delivery route selected explicitly at project creation. Legacy callers use NEW. */
  deliveryMode?: "NEW" | "ENHANCEMENT" | "BUG_FIX";
  /** Priority-aware default is pinned when omitted. */
  delegationWorkflowId?: number | null;
}

/**
 * The chat → form project-creation hand-off.
 *
 * When a user asks a bot in chat to create a project, the `rimora.projects.create` tool does
 * not insert anything: it normalises the fields the AI gathered and builds a link to
 * `/project/new` pre-populated with them. The user reviews the form, edits whatever they
 * want, and submits (the real creation goes through the `createProject` action with its full
 * validation) — or cancels. Which fields are **mandatory** before the link may be offered is
 * deployment-configured through `RIMORA_PROJECT_CREATE_REQUIRED` (comma-separated field
 * names), so each organisation can require e.g. the project name, delivery type, proposed due
 * date and team lead assignment up front.
 *
 * Everything here is pure and client-safe: no database, no provider, no side effects.
 */

export interface ProjectCreateParams {
  code: string;
  name: string;
  summary: string;
  priorityLevel: number;
  kind: ProjectKind;
  startDate: string;
  dueDate: string;
  standupMin: number;
  /** Team lead as a roster display name (resolved to `leadId` when possible). */
  lead: string;
  leadId: number | null;
  managementStyle: ManagementStyleKey;
  delegationWorkflowId: number | null;
}

/** The prefill shape the create form accepts; anything absent keeps the form default. */
export type ProjectCreateInitial = Partial<{
  code: string;
  name: string;
  summary: string;
  priorityLevel: number;
  kind: ProjectKind;
  managementStyle: ManagementStyleKey;
  startDate: string;
  dueDate: string;
  standup: string;
  lead: string;
  leadId: number;
  delegationWorkflowId: number;
}>;

export const PROJECT_CREATE_FIELDS = [
  "code",
  "name",
  "summary",
  "priorityLevel",
  "kind",
  "startDate",
  "dueDate",
  "standupMin",
  "lead",
  "leadId",
  "managementStyle",
  "delegationWorkflowId",
] as const;

export const PROJECT_CREATE_FIELD_LABELS: Record<(typeof PROJECT_CREATE_FIELDS)[number], string> = {
  code: "project code",
  name: "project name",
  summary: "project summary",
  priorityLevel: "priority level",
  kind: "project kind",
  startDate: "start date",
  dueDate: "proposed due date",
  standupMin: "daily stand-up time",
  lead: "team lead assignment",
  leadId: "team lead assignment",
  managementStyle: "delivery type",
  delegationWorkflowId: "delegation workflow",
};

/**
 * Mandatory fields by default: everything the AI can meaningfully gather in conversation —
 * including the project name, delivery type, proposed due date and team lead assignment —
 * except the stand-up time and delegation workflow, which the form can default.
 */
export const PROJECT_CREATE_DEFAULT_REQUIRED = [
  "code",
  "name",
  "summary",
  "priorityLevel",
  "kind",
  "startDate",
  "dueDate",
  "managementStyle",
  "lead",
] as const;

const FIELD_SET = new Set<string>(PROJECT_CREATE_FIELDS);

export function isProjectCreateField(value: string): value is (typeof PROJECT_CREATE_FIELDS)[number] {
  return FIELD_SET.has(value);
}

/**
 * The deployment-configured mandatory field set
 * (`RIMORA_PROJECT_CREATE_REQUIRED`, comma-separated field names). Unknown names are dropped;
 * an empty or all-unknown list falls back to the defaults. Read at call time so tests and
 * operators can adjust it without a code change.
 */
export function projectCreateRequiredFields(env: Readonly<Record<string, string | undefined>>): string[] {
  const raw = env.RIMORA_PROJECT_CREATE_REQUIRED;
  if (!raw || !raw.trim()) return [...PROJECT_CREATE_DEFAULT_REQUIRED];
  const parsed = [...new Set(raw.split(",").map((part) => part.trim()).filter(isProjectCreateField))];
  return parsed.length ? parsed : [...PROJECT_CREATE_DEFAULT_REQUIRED];
}

/**
 * Fields from `required` that the gathered params do not satisfy. The `lead` / `leadId` pair
 * is interchangeable: either one satisfies a "team lead assignment" requirement.
 */
export function missingProjectCreateFields(
  params: Partial<Record<(typeof PROJECT_CREATE_FIELDS)[number], unknown>>,
  required: string[],
): string[] {
  const missing: string[] = [];
  for (const field of required) {
    if (field === "lead" || field === "leadId") {
      const lead = params.lead ?? params.leadId;
      if (lead === undefined || lead === null || String(lead).trim() === "") missing.push("lead");
      continue;
    }
    const value = (params as Record<string, unknown>)[field];
    if (value === undefined || value === null || String(value).trim() === "") missing.push(field);
  }
  return [...new Set(missing)];
}

export function missingFieldLabels(missing: string[]): string[] {
  return missing.map((field) => PROJECT_CREATE_FIELD_LABELS[field as keyof typeof PROJECT_CREATE_FIELD_LABELS] ?? field);
}

export const minutesToTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function timeToMinutes(value: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isDateValue = (value: unknown): value is string =>
  typeof value === "string" && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** Chat-friendly kind words: epics and stories are features; bugs and hotfixes are patches. */
export function projectKindFromChat(value: unknown): ProjectKind | null {
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  if (isProjectKind(lower)) return lower;
  if (["epic", "story", "feature", "enhancement", "request"].includes(lower)) return "feature";
  if (["bug", "hotfix", "fix", "patch", "incident"].includes(lower)) return "bugfix";
  return null;
}

/** Chat-friendly delivery-type words mapped onto the five management styles. */
export function managementStyleFromChat(value: unknown): ManagementStyleKey | null {
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  if (isManagementStyle(lower)) return lower;
  const aliases: Record<string, ManagementStyleKey> = {
    scrum: "agile",
    agile_scrum: "agile",
    "agile/scrum": "agile",
    pmbok: "waterfall",
    "pmbok/waterfall": "waterfall",
    lean: "kanban",
    "lean/kanban": "kanban",
    prince_ii: "prince2",
  };
  return aliases[lower] ?? null;
}

export const MANAGEMENT_STYLE_HINT = MANAGEMENT_STYLES.join(", ");

/** Build the pre-populated `/project/new` hand-off link from the gathered parameters. */
export function buildProjectCreateLink(
  params: ProjectCreateParams,
  env: Readonly<Record<string, string | undefined>>,
): {
  path: string;
  link: string;
  url: string;
  query: Record<string, string>;
} {
  const query: Record<string, string> = {};
  const put = (key: string, value: unknown) => {
    if (value === undefined || value === null) return;
    const text = String(value).trim();
    if (text !== "") query[key] = text;
  };
  put("code", params.code);
  put("name", params.name);
  put("summary", params.summary);
  put("priorityLevel", params.priorityLevel);
  put("kind", params.kind);
  put("managementStyle", params.managementStyle);
  put("startDate", params.startDate);
  put("dueDate", params.dueDate);
  if (Number.isInteger(params.standupMin) && params.standupMin >= 0 && params.standupMin <= 1439) {
    put("standup", minutesToTime(params.standupMin));
  }
  put("lead", params.lead);
  put("leadId", params.leadId);
  put("delegationWorkflowId", params.delegationWorkflowId);

  const search = new URLSearchParams(query).toString();
  const path = `/project/new${search ? `?${search}` : ""}`;
  const base = (env.RIMORA_PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
  return { path, link: path, url: base ? `${base}${path}` : path, query };
}

const firstString = (value: unknown): string | undefined => {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" && text.trim() !== "" ? text.trim().slice(0, 600) : undefined;
};

/**
 * Sanitize `/project/new` search parameters into form prefill values. Anything malformed is
 * dropped rather than rejected: the page pre-populates best-effort and the form (with the
 * server action behind it) remains the single validator.
 */
export function normalizeProjectCreateQuery(
  query: Record<string, string | string[] | undefined>,
): ProjectCreateInitial {
  const initial: ProjectCreateInitial = {};
  const code = firstString(query.code)?.toUpperCase();
  if (code && /^[A-Za-z][A-Za-z0-9]{1,7}$/.test(code)) initial.code = code;
  const name = firstString(query.name);
  if (name) initial.name = name.slice(0, 80);
  const summary = firstString(query.summary);
  if (summary) initial.summary = summary.slice(0, 400);
  const priority = Number(firstString(query.priorityLevel));
  if (isPriorityLevel(priority)) initial.priorityLevel = priority;
  const kind = projectKindFromChat(firstString(query.kind));
  if (kind) initial.kind = kind;
  const style = managementStyleFromChat(firstString(query.managementStyle));
  if (style) initial.managementStyle = style;
  const startDate = firstString(query.startDate);
  if (isDateValue(startDate)) initial.startDate = startDate;
  const dueDate = firstString(query.dueDate);
  if (isDateValue(dueDate)) initial.dueDate = dueDate;
  const standup = firstString(query.standup);
  if (standup && Number.isInteger(timeToMinutes(standup)) && timeToMinutes(standup) >= 0 && timeToMinutes(standup) <= 1439) {
    initial.standup = standup;
  }
  const lead = firstString(query.lead);
  if (lead) initial.lead = lead.slice(0, 80);
  const leadId = Number(firstString(query.leadId));
  if (Number.isSafeInteger(leadId) && leadId > 0) initial.leadId = leadId;
  const workflowId = Number(firstString(query.delegationWorkflowId));
  if (Number.isSafeInteger(workflowId) && workflowId > 0) initial.delegationWorkflowId = workflowId;
  return initial;
}

/** Resolve a lead display name against a roster (exact match first, then substring). */
export function resolveLeadByName<T extends { id: number; name: string }>(
  roster: readonly T[],
  leadName: string,
): T | null {
  const needle = leadName.trim().toLowerCase();
  if (!needle) return null;
  return (
    roster.find((agent) => agent.name.trim().toLowerCase() === needle) ??
    roster.find((agent) => agent.name.trim().toLowerCase().includes(needle)) ??
    null
  );
}
