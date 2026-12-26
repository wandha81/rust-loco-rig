"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type SimContext } from "@/features/workspace";
import { type EmployeeWorkstationProjection, type SmartWorkstationData } from "@/features/employee";
import { type TourInput } from "@/features/workspace/ui/office/scene";
import { type VoicePhase } from "@/features/chat/ui/voice";
import { MOVE_KEYS, freshInput, type MoveKey, type PresenceSample } from "./employee-workstation-helpers";

export interface EmployeeWorkstationViewProps {
  projection: EmployeeWorkstationProjection;
  smartMode?: boolean;
  smartData?: SmartWorkstationData;
}

export type EmployeeWorkstationViewModel = ReturnType<typeof useEmployeeWorkstationView>;

/**
 * EmployeeWorkstationView state: sim refs, room preferences, voice
 * phase, movement input, and presence reporting. Extracted verbatim
 * (slice 4bb); JSX lives in the workstation sections.
 */
export function useEmployeeWorkstationView({ projection, smartMode = false, smartData }: EmployeeWorkstationViewProps) {
  const { employee, bot, layout, workspaceLabel } = projection;
  const simRef = useRef({ minute: 10 * 60, speed: 1 });
  const ctxRef = useRef<SimContext>({ projects: [], scrumOverride: null, liveMeeting: null });
  const [chatOpen, setChatOpen] = useState(false);
  const [roomPreferences, setRoomPreferences] = useState(smartData?.preferences);
  const roomPreferencesRef = useRef(smartData?.preferences);
  const saveRoomPreferences = useCallback(async (next: NonNullable<typeof roomPreferences>) => {
    const previous = roomPreferencesRef.current;
    roomPreferencesRef.current = next;
    setRoomPreferences(next);
    try {
      const response = await fetch("/api/employee/smart-workstation/preferences", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("Workstation preferences could not be saved.");
      return true;
    } catch {
      if (roomPreferencesRef.current === next && previous) {
        roomPreferencesRef.current = previous;
        setRoomPreferences(previous);
      }
      return false;
    }
  }, []);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [view, setView] = useState<TourInput["view"]>("third");
  /** Publishing stops (and remote avatars withdraw) when the server says the presence API is unavailable. */
  const [presenceBlocked, setPresenceBlocked] = useState(false);
  const inputRef = useRef<TourInput>(freshInput("third"));
  const sampleRef = useRef<PresenceSample | null>(null);

  const onPresenceTick = useCallback((sample: PresenceSample) => {
    sampleRef.current = sample;
  }, []);

  const press = (key: MoveKey, pressed: boolean) => {
    inputRef.current[key] = pressed;
  };
  const chooseView = (next: TourInput["view"]) => {
    setView(next);
    inputRef.current.view = next;
  };

  useEffect(() => {
    const input = inputRef.current;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setChatOpen(false);
      if (smartMode) return;
      const keyToInput: Record<string, MoveKey> = {
        w: "forward",
        arrowup: "forward",
        s: "backward",
        arrowdown: "backward",
        a: "left",
        d: "right",
        arrowleft: "turnLeft",
        arrowright: "turnRight",
      };
      const action = keyToInput[event.key.toLowerCase()];
      if (!action) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      event.preventDefault();
      input[action] = true;
    }
    const onKeyUp = (event: KeyboardEvent) => {
      const keyToInput: Record<string, MoveKey> = {
        w: "forward",
        arrowup: "forward",
        s: "backward",
        arrowdown: "backward",
        a: "left",
        d: "right",
        arrowleft: "turnLeft",
        arrowright: "turnRight",
      };
      const action = keyToInput[event.key.toLowerCase()];
      if (action) input[action] = false;
    };
    const onBlur = () => {
      for (const key of MOVE_KEYS) input[key] = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      for (const key of MOVE_KEYS) input[key] = false;
    };
  }, [smartMode]);

  // Heartbeat: publish where this employee (and their bot) is, so everyone on the floor sees them.
  useEffect(() => {
    if (presenceBlocked || smartMode) return;
    const id = window.setInterval(() => {
      const sample = sampleRef.current;
      if (!sample) return;
      void fetch("/api/employee/presence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(sample),
      }).then((res) => {
        if (res.status === 401 || res.status === 404 || res.status === 429) setPresenceBlocked(true);
      }).catch(() => {
        // Transient network error — next beat tries again.
      });
    }, 800);
    return () => window.clearInterval(id);
  }, [presenceBlocked, smartMode]);

  // Best-effort leave so colleagues stop seeing a ghost on sign-out or tab close.
  useEffect(
    () => () => {
      if (!smartMode) void fetch("/api/employee/presence", { method: "DELETE", credentials: "same-origin", keepalive: true }).catch(() => {});
    },
    [smartMode],
  );

  const botFirstName = bot.name.split(" ")[0] ?? bot.name;
  const sceneAgents = useMemo(() => [bot], [bot]); // Stable refs so the scene effect does not rebuild every render, e.g. each step of a voice turn.
  const workstation = useMemo(
    () => ({
      agentId: bot.id,
      employee: {
        name: employee.fullName,
        gender: employee.gender,
        shirtColor: employee.shirtColor,
        hairColor: employee.hairColor,
        accent: employee.accent,
      },
      walk: { inputRef },
      onPresenceTick,
    }),
    [bot.id, employee.fullName, employee.gender, employee.shirtColor, employee.hairColor, employee.accent, onPresenceTick, inputRef],
  );

  return {
    chatOpen, setChatOpen, roomPreferences, setRoomPreferences, voicePhase, setVoicePhase,
    view, setView, presenceBlocked, setPresenceBlocked, employee, bot, layout, workspaceLabel,
    simRef, ctxRef, roomPreferencesRef, saveRoomPreferences, inputRef, sampleRef,
    onPresenceTick, press, chooseView, botFirstName, sceneAgents, workstation, projection,
    smartMode, smartData,
  };
}
