import { createHash } from "node:crypto";
import type { ToolErrorCategory, ToolRequestStatus, ToolSource } from "@/shared/tooling";
import type {
  ProjectGetInput, ProjectsListInput, RimoraProjectArchiveInput, RimoraProjectCreateInput,
  RimoraProjectCreateResult, RimoraProjectMemberInput, RimoraProjectUpdateInput,
  StatusRequestInput, TaskCreateInput, TaskUpdateInput, TasksListInput,
  ToolProjectDTO, ToolTaskDTO,
} from "@/features/projects";
import type { ContextCreateInput, ContextUpdateInput, SharedContextUpdateInput, SkillCreateInput, SkillUpdateInput } from "@/features/knowledge";
import type { AgentCreateInput, AgentUpdateInput } from "@/features/agents";
import type { ConfigUpdateInput, DepartmentDTO, VisitorManageInput } from "@/features/workspace";
import type { BudgetSetInput, FinanceEntryAddInput } from "@/features/finance";
import type { MeetingConveneInput } from "@/features/meetings";
import type { DiscussionKind, Rank } from "@/shared/rank";
import type { JsonSchema } from "@/shared/model";
import type { ToolApproval, ToolRisk } from "@/shared/tooling";

export type { JsonSchema };
export type { ToolApproval, ToolErrorCategory, ToolRequestStatus, ToolRisk, ToolSource } from "@/shared/tooling";

export const TOOL_SOURCES = ["ai", "mcp", "email", "telegram", "system"] as const satisfies readonly ToolSource[];

export const TOOL_REQUEST_STATUSES = [
  "received",
  "awaiting_approval",
  "approved",
  "running",
  "succeeded",
  "failed",
  "denied",
  "rejected",
  "expired",
] as const satisfies readonly ToolRequestStatus[];

export { TOOL_TERMINAL_STATUSES } from "@/shared/tooling";


/**
 * Project phase-write port (WP3 cross-layer contract).
 *
 * The `db.phases.update` tool previously imported the projects persistence
 * writer directly, which the architecture rules forbid (`ai-public-use-cases`:
 * AI adapters reach features only through their public barrel, and the
 * projects barrel is client-imported so it cannot bind infrastructure).
 * The port is therefore declared here, in the consuming layer's contract,
 * and bound by the orchestrator composition root from the owning feature's
 * infrastructure. Structural typing keeps it compatible with the projects
 * writer's own input/result shapes.
 */
export interface ToolPhaseWriteInput {
  projectId: number;
  phase: string;
  status: string;
  actorId: number | null;
  actorName: string;
  gate?:
    | { kind: "staff-session"; userId: number; agentId: number; username: string; actingRole: "manager" | "cto" }
    | { kind: "approved-tool"; requestId: string; agentId: number };
}

