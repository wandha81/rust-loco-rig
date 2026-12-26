import type { WorkflowGraph, WorkflowNode, WorkflowNodeKind } from "./workflow-format";
import { UNIFIED_DELEGATION_OTEL, type WorkflowTemplate } from "./template-unified";

/**
 * Seeded diagram content for `/workflow`.
 *
 * Two definitions document orchestration that already runs in RIMORA (the meeting supervisor
 * graph and the seven-phase SDLC flow). Two more describe LangChain multi-agent patterns that
 * fit the same primitives — bounded fan-out with a reducer, and a routed specialist whose
 * writes stop at the existing human tool-approval gate — so they can be implemented without
 * adding a second executor or bypassing governance. The delegation templates describe the
 * durable project-creation pipeline: the CTO/Lead kickoff used for ordinary projects, and the
 * full gated multi-agent IT project assistant that is the default for **priority level 1**
 * (critical) work — scope/risk triage, an SDLC track split, SDD & threat review with ADR
 * governance, a delegated coding subgraph with its own shell-approval interrupt, a dynamic
 * scope guard, PR sign-off, release evidence packaging and CAB approval.
 */

/** Default delegation workflow for new projects that are not priority level 1. */
export const PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG = "sdlc-seven-phase-workflow";

/**
 * Default delegation workflow for new **priority level 1** (critical) projects: the full
 * multi-agent IT project assistant with four parent HITL gates plus the coding subgraph's
 * shell-approval interrupt.
 */
export const PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG = "project-delegation-priority1";

/** New priority-1 projects default to the gated assistant; everything else uses the SDLC flow. */
export function defaultDelegationWorkflowSlugFor(priorityLevel: number): string {
  return priorityLevel === 1 ? PROJECT_DELEGATION_PRIORITY1_WORKFLOW_SLUG : PROJECT_DELEGATION_DEFAULT_WORKFLOW_SLUG;
}

export type { WorkflowTemplate };

function node(
  id: string,
  label: string,
  kind: WorkflowNodeKind,
  x: number,
  y: number,
  detail?: string,
): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x, y },
    data: { label, kind, ...(detail ? { detail } : {}) },
  };
}

function edge(source: string, target: string, label?: string, animated = false) {
  return {
    id: `${source}--${target}`,
    source,
    target,
    ...(label ? { label } : {}),
    ...(animated ? { animated: true } : {}),
  };
}

const LANGCHAIN_MEETING: WorkflowTemplate = {
  slug: "langchain-meeting-supervisor",
  name: "LangChain Meeting — supervisor + human gate",
  description:
    "The durable meeting supervisor that already runs in RIMORA. A LangGraph StateGraph asks one participant at a time, stops on turn caps, interrupts at finalize, and writes no meetings row until a human approves the draft.",
  category: "LangChain",
  graph: {
    nodes: [
      node("m1", "Convene a meeting", "start", 420, 0, "Caller bot, kind, place, agenda and invitees arrive through the chat or org page."),
      node("m2", "checkInvite authorisation", "decision", 420, 120, "Server re-reads the session, the active owner-CEO and every invitee before anything is queued."),
      node("m3", "meeting_runs row + checkpoint thread", "data", 420, 240, "Status queued; thread_id is the LangGraph checkpoint key."),
      node("m4", "Meeting worker claims the lease", "agent", 420, 360, "A lease bounds one worker; attempts and expiry make a crash recoverable."),
      node("m5", "supervisor_plan", "agent", 420, 480, "Supervisor picks who speaks next. Caps: 12 turns total, 3 per participant, 24 rounds."),
      node("m6", "participant_turn", "agent", 420, 600, "One participant answers with its own identity, model slot, skills and context; localDiscussion is the fallback."),
      node("m7", "Continue the loop?", "decision", 420, 720, "Stops when the supervisor finalizes, a cap is reached, or a model decision is malformed."),
      node("m8", "supervisor_finalize → interrupt()", "human", 420, 840, "LangGraph interrupt stores the draft and subjects; the run becomes awaiting_human."),
      node("m9", "Draft transcript + subjects", "data", 420, 960, "Still not a held meeting. Nothing is visible in the meeting log yet."),
      node("m10", "Human approves or rejects", "human", 420, 1080, "The signed decision is recorded against this run; an expired run refuses."),
      node("m11", "meetings row written", "data", 420, 1200, "Only an approved draft becomes a meeting with its transcript and participants."),
      node("m13", "Bots walk to the meeting room", "agent", 420, 1320, "The live office reflects the meeting that actually exists."),
      node("m14", "Refused: nothing is stored", "end", 60, 120, "An invalid invite, missing owner or failed policy check writes no run."),
      node("m12", "Stopped: rejected or expired", "end", 780, 1080, "No meeting row is created; the draft is retained only as run history."),
    ],
    edges: [
      edge("m1", "m2"),
      edge("m2", "m3", "authorised"),
      edge("m2", "m14", "refused"),
      edge("m3", "m4"),
      edge("m4", "m5"),
      edge("m5", "m6"),
      edge("m6", "m7"),
      edge("m7", "m5", "more turns"),
      edge("m7", "m8", "finalize / cap"),
      edge("m8", "m9"),
      edge("m9", "m10"),
      edge("m10", "m11", "approve"),
      edge("m10", "m12", "reject / expire"),
      edge("m11", "m13"),
    ],
  },
};

