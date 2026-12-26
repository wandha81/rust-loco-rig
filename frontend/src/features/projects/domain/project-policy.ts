/**
 * Who may change what on the project board, and how many projects one bot can carry.
 *
 * Two fixed operator views drive the dashboard: the **CTO** and **IT Management**
 * (Manager, GM and VP). The rules are enforced in the server actions, never only in
 * the UI:
 *
 * - CTO — may add or remove any project, including priority levels 1 and 2, and may
 *   ask IT Management to refresh a project's status. The CTO does not move the SDLC
 *   status itself; that is the management team's job.
 * - IT Management — may add or remove a project whose priority is lower than level 2
 *   (levels 3–5) or one that is a bug fix / patch, assigns the staff on a project,
 *   and updates the SDLC phase status that the CTO asked about.
 *
 * Priority is a 1–5 scale where 1 is the most urgent. Levels 1–2 keep the "high"
 * display label, level 3 is "medium" and levels 4–5 are "low".
 */
import { CTO_PRIORITY_MAX, clampPriorityLevel, priorityLevelLabel } from "@/shared/priority";
import { RANK_META, rankLevel, type Rank } from "@/shared/rank";

/** A project is either delivery work or a bug fix / patch, which management may always handle. */
export type ProjectKind = "feature" | "bugfix";

/** CEO-configured project policy. `maxProjectsPerStaff` is what a manager may assign. */
export interface ProjectPolicyDTO {
  maxProjectsPerStaff: number;
}

export type ActingRole = "cto" | "manager";

export const ACTING_ROLES: ActingRole[] = ["cto", "manager"];

/** Cookie the dashboard stores the operator's chosen view in. */
export const ACTING_ROLE_COOKIE = "rimora-project-role";

export const DEFAULT_ACTING_ROLE: ActingRole = "cto";

export const ACTING_ROLE_LABEL: Record<ActingRole, string> = {
  cto: "CTO",
  manager: "IT Management",
};

export const ACTING_ROLE_DESCRIPTION: Record<ActingRole, string> = {
  cto: "Owns the portfolio: opens and closes any project, including priority levels 1 and 2, and asks management for status updates.",
  manager: "Manager, GM and VP: opens low-priority or bug-fix projects, staffs the team, and updates the SDLC status the CTO asked for.",
};

export const isActingRole = (value: unknown): value is ActingRole =>
  typeof value === "string" && (ACTING_ROLES as string[]).includes(value);

/* ---------- project kind ---------- */

export const PROJECT_KINDS: ProjectKind[] = ["feature", "bugfix"];

export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = {
  feature: "Project",
  bugfix: "Bug fix / patch",
};

export const PROJECT_KIND_HINT: Record<ProjectKind, string> = {
  feature: "New product or delivery work. Priority level 1–2 stays with the CTO.",
  bugfix: "Fixes existing behaviour. Management may always open or close a patch project.",
};

export const isProjectKind = (value: unknown): value is ProjectKind =>
  typeof value === "string" && (PROJECT_KINDS as string[]).includes(value);

/* ---------- permission checks ---------- */

export interface ProjectRuleCheck {
  ok: boolean;
  error?: string;
}

/** The normalized form the active-code uniqueness rule compares (case-insensitive, trimmed). */
export function normalizeProjectCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Whether a persistence failure is the active-code unique index rejecting the write.
 * The database is the backstop for concurrent creation/restoration, where the
 * application precheck cannot see the competing row; callers translate this into
 * the duplicate-code refusal instead of leaking a store error.
 */
export function isActiveProjectCodeConflict(error: unknown): boolean {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth++) {
    messages.push(current.message);
    current = (current as { cause?: unknown }).cause;
  }
  const text = messages.join(" ");
  return /projects_active_code_idx/.test(text) || (/unique/i.test(text) && /code/i.test(text));
}

const allow: ProjectRuleCheck = { ok: true };
const deny = (error: string): ProjectRuleCheck => ({ ok: false, error });

/** Adding or removing a project. */
export function canManageProject(role: ActingRole, project: { priorityLevel: number; kind: ProjectKind }): ProjectRuleCheck {
  if (role === "cto") return allow;
  if (project.kind === "bugfix") return allow;
  if (clampPriorityLevel(project.priorityLevel) > CTO_PRIORITY_MAX) return allow;
  return deny(
    `Priority ${priorityLevelLabel(project.priorityLevel)} projects belong to the CTO. Ask the CTO to open or close this one, or file it as a bug fix or patch.`,
  );
}

/** Moving an SDLC phase on. Only IT Management does this — the CTO files a request instead. */
export function canUpdateProjectStatus(role: ActingRole): ProjectRuleCheck {
  return role === "manager"
    ? allow
    : deny("Only IT Management (Manager and above) updates a project's SDLC status. Ask a manager, or file a status request.");
}

/** Asking IT Management to refresh a project's status. */
export function canRequestStatusUpdate(role: ActingRole): ProjectRuleCheck {
  return role === "cto" ? allow : deny("Only the CTO asks for a status update. Move the phase yourself instead.");
}

/** Staffing a project is a management job. */
export function canAssignStaff(role: ActingRole): ProjectRuleCheck {
  return role === "manager" ? allow : deny("Only IT Management (Manager and above) assigns staff to a project.");
}

/** Pulling verification evidence is a read that writes only evidence rows, so both
 *  the CTO and IT Management may pull. Documented in the action's error text. */
export function canPullVerification(role: ActingRole): ProjectRuleCheck {
  return allow;
}

/* ---------- staffing load ---------- */

