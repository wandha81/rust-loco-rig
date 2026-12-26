export interface EventAgent { id: number; name?: string; rank?: string }
export interface EventWorkspace<TAgent extends EventAgent> { agents: TAgent[] }
export interface EventProject {
  id: number;
  code: string;
  name: string;
  leadId: number | null;
  memberIds: number[];
}
export interface RiskEventProject {
  id: number; code: string; leadId: number | null; memberIds: number[]; dueDate: string; startDate: string | null;
}
export interface NotificationEventRow {
  agentId: number; category: string; title: string; body: string; href: string;
  projectId: number | null; sourceTable: string; sourceId: number | null; dedupeKey: string;
}
interface RiskProjection {
  kind: string;
  level: string | null;
  confidence: number;
  factors: Array<{ contribution: number; label: string; score: number; weight: number }>;
  window?: unknown;
}

export interface NotificationEventPorts<TAgent extends EventAgent, TProject extends RiskEventProject> {
  emit(rows: NotificationEventRow[]): Promise<number>;
  incidentRecipients(leadId: number | null, memberIds: number[], agents: TAgent[]): number[];
  contextRecipients(audience: string, agents: TAgent[]): number[];
  projectHref(projectId: number): string;
  rankLabel(rank: string): string;
  todayUtc(): number;
  currentSprintNumber(startDate: string | null, now: number): number;
  riskOrder: Record<string, number>;
  projectRisk(project: TProject, today: string): RiskProjection;
  formatWindow(window: unknown): string;
  readAnnouncedRiskBand(projectId: number): Promise<string | undefined>;
  storeAnnouncedRiskBand(projectId: number, band: string): Promise<void>;
}