export interface ToolPhaseWriteResult {
  id: number;
  projectId: number;
  phase: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export type ToolPhaseWrite = (input: ToolPhaseWriteInput) => Promise<ToolPhaseWriteResult>;

/**
 * Projects-owned operations behind the tool-execution port (WP3 slices 3d/3e/3m).
 * Implementations live in `features/projects/infrastructure`; adapters never import them.
 */
export interface ProjectToolServices {
  prepareCreate(input: RimoraProjectCreateInput, principal: ToolAuthorizationPrincipal): Promise<RimoraProjectCreateResult>;
  update(input: RimoraProjectUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; code: string; name: string; managementStyle: string }>;
  archive(input: RimoraProjectArchiveInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; archived: boolean }>;
  assignMember(input: RimoraProjectMemberInput, principal: ToolAuthorizationPrincipal): Promise<{ projectId: number; agentId: number; load: number }>;
  removeMember(input: RimoraProjectMemberInput, principal: ToolAuthorizationPrincipal): Promise<{ projectId: number; agentId: number; removed: boolean }>;
  requestStatus(input: StatusRequestInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; projectId: number; status: string }>;
  deleteTask(input: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; projectId: number; deleted: true }>;
  recordSprint(input: { projectId: number }, principal: ToolAuthorizationPrincipal): Promise<{ projectId: number; sprintNumber: number; committedPoints: number; donePoints: number; remainingPoints: number }>;
  // Database-tool family (WP3 slice 3e): reads carry no principal; task writes guard internally.
  listProjects(input: ProjectsListInput): Promise<ToolProjectDTO[]>;
  getProject(input: ProjectGetInput): Promise<ToolProjectDTO | null>;
  listTasks(input: TasksListInput): Promise<ToolTaskDTO[]>;
  createTask(input: TaskCreateInput, principal: ToolAuthorizationPrincipal): Promise<ToolTaskDTO>;
  updateTask(input: TaskUpdateInput, principal: ToolAuthorizationPrincipal): Promise<ToolTaskDTO>;
  // Delivery-read family (WP3 slice 3m): reads carry no principal.
  readPhases(input: { projectId: number }): Promise<{ projectId: number; leadId: number | null; memberIds: number[]; phases: Array<{ phase: string; position: number; status: string; ownerId: number | null; startedAt: string | null; completedAt: string | null }> }>;
  listReports(input: { projectId: number; limit: number; offset: number }): Promise<Array<{ id: number; projectId: number; phase: string; kind: string; summary: string; source: string; sourceLabel: string; createdAt: string }>>;
}

/**
 * Knowledge-owned context operations behind the tool-execution port (WP3
 * slice 3f). Implementations live in `features/knowledge/infrastructure`;
 * the orchestrator composition root binds them.
 */
export interface ContextToolServices {
  list(input: { limit: number; offset: number }, principal: ToolAuthorizationPrincipal): Promise<{
    sharedContext: { notes: string; includeProjects: boolean; includeActivity: boolean; includeMeetings: boolean; updatedAt: string | null };
    documents: Array<{ id: number; title: string; audience: string; authorName: string; body: string; updatedAt: string }>;
  }>;
  create(input: ContextCreateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; title: string; audience: Rank }>;
  update(input: ContextUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; title: string; audience: Rank }>;
  delete(input: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; deleted: true }>;
  updateShared(input: SharedContextUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{
    notesLength: number; includeProjects: boolean; includeActivity: boolean; includeMeetings: boolean; updatedAt: string;
  }>;
}

/**
 * Knowledge-owned skill catalogue operations behind the tool-execution port
 * (WP3 slice 3g). `list` carries no principal (legacy posture: capability
 * flag only); mutations and activation guard internally.
 */
export interface SkillToolServices {
  list(input: { limit: number; offset: number }): Promise<Array<{
    id: number; name: string; category: string; definition: string; slug: string | null; agentCount: number;
  }>>;
  create(input: SkillCreateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; name: string; category: string; definition: string }>;
  update(input: SkillUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; name: string; category: string; definition: string }>;
  delete(input: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; deleted: true }>;
  activate(input: { slug: string }, principal: ToolAuthorizationPrincipal): Promise<{
    slug: string; name: string; description: string; category: string; playbookMarkdown: string;
    resources: Array<{ path: string; kind: string; byteLength: number }>;
  }>;
}

/**
 * Agents-owned roster operations behind the tool-execution port (WP3 slice
 * 3h). `list` carries no principal (legacy posture: capability flag only);
 * mutations guard internally.
 */
export interface AgentToolServices {
  list(input: { department?: string; limit: number; offset: number }): Promise<Array<{
    id: number; name: string; title: string; tier: string; rank: string;
    department: string; room: string; isOwner: boolean; skillIds: number[];
  }>>;
  create(input: AgentCreateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; name: string; rank: Rank; room: string }>;
  update(input: AgentUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; name: string; rank: string }>;
  remove(input: { id: number }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; retired: true }>;
}

/**
 * Workspace-owned configuration operations behind the tool-execution port
 * (WP3 slice 3i). `get` carries no principal (legacy posture: capability
 * flag only); `update` guards internally.
 */
export interface ConfigToolServices {
  get(): Promise<{
    masterPrompt: string;
    projectPolicy: { maxProjectsPerStaff: number };
    departments: DepartmentDTO[];
    defaultUserAgent: string;
    dressCodeDays: Array<{ date: string; label: string; style: string }>;
  }>;
  update(input: ConfigUpdateInput, principal: ToolAuthorizationPrincipal): Promise<{ updatedKeys: string[] }>;
}

/**
 * Finance-owned ledger operations behind the tool-execution port (WP3 slice
 * 3j). All three operations guard internally with the server-resolved
 * principal; persistence goes through the finance application's own ports.
 */
export interface FinanceToolServices {
  readSummary(input: { projectId?: number }, principal: ToolAuthorizationPrincipal): Promise<{
    currency: string;
    budgets: Array<{ projectId: number; budgetMinor: number; ratePerPointMinor: number; note: string }>;
    costEntries: Array<{ id: number; projectId: number; category: string; description: string; amountMinor: number; incurredOn: string }>;
    revenueEntries: Array<{ id: number; projectId: number; stream: string; description: string; amountMinor: number; recognisedOn: string }>;
  }>;
  setBudget(input: BudgetSetInput, principal: ToolAuthorizationPrincipal): Promise<{ projectId: number; budgetMinor: number; ratePerPointMinor: number; currency: string }>;
  addEntry(input: FinanceEntryAddInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; kind: "cost" | "revenue"; projectId: number; amountMinor: number }>;
}

/**
 * Meetings-owned meeting operations behind the tool-execution port (WP3
 * slice 3k). `list` carries no principal (legacy posture); `convene`
 * guards internally through the hierarchy invite rules.
 */
export interface MeetingToolServices {
  list(input: { limit: number; offset: number }): Promise<Array<{
    id: number; kind: string; place: string; topic: string; callerId: number;
    callerName: string; participantIds: number[]; agenda: string; createdAt: string;
  }>>;
  convene(input: MeetingConveneInput, principal: ToolAuthorizationPrincipal): Promise<{
    id: number; kind: DiscussionKind; topic: string; place: string; participantIds: number[];
  }>;
}

/**
 * Notifications-owned inbox operations behind the tool-execution port (WP3
 * slice 3l). Both operations are principal-scoped (the actor's own inbox)
 * and guard internally.
 */
export interface NotificationToolServices {
  list(input: { unreadOnly: boolean; limit: number }, principal: ToolAuthorizationPrincipal): Promise<Array<{
    id: number; category: string; title: string; body: string; projectId: number | null;
    readAt: string | null; createdAt: string;
  }>>;
  acknowledge(input: { id: number; dismiss: boolean }, principal: ToolAuthorizationPrincipal): Promise<{ id: number; read: true; dismissed: boolean }>;
}

/**
 * Workspace-owned visitor operations behind the tool-execution port (WP3
 * slice 3l). `list` carries no principal (legacy posture: capability flag
 * only); `manage` guards internally and defaults the host to the actor.
 */
export interface VisitorToolServices {
  list(input: { activeOnly: boolean; limit: number }): Promise<Array<{
    id: number; fullName: string; company: string; purpose: string; hostId: number | null;
    badgeCode: string; checkedInAt: string; checkedOutAt: string | null;
  }>>;
  manage(input: VisitorManageInput, principal: ToolAuthorizationPrincipal): Promise<{ id: number; action: string; badgeCode?: string }>;
}

/**
 * Delegation-owned workflow catalogue read (WP3 slice 3m). No principal;
 * execution-profile notes mirror the delegation runtime selection rules.
 */
export interface DelegationToolServices {
  listWorkflows(): Promise<Array<{ id: number; slug: string | null; name: string; description: string; category: string;
    isTemplate: boolean; nodeCount: number; nodeKinds: string[]; execution: string }>>;
}

/** Bound product services for tool execution; populated by the orchestrator composition root. */
export interface ToolExecutionServices {
  writePhase: ToolPhaseWrite;
  projects: ProjectToolServices;
  contexts: ContextToolServices;
  skills: SkillToolServices;
  agents: AgentToolServices;
  config: ConfigToolServices;
  finance: FinanceToolServices;
  meetings: MeetingToolServices;
  notifications: NotificationToolServices;
  visitors: VisitorToolServices;
  delegations: DelegationToolServices;
}

export interface ToolExecutionContext {
  principal: { agentId: number | null; source: ToolSource };
  requestId: string;
  correlationId: string;
  /** Absolute, server-configured root; it never comes from tool arguments. */
  toolRoot: string;
  /** Set by the orchestrator when the per-tool execution budget expires. */
  signal?: AbortSignal;
  /**
   * Composition-bound product services. Absent only when a caller executes a
   * tool outside the orchestrator; tools that need a service fail closed.
   */
  services?: ToolExecutionServices;
}

/** The identity an authorization predicate may inspect. It is always server-resolved. */
export interface ToolAuthorizationPrincipal {
  agentId: number | null;
  source: ToolSource;
}

/** A bounded, user-readable verdict. A refusal reason never carries a value from the request. */
export type ToolAuthorizationVerdict = { ok: true } | { ok: false; reason: string };

export interface RegisteredTool<Args, Result> {
  name: string;
  version: number;
  description: string;
  inputJsonSchema: JsonSchema;
  parseInput(value: unknown): Args;
  capability: string;
  risk: ToolRisk;
  approval: ToolApproval;
  timeoutMs: number;
  maxResultBytes: number;
  execute(args: Args, context: ToolExecutionContext): Promise<Result>;
  /**
   * Optional, read-only authorization predicate, checked twice: before a request may enter the
   * human approval queue and again immediately before execution.
   *
   * `args === undefined` means *principal-level precheck only* (is this bot ever allowed to ask
   * for this tool at all?) and is what advertisement uses. A concrete argument object adds the
   * row-level checks: project participation, rank and assignee. It reads, never writes.
   */
  authorize?(args: unknown, principal: ToolAuthorizationPrincipal): Promise<ToolAuthorizationVerdict>;
}

/** Type-erased form used only by the static registry and dispatcher. */
export interface RegisteredToolEntry extends Omit<RegisteredTool<unknown, unknown>, "execute"> {
  execute(args: unknown, context: ToolExecutionContext): Promise<unknown>;
}

export const MAX_ARGUMENTS_BYTES = 100_000;

export class InvalidToolArgumentError extends Error {
  constructor(detail: string) {
    super(`Invalid argument: ${detail}`);
    this.name = "InvalidToolArgumentError";
  }
}

function assertJsonValue(value: unknown, ancestors: Set<object>): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new InvalidToolArgumentError("numbers must be finite");
    return;
  }
  if (typeof value !== "object") throw new InvalidToolArgumentError("expected JSON-compatible values");
  if (ancestors.has(value)) throw new InvalidToolArgumentError("cyclic values are not allowed");
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (const item of value) assertJsonValue(item, ancestors);
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new InvalidToolArgumentError("expected a plain JSON object");
    }
    for (const [key, item] of Object.entries(value)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        throw new InvalidToolArgumentError("reserved object keys are not allowed");
      }
      if (item === undefined) throw new InvalidToolArgumentError("undefined values are not allowed");
      assertJsonValue(item, ancestors);
    }
  }
  ancestors.delete(value);
}

