import type { EmployeeWorkstationProjection, SmartRoomItem, SmartRoomItemType, SmartWorkstationPreferences } from "@/features/employee";
import type { AvatarAgent } from "@/features/workspace/ui/office/avatar-mesh";
import type { TourAgentDTO } from "@/features/agents";

/**
 * Shared types and constants for the smart virtual office scene:
 * room themes, item labels/footprints, and scene callback contracts.
 * Extracted from SmartVirtualOfficeScene (slice 4af).
 */
export const THEMES = {
  mint: { wall: 0xe0eee8, floor: 0xc3d5ca, trim: 0x6dbb9d, desk: 0x845f49, rug: 0xa6d6c0, screen: 0x43b99b },
  sky: { wall: 0xdceaf3, floor: 0xb9cedd, trim: 0x70aaca, desk: 0x715c50, rug: 0x9bc8e1, screen: 0x4c9ed2 },
  lilac: { wall: 0xe9e1f2, floor: 0xcfc4dd, trim: 0xa387c6, desk: 0x785e4c, rug: 0xc4a7e1, screen: 0x9b72ce },
  sunset: { wall: 0xf1e4d9, floor: 0xdcc9b8, trim: 0xd59368, desk: 0x765340, rug: 0xe8b28b, screen: 0xe38b58 },
} as const;

export const FAIRIES = [
  { name: "Moss", color: 0x53d6a6, wing: 0x9cf4db },
  { name: "Luma", color: 0xa985f5, wing: 0xd5b9ff },
  { name: "Pip", color: 0xffc45f, wing: 0xffe1a4 },
  { name: "Nix", color: 0x60c7ed, wing: 0xb0eaff },
  { name: "Bramble", color: 0xff8caf, wing: 0xffc5d4 },
  { name: "Glim", color: 0x8fda69, wing: 0xcaffaa },
] as const;

export const ITEM_LABELS: Record<SmartRoomItemType, string> = {
  desk: "Desk", monitor: "Monitor", tv: "Large TV", chair: "Chair", rug: "Rug",
  plant: "Potted plant", shelf: "Bookcase", desktop: "Desktop tower", speaker: "Speaker",
  keyboard: "Keyboard", mouse: "Mouse", lamp: "Floor lamp", book: "Book", vase: "Vase",
};
export interface Props {
  employee: EmployeeWorkstationProjection["employee"];
  orchestrator: TourAgentDTO;
  preferences: SmartWorkstationPreferences;
  onPreferencesChange(preferences: SmartWorkstationPreferences): Promise<boolean>;
  editorMode?: boolean;
  chatting?: boolean;
}

export interface SceneCallbacks {
  onItemClick(id: string, clientX: number, clientY: number): void;
  onFloorClick(x: number, z: number): void;
}
export interface ContextMenuState { item: SmartRoomItem; x: number; y: number }
export interface FloorplanDrag {
  id: string;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startX: number;
  startZ: number;
  rect: { left: number; top: number; width: number; height: number };
}
export const ITEM_FOOTPRINTS: Record<SmartRoomItemType, { width: number; depth: number }> = {
  desk: { width: 3.25, depth: 1.15 }, monitor: { width: 1.85, depth: 0.24 }, tv: { width: 2.45, depth: 0.5 },
  chair: { width: 0.9, depth: 1.05 }, rug: { width: 3.8, depth: 2.05 }, plant: { width: 0.52, depth: 0.52 },
  shelf: { width: 1.4, depth: 0.4 }, desktop: { width: 0.55, depth: 0.6 }, speaker: { width: 0.22, depth: 0.24 },
  keyboard: { width: 0.8, depth: 0.3 }, mouse: { width: 0.17, depth: 0.22 }, lamp: { width: 0.48, depth: 0.48 },
  book: { width: 0.3, depth: 0.22 }, vase: { width: 0.24, depth: 0.24 },
};
export function normalizeFloorRotation(degrees: number): number {
  const wrapped = ((degrees % 360) + 360) % 360;
  return wrapped > 180 ? wrapped - 360 : wrapped;
}

export const ITEM_MARKS: Record<SmartRoomItemType, string> = {
  desk: "DESK", monitor: "MON", tv: "TV", chair: "CHAIR", rug: "RUG", plant: "PLANT", shelf: "SHELF",
  desktop: "PC", speaker: "SPKR", keyboard: "KEYS", mouse: "MOUSE", lamp: "LAMP", book: "BOOK", vase: "VASE",
};
