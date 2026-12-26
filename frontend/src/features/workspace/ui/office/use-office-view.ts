"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { chainOfCommand, toHierarchyAgent } from "@/shared/rank";;
import { activityAt, type Activity, type LiveWalk, type SimContext } from "@/features/workspace";
import type { MeetingPlaceOption } from "@/features/meetings/ui/MeetingComposer";
import type { ModelDTO } from "@/shared/model";
import type { MeetingDTO } from "@/features/meetings";
import type { AgentRosterDTO } from "@/features/agents";
import { MeetingCallerView } from "@/features/meetings";
import type { LiveMeeting } from "@/features/meetings";
import type { OfficeWorkspaceProps } from "@/features/workspace/ui/office/office-props";
import type { SceneFocus } from "./OfficeScene";
import { STAFF_TIERS } from "./office-view-shared";
import { BOT_ALWAYS_ON, BOT_MOVEMENT, BOT_MOVEMENT_PRESET, nowMinute, planAutonomousWalks } from "./office-walk-planning";

export interface OfficeViewProps {
  workspace: OfficeWorkspaceProps;
  initialPanel?: string;
  initialAgentId?: number;
  /** A conversation named in the URL, resumed instead of this browser's last one. */
  initialChatSession?: string;
  /** The newest discussion or urgent meeting, so it can be brought back into the scene. */
  latestMeeting?: MeetingDTO | null;
  /** Server-resolved meeting convenor for the acting view; never supplied by the browser. */
  meetingCaller: MeetingCallerView;
  /** Rooms a meeting can be booked into, including rooms added on the floor plan. */
  places?: MeetingPlaceOption[];
}

export type OfficeViewState = ReturnType<typeof useOfficeView>;

type Panel =
  | { kind: "overview" }
  | { kind: "agent"; id: number }
  | { kind: "room"; key: string }
  | { kind: "area"; key: string }
  | { kind: "guard" }
  | { kind: "chat"; agentId: number }
  | { kind: "scrum"; projectId: number }
  | { kind: "meeting"; room?: string }
  | { kind: "walk"; callerId: number };

type Mode = "live" | "replay";

/**
 * OfficeView core state: workspace memos, panel routing state, the office
 * clock (live/replay), the simulation context (activities, counts,
 * autonomous walks), scene focus, and JSX-derived panel selections.
 * Extracted verbatim from OfficeView (slice 4ab); handlers live in
 * useOfficeActions on top of this state.
 */
