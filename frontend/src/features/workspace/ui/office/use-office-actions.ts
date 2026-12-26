"use client";

import { useCallback, useEffect, useState } from "react";
import { HUDDLE_MINUTES } from "@/features/workspace";
import { discussionCandidates } from "@/features/meetings";
import { toHierarchyAgent } from "@/shared/rank";;
import { DEFAULT_SCREEN_HREF, ROOMS, isOfficeObjectHref, objectScreenHref, type OfficeObjectHref } from "@/features/workspace";
import type { MeetingDTO } from "@/features/meetings";
import type { ScrumNoteDTO } from "@/features/projects";
import type { VisitorDTO } from "../../domain/visitor";
import { ScrumPanel } from "./ScrumPanel";
import type { ScrumState } from "./ScrumPanel";
import type { OfficeViewState } from "./use-office-view";
import { makeWalk } from "./office-walk-planning";

export type OfficeViewModel = OfficeViewState & ReturnType<typeof useOfficeActions>;

/**
 * OfficeView actions on top of useOfficeView state: panel navigation,
 * scene picking, stand-up fetching, discussions/meetings, user walks, and
 * visitor identity. Extracted verbatim from OfficeView (slice 4ab).
 */
export function useOfficeActions(core: OfficeViewState) {
  const { agents, availableWalkIds, byId, ctx, focusAgent, focusArea, focusN, focusRoom, latestMeeting, liveMeeting, minute, officeLayout, override, replayAt, router, selectedAgentId, setFocus, setLinkedChat, setLiveMeeting, setLiveWalk, setOverride, setPanel, simRef, modeRef, speedRef, staff } = core;

  const openGuard = useCallback(() => {
    setPanel({ kind: "guard" });
    focusRoom("gate");
  }, [focusRoom, setPanel]);

  const openChat = useCallback(
    (agentId: number) => {
      setLinkedChat(undefined);
      setPanel({ kind: "chat", agentId });
      focusAgent(agentId);
    },
    [focusAgent, setLinkedChat, setPanel],
  );

  const pickAgent = useCallback(
    (id: number) => {
      // Clicking the already-selected bot again returns to the overview without resetting camera zoom
      // so the user can watch it sit back down onto its office chair and resume typing.
      if (id === selectedAgentId) {
        setPanel({ kind: "overview" });
        return;
      }
      const a = byId.get(id);
      if (!a) return;
      if (a.tier === "security") openGuard();
      else if (a.tier === "concierge") openChat(id);
      else {
        setPanel({ kind: "agent", id });
        focusAgent(id);
      }
    },
    [selectedAgentId, byId, openGuard, openChat, focusAgent, setPanel],
  );

  /** Clicking empty office floor deselects the active bot panel so the bot sits back down cleanly. */
  const pickEmpty = useCallback(() => {
    setPanel((current) =>
      current.kind === "agent" || current.kind === "chat" || current.kind === "guard"
        ? { kind: "overview" }
        : current,
    );
  }, [setPanel]);

  const pickRoom = useCallback(
    (key: string) => {
      setPanel({ kind: "room", key });
      focusRoom(key);
    },
    [focusRoom, setPanel],
  );

  /** A user-added room has no ROOMS entry, so it opens the floor-plan room card instead. */
  const pickArea = useCallback(
    (key: string) => {
      setPanel({ kind: "area", key });
      focusArea(key);
    },
    [focusArea, setPanel],
  );

  /**
   * A dashboard screen placed on the floor plan is a shortcut to the page it points at. The href
   * is allowlisted when the layout is saved; this re-check keeps a hand-edited record from
   * navigating anywhere else.
   */
  const openScreen = useCallback(
    (href: OfficeObjectHref) => {
      router.push(isOfficeObjectHref(href) ? href : DEFAULT_SCREEN_HREF);
    },
    [router],
  );

  /** The pages this room's dashboard screens open, one entry per distinct target. */
  const screenHrefsForRoom = useCallback(
    (roomKey: string): OfficeObjectHref[] => {
      const hrefs = officeLayout.objects
        .filter((item) => item.room === roomKey && item.type === "large_tv")
        .map((item) => objectScreenHref(item));
      return [...new Set(hrefs)];
    },
    [officeLayout],
  );

  /** Open the meeting form with a room pre-selected; the server supplies the caller. */
  const bookRoom = useCallback(
    (roomKey: string) => {
      setPanel({ kind: "meeting", room: roomKey });
      if (ROOMS[roomKey]) focusRoom(roomKey);
      else focusArea(roomKey);
    },
    [focusArea, focusRoom, setPanel],
  );

  /* ---------- stand-ups ---------- */

  const [scrum, setScrum] = useState<ScrumState | null>(null);

  const fetchScrum = useCallback(
    async (projectId: number) => {
      setScrum({ projectId, status: "loading" });
      try {
        const res = await fetch("/api/scrum", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ projectId }),
        });
        const data = (await res.json().catch(() => ({}))) as { note?: ScrumNoteDTO; error?: string };
        if (!res.ok || !data.note) throw new Error(data.error || "The stand-up notes could not be saved.");
        setScrum({ projectId, status: "ready", note: data.note });
        router.refresh();
      } catch (err) {
        setScrum({
          projectId,
          status: "error",
          error:
            err instanceof Error && !(err instanceof TypeError)
              ? err.message
              : "The stand-up notes could not be saved. Check your connection and try again.",
        });
      }
    },
    [router],
  );

  const callScrum = useCallback(
    (projectId: number) => {
      const from = simRef.current.minute;
      setOverride({ projectId, from: from - 0.01, until: from + 20 });
      // Keep the meeting watchable: resume a paused replay and slow down a fast one.
      if (modeRef.current === "replay" && (speedRef.current === 0 || speedRef.current > 60)) replayAt(null, 60);
      setPanel({ kind: "scrum", projectId });
      focusRoom("scrum");
      void fetchScrum(projectId);
    },
    [fetchScrum, focusRoom, replayAt, modeRef, setOverride, setPanel, simRef, speedRef],
  );

  const scrumActive = override !== null && minute !== null && minute + 1 > override.from && minute < override.until;

  /* ---------- discussions and urgent meetings ---------- */

  /**
   * A meeting just ran: send everyone to the room it was booked into so the office
   * shows it happening. Custom rooms are framed with `focusArea`.
   */
  const showMeeting = useCallback(
    (meeting: MeetingDTO, guests: number[]) => {
      const room = meeting.place || "scrum";
      const kindLabel = meeting.kind === "summon" ? "Urgent meeting" : meeting.kind === "smallTalk" ? "Small talk" : "Discussion";
      const until = simRef.current.minute + HUDDLE_MINUTES;
      setLiveMeeting({
        id: meeting.id || Date.now(),
        kind: meeting.kind,
        room,
        participantIds: [...new Set([meeting.callerId, ...guests])],
        label: `${kindLabel} in ${meeting.placeLabel || "the meeting room"}: ${meeting.topic || meeting.agenda}`,
        until,
      });
      if (modeRef.current === "replay" && (speedRef.current === 0 || speedRef.current > 60)) replayAt(null, 60);
      setPanel({ kind: "meeting" });
      if (ROOMS[room]) focusRoom(room);
      else focusArea(room);
    },
    [focusArea, focusRoom, replayAt, modeRef, setLiveMeeting, setPanel, simRef, speedRef],
  );

  const startWalk = useCallback((callerId: number, inviteeIds: number[]) => {
    const now = simRef.current.minute;
    if (ctx.liveWalk) return;
    const caller = byId.get(callerId);
    if (!caller || !availableWalkIds.includes(callerId) || !inviteeIds.length || inviteeIds.length > 8) return;
    const eligible = new Set(discussionCandidates(toHierarchyAgent(caller), agents.map(toHierarchyAgent))
      .filter((candidate) => availableWalkIds.includes(candidate.id) &&
        staff.some((agent) => agent.id === candidate.id))
      .map((candidate) => candidate.id));
    const guests = [...new Set(inviteeIds)].filter((id) => eligible.has(id));
    if (!guests.length) return;
    const walk = makeWalk(caller, guests, now, "user", officeLayout);
    if (!walk) return;
    setLiveWalk(walk);
    if (modeRef.current === "replay" && (speedRef.current === 0 || speedRef.current > 60)) replayAt(null, 60);
    setPanel({ kind: "walk", callerId });
    focusAgent(callerId);
  }, [ctx.liveWalk, byId, availableWalkIds, agents, staff, officeLayout, replayAt, focusAgent, modeRef, setLiveWalk, setPanel, simRef, speedRef]);

  const meetingActive = liveMeeting !== null && minute !== null && minute < liveMeeting.until && minute >= liveMeeting.until - HUDDLE_MINUTES;
  const walkActive = Boolean(ctx.liveWalk && !ctx.liveWalk.returning &&
    minute !== null && minute >= ctx.liveWalk.startedAt && minute < ctx.liveWalk.until);
  const stopWalk = useCallback(() => {
    setLiveWalk((current) => current && current.source === "user" && !current.returning
      ? { ...current, returning: true }
      : current);
  }, [setLiveWalk]);
  const onWalkReturned = useCallback((walkId: number) => {
    setLiveWalk((current) => current?.id === walkId && current.returning ? null : current);
  }, [setLiveWalk]);

  /** Bring the most recent meeting (held from the org chart, say) into the office scene. */
  const replayMeeting = useCallback(() => {
    if (!latestMeeting) return;
    showMeeting(latestMeeting, latestMeeting.participantIds.filter((id) => id !== latestMeeting.callerId));
    if (!byId.has(latestMeeting.callerId)) setPanel({ kind: "overview" });
  }, [latestMeeting, showMeeting, byId, setPanel]);

  /* ---------- visitor identity for the concierge ---------- */

  const [visitorName, setVisitorName] = useState<string | null>(null);
  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem("rimora.visitor");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored) setVisitorName(stored);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const onCheckedIn = useCallback((v: VisitorDTO) => {
    setVisitorName(v.fullName);
    try {
      window.sessionStorage.setItem("rimora.visitor", v.fullName);
    } catch {
      /* storage unavailable */
    }
  }, []);

  return {
    bookRoom, callScrum, fetchScrum, meetingActive, onCheckedIn, onWalkReturned,
    openChat, openGuard, openScreen, pickAgent, pickArea, pickEmpty, pickRoom, replayMeeting,
    scrum, scrumActive, screenHrefsForRoom, showMeeting, startWalk, stopWalk, visitorName, walkActive,
  };
}
