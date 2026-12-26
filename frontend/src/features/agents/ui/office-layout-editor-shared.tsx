"use client";

import { WORKSTATION_COMPONENTS, normalizeWalls } from "@/features/workspace";
import type {
  DeskPlacement, OfficeDecorationType, OfficeLayoutConfig, OfficeObjectType, WallKind, WallSide,
} from "@/features/workspace";
/**
 * Shared leaves for the office layout editor: object/decoration
 * labels and marks, drag state, the workstation-components card, and
 * the wall finish notes drawn on the plan. Extracted verbatim (slice 4ah).
 */
export const OBJECT_LABELS: Record<OfficeObjectType, string> = {
  large_tv: "Large TV / dashboard",
  round_table: "Round table",
  conference_table: "Conference table",
  rectangular_table: "Rectangular table",
  chair: "Chair",
  laptop: "Laptop",
  computer: "Desktop computer",
};
export const OBJECT_MARKS: Record<OfficeObjectType, string> = {
  large_tv: "TV",
  round_table: "RT",
  conference_table: "CT",
  rectangular_table: "TB",
  chair: "CH",
  laptop: "LP",
  computer: "PC",
};
export const DECORATION_LABELS: Record<OfficeDecorationType, string> = {
  plant: "Plant",
  tree: "Tree",
  planter: "Planter",
  sofa: "Sofa",
  round_table: "Round table",
};
export const DECORATION_MARKS: Record<OfficeDecorationType, string> = {
  plant: "PL",
  tree: "TR",
  planter: "BX",
  sofa: "SF",
  round_table: "TB",
};

export interface DragState {
  kind: "room" | "resize" | "object" | "door" | "desk" | "slot" | "decoration";
  id: string;
  startX: number;
  startZ: number;
  x: number;
  z: number;
  width?: number;
  depth?: number;
  room?: string;
  rotation?: number;
}

export const clone = (value: OfficeLayoutConfig): OfficeLayoutConfig => structuredClone(value);

/** Lists the 4 standard workstation pieces (Office Desk, Office Chair, Office Laptop, Coffee Glass). */

export function WorkstationComponentsList() {
  return (
    <div className="mt-3 rounded-xl border border-line bg-surface/70 px-3 py-2.5">
      <div className="text-[11px] font-semibold text-ink-3">Workstation components</div>
      <ul className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px] font-medium text-ink-2">
        {WORKSTATION_COMPONENTS.map((part) => (
          <li key={part.name} className="flex items-center gap-1.5 rounded-lg border border-line/80 bg-paper px-2 py-1">
            <span aria-hidden="true">{part.icon}</span>
            <span>{part.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface DeskMarker extends DeskPlacement { id: number; name: string; isStaffWorkstation: boolean; }

/**
 * Draws a window/glass hint on the 2D plan so the CEO can see which walls are glazed
 * without saving first. Solid walls draw nothing.
 */
export function WallNotes({
  walls,
  x,
  z,
  width,
  depth,
  doorOnTop,
}: {
  walls: Record<WallSide, WallKind>;
  x: number;
  z: number;
  width: number;
  depth: number;
  doorOnTop?: boolean;
}) {
  const edges: { side: WallSide; x1: number; y1: number; x2: number; y2: number }[] = [
    { side: "north", x1: x, y1: z, x2: x + width, y2: z },
    { side: "south", x1: x, y1: z + depth, x2: x + width, y2: z + depth },
    { side: "west", x1: x, y1: z, x2: x, y2: z + depth },
    { side: "east", x1: x + width, y1: z, x2: x + width, y2: z + depth },
  ];
  return (
    <g pointerEvents="none">
      {edges.map(({ side, x1, y1, x2, y2 }) => {
        const kind = walls[side];
        if (kind === "solid") return null;
        // The corridor-facing door wall keeps its opening visible.
        if (doorOnTop && side === "south") return null;
        return (
          <line
            key={side}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={kind === "glass" ? "#327cc2" : "#7fb7d9"}
            strokeWidth={0.16}
            strokeDasharray={kind === "glass" ? "0.5 0.18" : "0.18 0.18"}
            strokeLinecap="round"
          />
        );
      })}
    </g>
  );
}