/** Pure event construction and notification policy; persistence and legacy projections are ports. */
export function createNotificationEventUseCases<TAgent extends EventAgent, TProject extends RiskEventProject>(
  ports: NotificationEventPorts<TAgent, TProject>,
) {
  const incidentAudience = (workspace: EventWorkspace<TAgent>, project: Pick<EventProject, "leadId" | "memberIds">) =>
    ports.incidentRecipients(project.leadId, project.memberIds, workspace.agents);

  function notifyStatusRequest(workspace: EventWorkspace<TAgent>, input: {
    requestId: number; targetId: number | null; project: Pick<EventProject, "id" | "code" | "name">;
    actorName: string; note: string;
  }) {
    if (input.targetId === null) return Promise.resolve(0);
    return ports.emit([{ agentId: input.targetId, category: "status_request",
      title: `Status update requested for ${input.project.code}`,
      body: `${input.actorName} asked you to refresh ${input.project.name}. ${input.note ? `Note: ${input.note}` : "Move the phase from the project board."}`,
      href: ports.projectHref(input.project.id), projectId: input.project.id,
      sourceTable: "project_status_requests", sourceId: input.requestId, dedupeKey: `status_request:${input.requestId}` }]);
  }

  function notifyBlockedTask(workspace: EventWorkspace<TAgent>, input: {
    taskId: number; taskTitle: string; project: EventProject; actorName: string; changedAt: string;
  }) {
    const recipients = incidentAudience(workspace, input.project);
    const lead = workspace.agents.find((agent) => agent.id === input.project.leadId);
    return ports.emit(recipients.map((agentId) => ({ agentId, category: "blocked_task",
      title: `${input.project.code}: “${input.taskTitle}” is blocked`,
      body: `${input.actorName} marked it blocked. ${lead ? `${lead.name} owns the unblock` : "The team needs an owner for the unblock"}; delivery on ${input.project.name} is waiting.`,
      href: ports.projectHref(input.project.id), projectId: input.project.id, sourceTable: "tasks",
      sourceId: input.taskId, dedupeKey: `blocked_task:${input.taskId}:${input.changedAt}` })));
  }

  function notifySprintClosed(workspace: EventWorkspace<TAgent>, input: {
    project: EventProject; sprintId: number; sprintNumber: number; committedPoints: number; completedPoints: number;
  }) {
    const recipients = incidentAudience(workspace, input.project);
    const missed = input.completedPoints < input.committedPoints;
    const percent = input.committedPoints ? Math.round((input.completedPoints / input.committedPoints) * 100) : 0;
    const base = recipients.map((agentId) => ({ agentId, category: "sprint_closed",
      title: `${input.project.code}: sprint ${input.sprintNumber} closed`,
      body: `Delivered ${input.completedPoints} of ${input.committedPoints} committed points (${percent}%).`,
      href: ports.projectHref(input.project.id), projectId: input.project.id, sourceTable: "project_sprints",
      sourceId: input.sprintId, dedupeKey: `sprint_closed:${input.sprintId}` }));
    if (!missed) return ports.emit(base);
    return ports.emit([...base, ...recipients.map((agentId) => ({ agentId, category: "sprint_overrun",
      title: `${input.project.code}: sprint ${input.sprintNumber} missed its commitment`,
      body: `${input.committedPoints - input.completedPoints} points of the sprint were not delivered (${percent}% of scope). The next sprint starts with that gap on the record.`,
      href: ports.projectHref(input.project.id), projectId: input.project.id, sourceTable: "project_sprints",
      sourceId: input.sprintId, dedupeKey: `sprint_overrun:${input.sprintId}` }))]);
  }

  function notifyGateClosed(workspace: EventWorkspace<TAgent>, input: {
    project: EventProject; phaseId: number; phaseName: string; nextPhaseName: string | null;
  }) {
    return ports.emit(incidentAudience(workspace, input.project).map((agentId) => ({ agentId, category: "gate_closed",
      title: `${input.project.code}: ${input.phaseName} gate closed`,
      body: input.nextPhaseName ? `${input.project.name} moves into ${input.nextPhaseName}.` : `${input.project.name} has closed its last phase.`,
      href: ports.projectHref(input.project.id), projectId: input.project.id, sourceTable: "project_phases",
      sourceId: input.phaseId, dedupeKey: `gate_closed:${input.phaseId}` })));
  }

  function notifyMeetingSummon(workspace: EventWorkspace<TAgent>, input: {
    meetingId: number; participantIds: number[]; callerName: string; topic: string; roomName: string;
  }) {
    return ports.emit(input.participantIds.filter((id) => workspace.agents.some((agent) => agent.id === id)).map((agentId) => ({
      agentId, category: "meeting_summon", title: `${input.callerName} summoned you to an urgent meeting`,
      body: `${input.topic} · ${input.roomName}. The transcript lands in the org chart when it ends.`, href: "/organization",
      projectId: null, sourceTable: "meetings", sourceId: input.meetingId, dedupeKey: `meeting_summon:${input.meetingId}`,
    })));
  }

  function notifyContextPublished(workspace: EventWorkspace<TAgent>, input: { contextId: number; title: string; audience: string }) {
    return ports.emit(ports.contextRecipients(input.audience, workspace.agents).map((agentId) => ({ agentId,
      category: "context_published", title: `New context: ${input.title}`,
      body: `Readable at ${ports.rankLabel(input.audience)} and above. It is now part of your prompt context.`,
      href: "/contexts", projectId: null, sourceTable: "context_documents", sourceId: input.contextId,
      dedupeKey: `context_published:${input.contextId}` })));
  }

  async function notifyDeliveryRisk(workspace: EventWorkspace<TAgent>, project: TProject): Promise<number> {
    const todayMs = ports.todayUtc();
    const today = new Date(todayMs).toISOString().slice(0, 10);
    const projection = ports.projectRisk(project, today);
    if (projection.kind !== "projected" || !projection.level) return 0;
    if (ports.riskOrder[projection.level] < ports.riskOrder.high) return 0;
    try {
      const previous = await ports.readAnnouncedRiskBand(project.id);
      if (previous && ports.riskOrder[previous] >= ports.riskOrder[projection.level]) return 0;
      const top = [...projection.factors].sort((a, b) => b.contribution - a.contribution)[0];
      const finish = projection.window
        ? `Projected finish ${ports.formatWindow(projection.window)} (P50–P80, ${projection.confidence}% confidence)`
        : `No open points remain (${projection.confidence}% confidence)`;
      const written = await ports.emit(incidentAudience(workspace, project).map((agentId) => ({
        agentId, category: "delivery_risk", title: `${project.code}: projected delivery risk is now ${projection.level}`,
        body: `${finish}, against a due date of ${project.dueDate}. Largest factor: ${top.label.toLowerCase()} (${top.score}/100, weight ${top.weight}). This is a projection from recorded sprints, not a recorded fact.`,
        href: ports.projectHref(project.id), projectId: project.id, sourceTable: "projects", sourceId: project.id,
        dedupeKey: `delivery_risk:${project.id}:${ports.currentSprintNumber(project.startDate, todayMs)}:${projection.level}`,
      })));
      if (written > 0) await ports.storeAnnouncedRiskBand(project.id, projection.level);
      return written;
    } catch (error) { console.error("delivery risk notification failed", error); return 0; }
  }

  function notifyToolApprovalPending(input: {
    requestId: string; toolName: string; toolVersion: number; principalName: string; expiresAt: Date; agentId: number | null;
  }) {
    if (input.agentId === null) return Promise.resolve(0);
    const summary = `${input.principalName || "A bot"} asked to run ${input.toolName} v${input.toolVersion}.`.slice(0, 200);
    return ports.emit([{ agentId: input.agentId, category: "tool_approval", title: `Approval needed: ${input.toolName}`.slice(0, 120),
      body: `${summary} Review it on the tool approvals page before ${input.expiresAt.toISOString()}.`,
      href: `/tool-approvals/${input.requestId}`, projectId: null, sourceTable: "tool_execution_requests", sourceId: null,
      dedupeKey: `tool_approval:${input.requestId}` }]);
  }

  function notifyMeetingConfirmationPending(input: {
    runId: string; callerName: string; place: string; turns: number; expiresAt: Date; agentId: number | null;
  }) {
    if (input.agentId === null) return Promise.resolve(0);
    return ports.emit([{ agentId: input.agentId, category: "meeting_confirmation", title: "Meeting draft ready to confirm",
      body: `${input.callerName || "A bot"} convened a meeting in ${input.place}; ${input.turns} turn${input.turns === 1 ? "" : "s"} are ready. Approve, deep-dive or stop before ${input.expiresAt.toISOString()}.`.slice(0, 500),
      href: `/meetings/pending/${input.runId}`, projectId: null, sourceTable: "meeting_runs", sourceId: null,
      dedupeKey: `meeting_confirmation:${input.runId}` }]);
  }

  return { notifyStatusRequest, notifyBlockedTask, notifySprintClosed, notifyGateClosed, notifyMeetingSummon,
    notifyContextPublished, notifyDeliveryRisk, notifyToolApprovalPending, notifyMeetingConfirmationPending };
}