export const MIN_PROJECTS_PER_STAFF = 1;
export const MAX_PROJECTS_PER_STAFF = 20;
export const DEFAULT_MAX_PROJECTS_PER_STAFF = 5;

/** How many projects each bot is carrying right now (projects that are not archived). */
export function projectLoadByAgent(
  projects: { leadId: number | null; memberIds: number[]; archivedAt: string | null }[],
): Map<number, number> {
  const load = new Map<number, number>();
  for (const project of projects) {
    if (project.archivedAt) continue;
    const people = new Set<number>();
    if (project.leadId !== null) people.add(project.leadId);
    for (const id of project.memberIds) people.add(id);
    for (const id of people) load.set(id, (load.get(id) ?? 0) + 1);
  }
  return load;
}

/** Bots that may be staffed on a project: everyone except the front-of-house crew. */
export function staffableAgents<T extends { tier: string }>(agents: T[]): T[] {
  return agents.filter((agent) => agent.tier !== "concierge" && agent.tier !== "security");
}

/** Manager and above — the people a CTO status request can be addressed to. */
export function statusRequestTargets<T extends { id: number; name: string; tier: string; rank: Rank }>(
  agents: T[], excludeId: number | null = null,
): T[] {
  return agents
    .filter(
      (agent) =>
        agent.id !== excludeId &&
        agent.tier !== "concierge" &&
        agent.tier !== "security" &&
        rankLevel(agent.rank) <= RANK_META.manager.level,
    )
    .sort((a, b) => rankLevel(a.rank) - rankLevel(b.rank) || a.name.localeCompare(b.name));
}

/**
 * The bot the dashboard speaks as for a role: the sitting CTO for the CTO view, and a
 * manager for IT Management. Optional because a workspace can be configured without one.
 */
export function actingBotFor<T extends { rank: Rank; title: string; department: string }>(role: ActingRole, agents: T[]): T | null {
  if (role === "cto") {
    const cto = agents.find((agent) => agent.rank === "cto");
    if (cto) return cto;
    const cSuiteTech = agents.find((agent) => rankLevel(agent.rank) === 2 && /tech|engineer|data/i.test(`${agent.department} ${agent.title}`));
    return cSuiteTech ?? agents.find((agent) => rankLevel(agent.rank) === 2) ?? null;
  }
  const managers = agents.filter((agent) => agent.rank === "manager");
  const engineering = managers.find((agent) => /engineer/i.test(agent.department));
  return engineering ?? managers[0] ?? agents.find((agent) => agent.rank === "gm") ?? agents.find((agent) => agent.rank === "vp") ?? null;
}

/* ---------- the CEO-configured policy ---------- */

export function validateMaxProjectsPerStaff(value: unknown): { value?: number; error?: string } {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(parsed)) return { error: "Enter a whole number of projects." };
  if (parsed < MIN_PROJECTS_PER_STAFF || parsed > MAX_PROJECTS_PER_STAFF) {
    return { error: `A bot can carry between ${MIN_PROJECTS_PER_STAFF} and ${MAX_PROJECTS_PER_STAFF} projects.` };
  }
  return { value: parsed };
}

/** Reads the stored policy safely, falling back to five projects per bot. */
export function normalizeProjectPolicy(raw: unknown): ProjectPolicyDTO {
  let input: unknown = raw;
  if (typeof raw === "string") {
    try {
      input = JSON.parse(raw);
    } catch {
      input = null;
    }
  }
  const stored = input as { maxProjectsPerStaff?: unknown } | null;
  const parsed = validateMaxProjectsPerStaff(stored?.maxProjectsPerStaff);
  return { maxProjectsPerStaff: parsed.value ?? DEFAULT_MAX_PROJECTS_PER_STAFF };
}

/** Sort helper: most urgent priority and nearest deadline first. */
export function compareProjects<T extends { priorityLevel: number; dueDate: string }>(a: T, b: T): number {
  return a.priorityLevel - b.priorityLevel || a.dueDate.localeCompare(b.dueDate);
}

export const rankName = (rank: Rank): string => RANK_META[rank].label;

/**
 * CTO → IT Management phase handoff copy: what a reader who cannot move the phase
 * is told, and who may act next. The rules are `canUpdateProjectStatus` and
 * `canRequestStatusUpdate` above; this only decides the wording.
 */
export type PhaseHandoff = {
  /** Who the reader has to ask, as product copy names them. */
  ownerLabel: string;
  /** One line stating the rule, safe to render under the phase list. */
  rule: string;
  /** The next step this reader may take, if any. */
  action: "move" | "request" | "none";
  /** Label for the shortcut the panel renders when `action === "request"`. */
  requestLabel: string;
};

/** IT Management's own name for the capability, reused so the copy cannot drift. */
const OWNER_LABEL = "IT Management";

export function phaseHandoff(role: ActingRole): PhaseHandoff {
  if (canUpdateProjectStatus(role).ok) {
    return {
      ownerLabel: OWNER_LABEL,
      rule: `You move the phase status. The CTO asks you for it and the request closes when you move it.`,
      action: "move",
      requestLabel: "",
    };
  }

  if (canRequestStatusUpdate(role).ok) {
    return {
      ownerLabel: OWNER_LABEL,
      rule: `Phase status is moved by ${OWNER_LABEL} (Manager and above), not the CTO. Ask a manager to refresh it — the request stays open until they answer, and closes when the phase moves.`,
      action: "request",
      requestLabel: "Ask IT Management to move this phase",
    };
  }

  return {
    ownerLabel: OWNER_LABEL,
    rule: `Phase status is moved by ${OWNER_LABEL}.`,
    action: "none",
    requestLabel: "",
  };
}