const SDLC_WORKFLOW: WorkflowTemplate = {
  slug: "sdlc-seven-phase-workflow",
  name: "SDLC Workflow — seven phases with a human gate",
  description:
    "The lifecycle every RIMORA project shares: seven fixed phases, an advisory DeepAgent review, evidence-bound phase gates and one approved staff decision inside the write transaction. A management style regroups these phases; it never adds or removes one.",
  category: "SDLC",
  graph: {
    nodes: [
      node("s1", "Project created", "start", 420, 0, "Seven phases initialize for every new project, whatever the management style."),
      node("p1", "1 Planning", "agent", 420, 120, "Scope, goals and the first tasks are recorded on the project board."),
      node("p2", "2 Analysis", "agent", 420, 240, "Requirements and constraints are written by the phase owner."),
      node("p3", "3 Design", "agent", 420, 360, "Architecture and interface decisions are captured as report artifacts."),
      node("p4", "4 Coding", "agent", 420, 480, "Implementation tasks move through todo → in progress → review."),
      node("s6", "DeepAgent code/phase review", "agent", 420, 600, "Coordinator + bounded specialists fan out, verify identity from the database, and return advisory findings only."),
      node("p5", "5 Testing", "agent", 420, 720, "Verification evidence and test outcomes are attached to the project."),
      node("g0", "Phase gate enabled?", "decision", 420, 840, "Only the exact flag value true evaluates a gate; otherwise the legacy lifecycle writer is used."),
      node("ev", "Collect bounded evidence", "data", 420, 960, "Artifacts, reports, RASQ links/snapshots/runs, 336-hour freshness and provenance."),
      node("gate", "Gate verdict", "decision", 420, 1080, "Independent reviewer, approved staff decision for the exact phase digest, and every blocking finding covered."),
      node("human", "Approved staff decision", "human", 420, 1200, "A human decision is mandatory. Model reviews stay advisory and can never approve a phase."),
      node("dep", "6 Deployment", "agent", 420, 1320, "The next phase starts inside the same write-serialized transaction."),
      node("maint", "7 Maintenance", "agent", 420, 1440, "Steady-state fixes, patches and follow-up work."),
      node("done", "Project archived / complete", "end", 420, 1560, "History is preserved; nothing is deleted."),
      node("blocked", "Blocked with an explicit reason", "end", 820, 1080, "Missing reviewer separation, decision, evidence or risk acceptance refuses the transition."),
      node("activity", "project_activity + notifications", "data", 80, 1200, "The append-only trail and recipient notifications record what changed."),
    ],
    edges: [
      edge("s1", "p1"),
      edge("p1", "p2"),
      edge("p2", "p3"),
      edge("p3", "p4"),
      edge("p4", "s6"),
      edge("s6", "p5"),
      edge("s6", "gate", "advisory only", true),
      edge("p5", "g0"),
      edge("g0", "dep", "no (legacy)"),
      edge("g0", "ev", "yes"),
      edge("ev", "gate"),
      edge("gate", "blocked", "blocked"),
      edge("gate", "human", "pass"),
      edge("human", "dep"),
      edge("dep", "maint"),
      edge("maint", "done"),
      edge("human", "activity"),
    ],
  },
};

