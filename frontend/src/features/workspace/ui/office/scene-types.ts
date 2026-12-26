import type { BotModelMap } from "@/features/agents/ui/bot-model-store";
import type { TourAgentDTO } from "@/features/agents";
import type { OfficeLayoutConfig, OfficeObjectHref } from "@/features/workspace";
import type { OfficeBotMovement } from "@/features/workspace";
import type { SimContext } from "@/features/workspace";

/** Public option/result contracts for the office scene (see scene.ts renderer). */
export interface OfficeApi {
  dispose(): void;
  setSelected(id: number | null): void;
  setActiveRoom(key: string | null): void;
  setChattingAgent(id: number | null): void;
  setBotModels(overrides: BotModelMap): void;
  focusRoom(key: string): void;
  /** Frames a custom (user-added) room, which has no fixed room definition. */
  focusArea(id: string): void;
  focusAgent(id: number): void;
  resetView(): void;
  zoom(factor: number): void;
  /** Replace the set of remote employees currently shown on the floor (empty list removes them). */
  setRemotePresences(list: RemotePresence[]): void;
}

export interface TourInput {
  view: "first" | "third";
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  turnLeft: boolean;
  turnRight: boolean;
}

export interface OfficeTourOptions {
  guideId: number;
  inputRef: { current: TourInput };
  onRoomEnter: (room: { id: string; name: string; description: string } | null) => void;
}

/**
 * Employee workstation mode (employee view). Adds a human avatar standing at the
 * assigned bot's desk and re-frames the camera behind their shoulder. Rendering only; it
 * carries no authority.
 */
export interface OfficeWorkstationOptions {
  /** The assigned bot — the workstation is its desk. */
  agentId: number;
  employee: {
    name: string;
    gender: string;
    shirtColor: string;
    hairColor: string;
    accent: string;
  };
  /**
   * Walk mode: the employee avatar becomes keyboard-movable (same input shape as the tour)
   * and the assigned bot accompanies them instead of sitting at the desk.
   */
  walk?: { inputRef: { current: TourInput } };
  /**
   * Called every frame while (and only while) walk mode is on, with the world positions of
   * the employee and of the accompanying bot. Used to publish presence; the callee is
   * expected to throttle any network traffic itself.
   */
  onPresenceTick?: (sample: {
    x: number;
    z: number;
    yaw: number;
    moving: boolean;
    botX: number;
    botZ: number;
    botYaw: number;
  }) => void;
}

/**
 * A signed-in employee somewhere else in the workspace, driving a live avatar in this scene.
 * Published by their workstation session; the office is one shared floor (MMORPG-style co-
 * presence), not a per-user instance. `key` is the account row id — never the employee uuid.
 */
export interface RemotePresence {
  key: number;
  fullName: string;
  gender: string;
  department: string;
  title: string;
  shirtColor: string;
  hairColor: string;
  accent: string;
  botId: number;
  botName: string;
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  botX: number;
  botZ: number;
  botYaw: number;
}

export interface OfficeOptions {
  agents: TourAgentDTO[];
  layout: OfficeLayoutConfig;
  getSim: () => { minute: number; speed: number };
  getCtx: () => SimContext;
  onPickAgent: (id: number) => void;
  onPickRoom: (key: string) => void;
  /** Clicking empty office floor when no bot or screen was hit. Optional for previews/tours. */
  onPickEmpty?: () => void;
  /** Clicking a custom room in the 3D view. Optional so the office page can ignore it. */
  onPickArea?: (id: string) => void;
  /**
   * Clicking a dashboard screen (a `large_tv` placed on the floor plan). Optional: the floor-plan
   * preview omits it, so its screens stay non-interactive. The href is already allowlisted.
   */
  onPickScreen?: (href: OfficeObjectHref) => void;
  onWalkReturned?: (walkId: number) => void;
  tour?: OfficeTourOptions;
  /** Employee view: pin the camera a desk and spawn the employee's avatar there. */
  workstation?: OfficeWorkstationOptions;
  reducedMotion: boolean;
  dressCodeStyle?: string;
  chattingAgentId?: number | null;
  modelOverrides?: BotModelMap;
  enableMicroSim?: boolean;
  /** Ambient movement preset for the bots. Defaults to the current behavior. */
  movement?: OfficeBotMovement;
  /** Bots work around the clock instead of going off shift. Defaults to the shift behavior. */
  alwaysOn?: boolean;
}