/** Validate JSON-serialisability and the hard request-byte budget before tool-specific parsing. */
export function assertArgumentBudget(value: unknown): void {
  try {
    assertJsonValue(value, new Set<object>());
    const json = JSON.stringify(value);
    if (typeof json !== "string") throw new InvalidToolArgumentError("expected a JSON value");
    if (Buffer.byteLength(json, "utf8") > MAX_ARGUMENTS_BYTES) {
      throw new InvalidToolArgumentError(`payload exceeds ${MAX_ARGUMENTS_BYTES} bytes`);
    }
  } catch (error) {
    if (error instanceof InvalidToolArgumentError) throw error;
    throw new InvalidToolArgumentError("expected a JSON-compatible value");
  }
}

/** Read a plain input object and reject all unrecognised keys. */
export function argumentObject(value: unknown, allowedKeys: readonly string[]): Record<string, unknown> {
  assertArgumentBudget(value);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidToolArgumentError("expected an object");
  }
  const object = value as Record<string, unknown>;
  const allowed = new Set(allowedKeys);
  const extra = Object.keys(object).find((key) => !allowed.has(key));
  if (extra) throw new InvalidToolArgumentError(`unexpected field ${extra}`);
  return object;
}

/** Stable recursive JSON representation used for SHA-256 request binding. */
export function canonicalJson(value: unknown): string {
  assertArgumentBudget(value);
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort);
    if (item !== null && typeof item === "object") {
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(item).sort()) result[key] = sort((item as Record<string, unknown>)[key]);
      return result;
    }
    return item;
  };
  return JSON.stringify(sort(value));
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Keep the registry generic while giving the orchestrator one type-safe dispatch surface. */
export function eraseRegisteredTool<Args, Result>(tool: RegisteredTool<Args, Result>): RegisteredToolEntry {
  return {
    name: tool.name,
    version: tool.version,
    description: tool.description,
    inputJsonSchema: tool.inputJsonSchema,
    parseInput: (value) => tool.parseInput(value),
    capability: tool.capability,
    risk: tool.risk,
    approval: tool.approval,
    ...(tool.authorize ? { authorize: tool.authorize } : {}),
    timeoutMs: tool.timeoutMs,
    maxResultBytes: tool.maxResultBytes,
    execute: (args, context) => tool.execute(args as Args, context),
  };
}