const PARALLEL_BRIEFING: WorkflowTemplate = {
  slug: "parallel-department-briefing",
  name: "Parallel Department Briefing — map, reduce, publish",
  description:
    "New multi-agent orchestration implementable in RIMORA: a coordinator maps one question to several department leads in parallel, a reducer verifies and merges their briefs, and a human approves any publish. Each child is a real roster bot with rank-filtered context and its own model slot.",
  category: "Orchestration",
  graph: {
    nodes: [
      node("b1", "CEO asks for a status brief", "start", 460, 0, "One question such as “where is the portfolio at risk?”"),
      node("b2", "Coordinator plans the map", "agent", 460, 120, "LangGraph conditional edges return Send objects for the chosen departments; no child is invented."),
      node("b3", "Finance lead", "agent", 80, 300, "Reads only the finance context its rank may see; reports budget, spend and forecast as a range."),
      node("b4", "Engineering lead", "agent", 340, 300, "Reports delivery risks and open engineering work from recorded tasks and reports."),
      node("b5", "Delivery lead", "agent", 600, 300, "Reports sprint history, blockers and phase progress."),
      node("b6", "Customer lead", "agent", 860, 300, "Reports onboarding and support themes from the same workspace records."),
      node("b7", "Reducer composes one brief", "agent", 460, 440, "Fan-in deduplicates overlapping points and keeps each source label. Bounded concurrency and a wall-clock cap apply."),
      node("b8", "Verify figures against records", "tool", 460, 560, "Every number is quoted from workspace DTOs; an unavailable figure is stated, never estimated."),
      node("b9", "Human approves publish", "human", 460, 680, "Publishing to shared context is a separate staff action; the brief is advisory until then."),
      node("b10", "Brief shown in chat", "data", 460, 800, "No project, sprint or audit record is mutated by the orchestration."),
      node("b11", "Local assistant fallback", "agent", 1000, 200, "With no provider key or a failed call, the deterministic answer is built from records."),
    ],
    edges: [
      edge("b1", "b2"),
      edge("b2", "b3", "Send"),
      edge("b2", "b4", "Send"),
      edge("b2", "b5", "Send"),
      edge("b2", "b6", "Send"),
      edge("b3", "b7"),
      edge("b4", "b7"),
      edge("b5", "b7"),
      edge("b6", "b7"),
      edge("b7", "b8"),
      edge("b8", "b9"),
      edge("b9", "b10"),
      edge("b2", "b11", "no key / error", true),
      edge("b11", "b10", "records only", true),
    ],
  },
};