export function useOfficeView({ workspace, initialPanel, initialAgentId, initialChatSession, latestMeeting = null, meetingCaller, places = [] }: OfficeViewProps) {
  const { agents, models, skills, dressCode, officeLayout, requestOptions } = workspace;
  const projects = useMemo(() => workspace.projects.filter((project) => !project.archivedAt), [workspace.projects]);
  const router = useRouter();
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const meetingCallerAgent = meetingCaller.caller;
  const guard = useMemo(() => agents.find((a) => a.tier === "security") ?? null, [agents]);
  const concierge = useMemo(() => agents.find((a) => a.tier === "concierge") ?? null, [agents]);
  const staff = useMemo(() => agents.filter((a) => STAFF_TIERS.includes(a.tier)), [agents]);
  const managers = useMemo(() => chainOfCommand(agents.map(toHierarchyAgent)), [agents]);

  /**
   * Only the first chat opened from a link uses the session named in the URL; picking another bot
   * afterwards resumes that bot's own last conversation, not the one from the link.
   */
  const [linkedChat, setLinkedChat] = useState<string | undefined>(initialChatSession);
  /** Live co-presence: full names of employees currently signed into their workstation. */
  const [onlineNames, setOnlineNames] = useState<string[]>([]);
  const onPresences = useCallback((list: { fullName: string }[]) => {
    setOnlineNames((current) => {
      const next = list.map((p) => p.fullName).sort((a, b) => a.localeCompare(b));
      return current.length === next.length && current.every((name, i) => name === next[i]) ? current : next;
    });
  }, []);

  const [panel, setPanel] = useState<Panel>(() => {
    if (initialPanel === "guard" && guard) return { kind: "guard" };
    if (initialPanel === "chat" && concierge) return { kind: "chat", agentId: concierge.id };
    if (initialAgentId !== undefined && byId.has(initialAgentId)) return { kind: "agent", id: initialAgentId };
    return { kind: "overview" };
  });

  const selectedAgentId =
    panel.kind === "agent"
      ? panel.id
      : panel.kind === "chat"
        ? panel.agentId
        : panel.kind === "meeting"
          ? (meetingCallerAgent?.id ?? null)
          : panel.kind === "walk"
            ? panel.callerId
            : panel.kind === "guard"
              ? (guard?.id ?? null)
              : null;

  /* ---------- office clock ---------- */

  const [minute, setMinute] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("live");
  const [speed, setSpeed] = useState(60);
  const simRef = useRef({ minute: 9 * 60 + 15, speed: 1 });
  const modeRef = useRef<Mode>("live");
  const speedRef = useRef(60);

  useEffect(() => {
    const m = nowMinute();
    // Outside office hours the live office is empty, so start with a replay of the working day.
    if (m < 450 || m > 1230) {
      modeRef.current = "replay";
      simRef.current = { minute: 9 * 60 + 15, speed: 60 };
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode("replay");
    } else {
      simRef.current = { minute: m, speed: 1 };
    }
    setMinute(Math.floor(simRef.current.minute));

    let last = performance.now();
    const id = window.setInterval(() => {
      const t = performance.now();
      const dt = Math.min(2, (t - last) / 1000);
      last = t;
      if (modeRef.current === "live") {
        simRef.current.minute = nowMinute();
        simRef.current.speed = 1;
      } else {
        simRef.current.minute = (simRef.current.minute + (dt * speedRef.current) / 60) % 1440;
        simRef.current.speed = speedRef.current;
      }
      const whole = Math.floor(simRef.current.minute);
      setMinute((prev) => (prev === whole ? prev : whole));
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  const goLive = useCallback(() => {
    modeRef.current = "live";
    simRef.current = { minute: nowMinute(), speed: 1 };
    setMode("live");
    setMinute(Math.floor(simRef.current.minute));
  }, []);

  const replayAt = useCallback((m: number | null, nextSpeed?: number) => {
    modeRef.current = "replay";
    if (nextSpeed !== undefined) {
      speedRef.current = nextSpeed;
      setSpeed(nextSpeed);
    }
    if (m !== null) simRef.current.minute = m;
    simRef.current.speed = speedRef.current;
    setMode("replay");
    setMinute(Math.floor(simRef.current.minute));
  }, []);

  /* ---------- simulation context ---------- */

  const [liveMeeting, setLiveMeeting] = useState<LiveMeeting | null>(null);
  const [liveWalk, setLiveWalk] = useState<LiveWalk | null>(null);
  const [override, setOverride] = useState<SimContext["scrumOverride"]>(null);
  const scheduleContext = useMemo<SimContext>(
    () => ({
      projects: projects
        .filter((p) => p.health !== "done")
        .map((p) => ({ id: p.id, name: p.name, standupMin: p.standupMin, memberIds: p.memberIds })),
      scrumOverride: override,
      liveMeeting,
    }),
    [projects, override, liveMeeting],
  );
  const autonomousWalk = useMemo(() => {
    if (minute === null) return null;
    const scheduled = planAutonomousWalks(staff, agents, scheduleContext, officeLayout, BOT_MOVEMENT, BOT_ALWAYS_ON)
      .find((walk) => minute >= walk.startedAt && minute < walk.until) ?? null;
    if (!scheduled || !liveWalk) return scheduled;
    if (liveWalk.returning) return null;
    return scheduled.startedAt < liveWalk.until && scheduled.until > liveWalk.startedAt ? null : scheduled;
  }, [minute, staff, agents, scheduleContext, officeLayout, liveWalk]);
  const userWalkInControl = liveWalk !== null &&
    (liveWalk.returning || minute !== null && minute < liveWalk.until);
  const ctx = useMemo<SimContext>(
    () => ({ ...scheduleContext, liveWalk: userWalkInControl ? liveWalk : autonomousWalk }),
    [scheduleContext, userWalkInControl, liveWalk, autonomousWalk],
  );
  const ctxRef = useRef<SimContext>(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);

  const acts = useMemo(() => {
    const map = new Map<number, Activity>();
    if (minute === null) return map;
    for (const a of agents) map.set(a.id, activityAt(a, minute, ctx, { movement: BOT_MOVEMENT, alwaysOn: BOT_ALWAYS_ON }));
    return map;
  }, [agents, minute, ctx]);
  const availableWalkIds = useMemo(
    () => BOT_MOVEMENT_PRESET.scheduleMovement
      ? staff.filter((agent) => ["work", "overtime", "wander"].includes(acts.get(agent.id)?.kind ?? "")).map((agent) => agent.id)
      : [],
    [staff, acts],
  );

  const counts = useMemo(() => {
    const c = { working: 0, meeting: 0, onBreak: 0, away: 0 };
    for (const a of staff) {
      const kind = acts.get(a.id)?.kind;
      if (kind === "work" || kind === "overtime") c.working++;
      else if (kind === "scrum" || kind === "meeting" || kind === "walkabout" || kind === "walk" || kind === "wander") c.meeting++;
      else if (kind === "off" || kind === undefined) c.away++;
      else c.onBreak++;
    }
    return c;
  }, [staff, acts]);

  /* ---------- scene focus + panels ---------- */

  const focusN = useRef(0);
  const [focus, setFocus] = useState<SceneFocus | null>(null);
  const focusRoom = useCallback((key: string) => setFocus({ kind: "room", key, n: ++focusN.current }), []);
  const focusAgent = useCallback((id: number) => setFocus({ kind: "agent", id, n: ++focusN.current }), []);
  const focusArea = useCallback((key: string) => setFocus({ kind: "area", key, n: ++focusN.current }), []);

  const asideRef = useRef<HTMLElement>(null);
  const firstPanel = useRef(true);
  useEffect(() => {
    const wasFirst = firstPanel.current;
    firstPanel.current = false;
    if (panel.kind === "overview" && wasFirst) return;
    if (window.matchMedia("(min-width: 1024px)").matches) {
      asideRef.current?.scrollTo({ top: 0 });
      return;
    }
    if (panel.kind === "overview") return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    asideRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }, [panel]);

  const backToOverview = useCallback(() => {
    setPanel({ kind: "overview" });
    setFocus({ kind: "home", n: ++focusN.current });
  }, []);

  const activeRoom =
    panel.kind === "room" || panel.kind === "area"
      ? panel.key
      : panel.kind === "scrum"
        ? "scrum"
        : panel.kind === "meeting"
          ? liveMeeting?.room ?? "scrum"
          : null;

  const chatAgent = panel.kind === "chat" ? byId.get(panel.agentId) : undefined;
  const panelAgent = panel.kind === "agent" ? byId.get(panel.id) : undefined;
  const panelProject = panel.kind === "scrum" ? projects.find((p) => p.id === panel.projectId) : undefined;
  const modelOf = (a: AgentRosterDTO) => models.find((m) => m.id === a.modelId) ?? null;
  /** A model is usable when its selected numeric slot is filled; names stay server-side. */
  const modelReady = (model: ModelDTO) => {
    const slots = requestOptions.keySlots[model.provider] ?? [];
    if (model.keySlotIndex !== null) return Boolean(slots[model.keySlotIndex]);
    return slots.some(Boolean);
  };

  return {
    activeRoom, acts, agents, asideRef, availableWalkIds, backToOverview, byId, chatAgent, concierge,
    connected: undefined, counts, ctx, ctxRef, dressCode, focus, focusAgent, focusArea,
    focusN, focusRoom, goLive, guard, latestMeeting, linkedChat, liveMeeting, liveWalk,
    managers, meetingCaller, meetingCallerAgent, minute, mode, modelReady, modelOf, models,
    officeLayout, onlineNames, onPresences, override, panel, panelAgent, panelProject, places,
    projects, replayAt, requestOptions, router, selectedAgentId, setFocus, setLinkedChat,
    setLiveMeeting, setLiveWalk, setMinute, setMode, setOverride, setPanel, setSpeed,
    simRef, modeRef, speedRef, speed, skills, staff, workspace,
  };
}
