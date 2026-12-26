"use client";

import { useState, useMemo, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, Coffee, MessagesSquare, Siren } from "lucide-react";
import type { MeetingCallerSource } from "../application/caller";
import { checkInvite, discussionCandidates, smallTalkCandidates, summonCandidates } from "../domain/invitation";
import { isHigherManagement, toHierarchyAgent, type DiscussionKind } from "@/shared/rank";;
import { type MeetingDTO } from "../domain/meeting-dto";
import { type AgentRosterDTO } from "@/features/agents";
import { type MeetingPlaceOption, type Status } from "./meeting-composer-helpers";

export interface MeetingComposerProps {
  caller: AgentRosterDTO;
  /** Why this bot convenes: the acting view's own bot, or the owner-CEO fallback. */
  callerSource: MeetingCallerSource;
  /** Shown only with the owner-CEO fallback (for example: no CTO-rank bot exists). */
  callerNote?: string | null;
  agents: AgentRosterDTO[];
  places: MeetingPlaceOption[];
  variant?: "card" | "panel";
  /** Pre-selects a room (for example the room the office panel is currently showing). */
  defaultRoom?: string;
  /** Lets the caller (the office view) walk everyone to the room as soon as the meeting is held. */
  onHeld?: (meeting: MeetingDTO, guests: number[]) => void;
}

export type MeetingComposerModel = ReturnType<typeof useMeetingComposer>;

/**
 * MeetingComposer state: caller/kind/place selection, invitee options,
 * and the convene submission. Extracted verbatim (slice 4an); JSX lives
 * in the composer sections.
 */
export function useMeetingComposer({ caller, callerSource, callerNote, agents, places, variant = "card", defaultRoom, onHeld }: MeetingComposerProps) {
  const router = useRouter();
  const roster = useMemo(() => agents.map(toHierarchyAgent), [agents]);
  const self = useMemo(() => toHierarchyAgent(caller), [caller]);
  const byId = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  const [kind, setKind] = useState<DiscussionKind>("smallTalk");
  const [picked, setPicked] = useState<number[]>([]);
  const [place, setPlace] = useState<string>(defaultRoom ? `room:${defaultRoom}` : "caller");
  const [agenda, setAgenda] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<MeetingDTO | null>(null);
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);

  const team = useMemo(() => summonCandidates(self, roster, []), [self, roster]);
  const canSummon = isHigherManagement(caller.rank) && team.length > 0;
  const callerRoomName = places.find((option) => option.key === caller.room)?.name ?? "office";

  const options = useMemo(() => {
    const pool =
      kind === "summon" ? team : kind === "smallTalk" ? smallTalkCandidates(self, roster) : discussionCandidates(self, roster);
    return pool.map((candidate) => ({ candidate, ...checkInvite(kind, self, candidate, team.map((t) => t.id)) }));
  }, [kind, self, roster, team]);

  const selected = picked.filter((id) => options.some((option) => option.candidate.id === id && option.ok));
  const selectedInvitee = selected.length ? byId.get(selected[0]) ?? null : null;
  const inviteeRoomName = selectedInvitee
    ? places.find((option) => option.key === selectedInvitee.room)?.name ?? "their office"
    : "the invitee's office";

  const placeChoices = [
    { value: "caller", label: `My place — ${callerRoomName}` },
    { value: "invitee", label: `The invitee's place — ${inviteeRoomName}` },
    ...places.map((option) => ({ value: `room:${option.key}`, label: `${option.name}${option.custom ? " (added room)" : ""}` })),
  ];

  function switchKind(next: DiscussionKind) {
    setKind(next);
    setStatus("idle");
    setMessage("");
    // Small talks default to the caller's own spot; meetings default to the Scrum room.
    if (defaultRoom) setPlace(`room:${defaultRoom}`);
    else setPlace(next === "smallTalk" ? "caller" : "room:scrum");
  }

  function toggle(id: number) {
    setStatus("idle");
    setMessage("");
    setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]));
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (status === "sending") return;
    if (!selected.length) {
      setStatus("error");
      setMessage("Choose at least one bot to bring in.");
      return;
    }
    if (agenda.trim().length < 10) {
      setStatus("error");
      setMessage("Describe the agenda in at least 10 characters.");
      return;
    }
    setStatus("sending");
    setMessage("");
    try {
      const placeBody = place.startsWith("room:")
        ? { kind: "room", room: place.slice(5) }
        : { kind: place === "invitee" ? "invitee" : "caller" };
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, inviteeIds: selected, agenda: agenda.trim(), place: placeBody }),
      });
      const data = (await res.json().catch(() => ({}))) as { meeting?: MeetingDTO; error?: string };
      if (!res.ok || !data.meeting) throw new Error(data.error || "The meeting could not be held.");
      const meeting = data.meeting;
      setPicked([]);
      setAgenda("");
      if (meeting.pendingRunId) {
        // Queued for the durable supervisor: nothing is held and nobody walks yet.
        setPendingRunId(meeting.pendingRunId);
        setResult(null);
        setStatus("ready");
        setMessage("Queued. Review the draft and confirm it below before the meeting is held.");
        router.refresh();
        return;
      }
      setPendingRunId(null);
      setResult(meeting);
      setStatus("ready");
      setMessage(
        meeting.source === "model"
          ? `Held in ${meeting.placeLabel} with ${meeting.sourceLabel}.`
          : `Held in ${meeting.placeLabel} with the local assistant.`,
      );
      onHeld?.(meeting, meeting.participantIds.filter((id) => id !== meeting.callerId));
      router.refresh();
    } catch (err) {
      setStatus("error");
      setMessage(
        err instanceof Error && !(err instanceof TypeError)
          ? err.message
          : "The meeting could not be held. Check your connection and try again.",
      );
    }
  }

  const kindIcon = kind === "summon" ? <Siren size={15} aria-hidden="true" /> : kind === "smallTalk" ? <Coffee size={15} aria-hidden="true" /> : <MessagesSquare size={15} aria-hidden="true" />;
  const submitLabel =
    kind === "summon" ? "Summon the team" : kind === "smallTalk" ? `Ask ${selected.length > 1 ? `${selected.length} bots` : "them"} over` : "Hold the discussion";

  return {
    kind, setKind, picked, setPicked, place, setPlace, agenda, setAgenda, status, setStatus,
    message, setMessage, result, setResult, pendingRunId, setPendingRunId, router, roster,
    self, byId, team, canSummon, callerRoomName, options, selected, selectedInvitee,
    inviteeRoomName, placeChoices, kindIcon, submitLabel, switchKind, toggle, submit, caller,
    callerSource, callerNote, agents, places, variant, defaultRoom, onHeld,
  };
}