const GUARDED_TOOL_SWARM: WorkflowTemplate = {
  slug: "guarded-tool-swarm",
  name: "Guarded Tool Swarm — route, act, human gate",
  description:
    "New multi-agent orchestration implementable in RIMORA: a supervisor routes to one specialist, read tools run inline through the shared orchestrator, and every write becomes an approval request that executes exactly once after a human decision. A reviewer agent summarises the bounded result.",
  category: "Orchestration",
  graph: {
    nodes: [
      node("t1", "User request", "start", 420, 0, "Plain-language work request in chat or from an employee workstation."),
      node("t2", "Supervisor routes to one specialist", "agent", 420, 120, "Routing uses the roster, rank, skills and the static tool registry; no arbitrary agent id comes from the caller."),
      node("t3", "Specialist turn", "agent", 420, 240, "The specialist sees only the tools granted to it and the context its rank may read."),
      node("t4", "Tool risk?", "decision", 420, 360, "Read tools may run in the turn. Every mutation stops for approval."),
      node("t5", "Read executes inline", "tool", 140, 480, "The one orchestrator re-authorises arguments and policy; result is bounded to 50,000 bytes."),
      node("t6", "Write persisted awaiting_approval", "data", 700, 480, "Nothing executes. Arguments are stored as bounded JSON and a signed challenge is issued."),
      node("t7", "Human approval decision", "human", 700, 600, "Email, in-app console or Telegram decision; a GET never changes state."),
      node("t8", "Bearer, audience, hash, policy valid?", "decision", 700, 720, "The orchestrator re-reads the tool, arguments and policy before compare-and-set."),
      node("t9", "Executor runs exactly once", "tool", 700, 840, "Compare-and-set approved → succeeded or failed. A replay is refused."),
      node("t13", "Resume the same turn", "agent", 420, 960, "The result feeds back to the specialist as a normal tool message."),
      node("t10", "Reviewer summarises outcome", "agent", 420, 1080, "A second agent condenses the result without claiming an approval it did not receive."),
      node("t11", "Reply to user", "end", 420, 1200, "The answer names what ran, what is waiting and what was refused."),
      node("t12", "Fail closed", "end", 1020, 720, "401 / 403 / 409 / 410 leaves the tool unexecuted."),
    ],
    edges: [
      edge("t1", "t2"),
      edge("t2", "t3"),
      edge("t3", "t4"),
      edge("t4", "t5", "read"),
      edge("t4", "t6", "write"),
      edge("t6", "t7"),
      edge("t7", "t8"),
      edge("t8", "t9", "yes"),
      edge("t8", "t12", "no"),
      edge("t9", "t13"),
      edge("t5", "t13"),
      edge("t13", "t10"),
      edge("t10", "t11"),
    ],
  },
};

const PROJECT_DELEGATION: WorkflowTemplate = {
  slug: "project-delegation-kickoff",
  name: "Project Delegation — CTO and Lead kickoff",
  description:
    "The default-off durable project-creation pipeline. A project queues one run; the worker has the CTO choose the lead, matches workflow agent nodes to skills, runs a bounded CTO/Lead A2A discussion, then waits for a human decision before writing the planning report and team assignments.",
  category: "Delegation",
  graph: {
    nodes: [
      node("d1", "Project created", "start", 420, 0, "Dashboard Add Project or the rimora.projects.create chat tool."),
      node("d2", "Delegation flag enabled?", "decision", 420, 120, "Only SDLC_PROJECT_DELEGATION_ENABLED === \"true\" queues a run; every other value fails closed."),
      node("d3", "Queue project_delegation_runs", "data", 420, 240, "One durable row per project. It snapshots the selected workflow (SDLC default or project override)."),
      node("d4", "Worker claims the run", "agent", 420, 360, "npm run workers, or project:delegation-worker:watch. Claim lease + attempt bound prevent double execution."),
      node("d5", "Prepare delegation plan", "agent", 420, 480, "Load project facts, active candidates, skills and the workflow agent nodes."),
      node("d6", "CTO selects the Project Lead", "agent", 420, 600, "The CTO model chooses from ranked candidates. A deterministic ranking is the no-key fallback."),
      node("d7", "Match workflow steps to skills", "agent", 420, 720, "Phase, title and skill overlap decide each step. One agent may own more than one step."),
      node("d8", "CTO → Lead A2A discussion", "agent", 420, 840, "Bounded agent-to-agent turns; prompt context treats project and skill text as data."),
      node("d9", "Lead writes the kickoff draft", "agent", 420, 960, "Objectives, delegated steps and owners, risks and first actions."),
      node("d10", "CTO finalizes the document", "agent", 420, 1080, "Returns a bounded JSON summary and Markdown body. A local document is the fallback."),
      node("d11", "Draft awaiting human approval", "data", 420, 1200, "Status awaiting_approval; the document and transcript are stored for /delegations."),
      node("d12", "Operator approves or rejects", "human", 420, 1320, "The human gate. Approval expires after seven days; an expired run is never auto-approved."),
      node("d13", "Approved: write report and team", "data", 420, 1440, "Insert the planning report, add lead/steps to project_members, set phase owners and append project_activity."),
      node("d14", "Rejected: no report or staffing write", "end", 780, 1320, "The decision and note remain on the delegation record."),
      node("d15", "Flag off: no delegation run", "end", 60, 120, "No row is queued and /delegations shows the disabled notice."),
    ],
    edges: [
      edge("d1", "d2"),
      edge("d2", "d3", "enabled"),
      edge("d2", "d15", "off"),
      edge("d3", "d4"),
      edge("d4", "d5"),
      edge("d5", "d6"),
      edge("d6", "d7"),
      edge("d7", "d8"),
      edge("d8", "d9"),
      edge("d9", "d10"),
      edge("d10", "d11"),
      edge("d11", "d12"),
      edge("d12", "d13", "approve"),
      edge("d12", "d14", "reject"),
    ],
  },
};

const PROJECT_DELEGATION_PRIORITY1: WorkflowTemplate = {
  slug: "project-delegation-priority1",
  name: "Priority 1 Critical — Delegated Multi-Agent IT Project Assistant",
  description:
    "The default delegation workflow for new priority level 1 (critical) projects. A Jira epic, story, bug or hotfix is triaged by a Zod structured classifier, confirmed by the app owner at HITL Gate 1, and routed to FULL_ARCHITECTURE_REVIEW (SDD & threat review, compliance gap report, standardized ADR with architect/InfoSec sign-off and remediation loops) or straight to the build track. A delegated coding subgraph (lead orchestrator, RepoExplorer, Implementation Coder and Test/Lint/SAST Verifier over Docker sandboxes with its own destructive-shell interrupt) reflects on failures, guards dynamic scope, then merges the PR. Release evidence (SDD + approved ADR + test logs + ServiceNow CR) is packaged for CAB approval before CI/CD deployment, with a distributed-tracing audit plane over the whole run.",
  category: "Delegation",
  graph: {
    nodes: [
      node("t0", "Trigger: Jira Epic / Story / Bug / Hotfix", "start", 520, 0,
        "Parent Graph: Delegated Multi-Agent IT Project Assistant (@langchain/langgraph + checkpoint saver)."),
      node("n1", "Node 1: Scope & Risk Triage (Zod Structured Classifier)", "agent", 520, 130,
        "Structured classifier grades scope and risk and proposes the SDLC track before any planning starts."),
      node("g1", "HITL Gate 1: interrupt() — App Owner Confirms Scope & Path", "human", 520, 260,
        "The app owner confirms scope and the recommended path; the durable run pauses on interrupt()."),
      node("rt", "Recommended SDLC Track?", "decision", 520, 390,
        "FULL_ARCHITECTURE_REVIEW routes to SDD & threat review. FAST_TRACK_BUILD_AUDIT and HOTFIX route straight to the build track."),
      node("n2", "Node 2: DeepAgents SDD & Threat Review", "agent", 520, 520,
        "Generates the Compliance Gap Report and drafts the standardized ADR (.md) for the change."),
      node("g2", "HITL Gate 2: interrupt() — Architect & InfoSec Sign-Off", "human", 520, 650,
        "Architect and InfoSec sign off the SDD, compliance gap report and ADR draft."),
      node("g2d", "Human Decision (Gate 2)", "decision", 520, 780,
        "APPROVED or an accepted risk EXCEPTION commits the ADR. REMEDIATION_REQUIRED posts remediation tasks and resubmits."),
      node("n2b", "Node 2b: Post Remediation Tasks (Update Jira & Await Revision)", "agent", 180, 780,
        "Remediation work is posted back to Jira and the revised SDD/ADR resubmits to Gate 2."),
      node("n2c", "Node 2c: Commit Approved ADR (Git /docs/adr/ + Confluence)", "agent", 520, 910,
        "The approved ADR is committed to Git under /docs/adr/ and published to Confluence as the approved spec."),
      node("cl", "DeepAgents Lead Coding Orchestrator (Todo Plan & Virtual Filesystem)", "agent", 1050, 1040,
        "Build & pre-merge track: owns the todo plan and virtual filesystem, and briefs the isolated specialists."),
      node("cx", "RepoExplorer (AST & Dependency Map)", "agent", 760, 1200,
        "Explores the repository as AST and dependency map and returns compressed context to the lead."),
      node("cc", "Implementation Coder (Scoped Diff & Unit Tests)", "agent", 1050, 1200,
        "Produces the scoped diff and unit tests for exactly the agreed change."),
      node("cv", "Test, Lint & SAST Verifier (Gate 2 Control Check)", "agent", 1340, 1200,
        "Runs tests, lint and SAST and re-checks the Gate 2 controls on the implementation."),
      node("sb", "Docker Sandboxes & MCP (Isolated Shell, Git, Test Runner)", "tool", 1050, 1370,
        "Isolated shell, git and test runner per specialist; the sandbox boundary holds every write."),
      node("sg", "Subgraph interrupt() — Approve Destructive/Migration Cmd", "human", 1420, 1370,
        "A destructive or migration shell command stops for a human approval inside the coding subgraph."),
      node("rl", "Tests, SAST & Controls Pass?", "decision", 1050, 1530,
        "Fail returns the stack trace to the coder for another iteration; pass proceeds to the dynamic scope guard."),
      node("sgd", "Dynamic Scope Guard: New PII / External API?", "decision", 560, 1660,
        "Yes escalates scope back to SDD & threat review (Node 2); no proceeds to PR sign-off."),
      node("g3", "HITL Gate 3: interrupt() — Tech Lead & Sec Champion PR Sign-Off", "human", 560, 1790,
        "Tech lead and security champion sign off the PR; changes requested returns to the coding track."),
      node("n3b", "Node 3b: Commit Patch & Merge PR", "agent", 560, 1920,
        "The approved patch is committed and the PR is merged."),
      node("n4", "Node 4: DeepAgents Release Evidence Packager", "agent", 560, 2050,
        "Packages SDD + approved ADR + test logs + the ServiceNow change request as the release evidence pack."),
      node("g4", "HITL Gate 4: interrupt() — CAB Release Approval", "human", 560, 2180,
        "The change advisory board approves the release evidence pack."),
      node("dep", "CI/CD Production Deployment (+ Post-Facto Audit if Hotfix)", "end", 560, 2310,
        "Deployed through CI/CD; hotfixes carry a post-facto audit."),
      node("otel", "Distributed Tracing Observability & Audit Plane", "data", 80, 1150,
        "Cross-cutting parent-to-subgraph trace tree, gate payloads, evals and an immutable audit URL; the audit link is attached to the CR."),
    ],
    edges: [
      edge("t0", "n1"),
      edge("n1", "g1"),
      edge("g1", "rt", "Confirmed"),
      edge("rt", "n2", "FULL_ARCHITECTURE_REVIEW"),
      edge("rt", "cl", "FAST_TRACK_BUILD_AUDIT / HOTFIX"),
      edge("n2", "g2"),
      edge("g2", "g2d"),
      edge("g2d", "n2c", "APPROVED / EXCEPTION"),
      edge("g2d", "n2b", "REMEDIATION_REQUIRED"),
      edge("n2b", "n2", "Resubmitted"),
      edge("n2c", "cl", "Approved Spec & ADR"),
      edge("cl", "cx"),
      edge("cx", "cl", "Compressed Context"),
      edge("cl", "cc"),
      edge("cc", "cv"),
      edge("cx", "sb"),
      edge("sb", "cx"),
      edge("cc", "sb"),
      edge("sb", "cc"),
      edge("cv", "sb"),
      edge("sb", "cv"),
      edge("sb", "sg", "If Privileged Cmd", true),
      edge("sg", "sb", "Approved"),
      edge("cv", "rl"),
      edge("rl", "cc", "Fail — Stack Trace"),
      edge("rl", "sgd", "Pass"),
      edge("sgd", "n2", "Yes — Escalate Scope"),
      edge("sgd", "g3", "No — Within Scope"),
      edge("g3", "n3b", "Approved"),
      edge("g3", "cl", "Changes Requested"),
      edge("n3b", "n4"),
      edge("n4", "g4"),
      edge("g4", "dep", "Approved"),
      edge("t0", "otel", "Nested async telemetry", true),
      edge("otel", "n4", "Immutable audit link on CR", true),
    ],
  },
};



export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  LANGCHAIN_MEETING,
  SDLC_WORKFLOW,
  PARALLEL_BRIEFING,
  GUARDED_TOOL_SWARM,
  PROJECT_DELEGATION,
  PROJECT_DELEGATION_PRIORITY1,
  UNIFIED_DELEGATION_OTEL,
];
