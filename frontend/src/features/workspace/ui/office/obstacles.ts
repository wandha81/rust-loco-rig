/**
 * Office layout obstacles (extracted from `routing.ts`): room/world
 * transforms and structural + prop rects the router and tours avoid.
 */
import { EDITABLE_ROOMS, isSlotRoom, type OfficeLayoutConfig } from "../../domain/floor-plan";
import { slotWorldPoint, slotsFor } from "../../domain/office-slots";
import { CEO_TABLE, DINING_TABLES, ROOMS, WALLS, type Pt } from "../../domain/rooms";
import { segmentHitsRect } from "../../domain/collision";
import type { TourAgentDTO } from "@/features/agents";

export const HALF_WALL = 0.12;

export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }

export const segmentIntersectsRect = segmentHitsRect;

function transformRoomPoint(layout: OfficeLayoutConfig, key: typeof EDITABLE_ROOMS[number], x: number, z: number): Pt {
  const rect = ROOMS[key].rect!;
  const room = layout.rooms[key];
  return [room.x + ((x - (rect[0] + rect[2]) / 2) / (rect[2] - rect[0])) * room.width,
    room.z + ((z - (rect[1] + rect[3]) / 2) / (rect[3] - rect[1])) * room.depth];
}

interface LayoutObstacles {
  /** Structural walls: room shells (split around their doors) and the fixed corridor partitions. */
  structural: Rect[];
  /** Desks, tables and furniture — routing avoids these; bots may brush them. */
  props: Rect[];
}

function layoutObstacles(layout: OfficeLayoutConfig, agents: TourAgentDTO[]): LayoutObstacles {
  const structural: Rect[] = [];
  const props: Rect[] = [];
  const addObstacle = (x: number, z: number, halfX: number, halfZ: number, rotation = 0, clearance = 0.28) => {
    const angle = rotation;
    const expandedX = Math.abs(Math.cos(angle)) * halfX + Math.abs(Math.sin(angle)) * halfZ + clearance;
    const expandedZ = Math.abs(Math.sin(angle)) * halfX + Math.abs(Math.cos(angle)) * halfZ + clearance;
    props.push({ minX: x - expandedX, maxX: x + expandedX, minZ: z - expandedZ, maxZ: z + expandedZ });
  };
  for (const key of EDITABLE_ROOMS) {
    const room = layout.rooms[key];
    const left = room.x - room.width / 2;
    const right = room.x + room.width / 2;
    const top = room.z - room.depth / 2;
    const bottom = room.z + room.depth / 2;
    const doorX = room.x + room.doorOffset * room.width;
    const gapHalf = Math.max(0.25, Math.min(0.9, room.width * 0.15) - 0.24);
    const lowerSideFacesCorridor = ["employees", "lobby", "cafeteria", "restaurant"].includes(key);
    const doorZ = lowerSideFacesCorridor ? top : bottom;

    // Vertical side walls have no door opening.
    structural.push(
      { minX: left - HALF_WALL, maxX: left + HALF_WALL, minZ: top - HALF_WALL, maxZ: bottom + HALF_WALL },
      { minX: right - HALF_WALL, maxX: right + HALF_WALL, minZ: top - HALF_WALL, maxZ: bottom + HALF_WALL },
    );

    // North/south walls are split around the room's actual door opening.
    for (const edgeZ of [top, bottom]) {
      const gaps: [number, number][] = [];
      if (edgeZ === doorZ) gaps.push([doorX - gapHalf, doorX + gapHalf]);
      // The lobby also has a permanent public entrance on its south wall.
      if (key === "lobby" && edgeZ === bottom) gaps.push([2 - 1.3 + HALF_WALL, 2 + 1.3 - HALF_WALL]);
      if (key === "cafeteria" && edgeZ === bottom && 9.5 >= left && 9.5 <= right) gaps.push([9.5 - 0.95 + HALF_WALL, 9.5 + 0.95 - HALF_WALL]);
      gaps.sort((a, b) => a[0] - b[0]);
      const segments: [number, number][] = [];
      let cursor = left;
      for (const [gapStart, gapEnd] of gaps) {
        const start = Math.max(left, gapStart);
        const end = Math.min(right, gapEnd);
        if (start > cursor) segments.push([cursor, start]);
        cursor = Math.max(cursor, end);
      }
      if (cursor < right) segments.push([cursor, right]);
      for (const [x0, x1] of segments) {
        if (x1 - x0 <= 0) continue;
        structural.push({ minX: x0 - HALF_WALL, maxX: x1 + HALF_WALL, minZ: edgeZ - HALF_WALL, maxZ: edgeZ + HALF_WALL });
      }
    }
  }

  for (const room of layout.customRooms ?? []) {
    const left = room.x - room.width / 2;
    const right = room.x + room.width / 2;
    const top = room.z - room.depth / 2;
    const bottom = room.z + room.depth / 2;
    const horizontalDoor = room.doorSide === "north" || room.doorSide === "south";
    const doorCenter = horizontalDoor ? room.x + room.doorOffset * room.width : room.z + room.doorOffset * room.depth;
    const gapHalf = Math.max(0.25, (horizontalDoor ? Math.min(0.9, room.width * 0.15) : Math.min(0.9, room.depth * 0.15)) - 0.24);
    const addHorizontal = (z: number, hasDoor: boolean) => {
      const gapStart = hasDoor ? doorCenter - gapHalf : right;
      const gapEnd = hasDoor ? doorCenter + gapHalf : right;
      if (gapStart > left) structural.push({ minX: left - HALF_WALL, maxX: Math.min(right, gapStart) + HALF_WALL, minZ: z - HALF_WALL, maxZ: z + HALF_WALL });
      if (gapEnd < right) structural.push({ minX: Math.max(left, gapEnd) - HALF_WALL, maxX: right + HALF_WALL, minZ: z - HALF_WALL, maxZ: z + HALF_WALL });
    };
    const addVertical = (x: number, hasDoor: boolean) => {
      const gapStart = hasDoor ? doorCenter - gapHalf : bottom;
      const gapEnd = hasDoor ? doorCenter + gapHalf : bottom;
      if (gapStart > top) structural.push({ minX: x - HALF_WALL, maxX: x + HALF_WALL, minZ: top - HALF_WALL, maxZ: Math.min(bottom, gapStart) + HALF_WALL });
      if (gapEnd < bottom) structural.push({ minX: x - HALF_WALL, maxX: x + HALF_WALL, minZ: Math.max(top, gapEnd) - HALF_WALL, maxZ: bottom + HALF_WALL });
    };
    addHorizontal(top, room.doorSide === "north");
    addHorizontal(bottom, room.doorSide === "south");
    addVertical(left, room.doorSide === "west");
    addVertical(right, room.doorSide === "east");
  }

  for (const key of EDITABLE_ROOMS) {
    const baseRoom = ROOMS[key];
    const baseRect = baseRoom.rect!;
    const placement = layout.rooms[key];
    const scaleX = placement.width / (baseRect[2] - baseRect[0]);
    const scaleZ = placement.depth / (baseRect[3] - baseRect[1]);
    // Office rooms and the Scrum room read their workstations from the saved slot list; the
    // lobby keeps its fixed reception counter, which is not a roster seat.
    const seats = isSlotRoom(key)
      ? slotsFor(layout, key).map((slot) => ({ x: slot.x, z: slot.z, face: (slot.rotation * Math.PI) / 180 }))
      : baseRoom.desks.map((spot) => ({ x: spot.x, z: spot.z, face: spot.face }));
    for (const [index, spot] of seats.entries()) {
      const agent = key === "lobby" ? agents.find((item) => item.tier === "concierge") : agents.find((item) => item.room === key && item.deskIndex === index);
      const override = agent ? layout.desks[String(agent.id)] : undefined;
      const point = override ? [override.x, override.z] as Pt : transformRoomPoint(layout, key, spot.x, spot.z);
      const face = override ? override.rotation * Math.PI / 180 : spot.face;
      const isConciergeDesk = key === "lobby";
      // Staff workstations place the Office Chair at z = -0.22 and Office Desk centered at +0.55
      // in front of the bot's seat origin so seated Typing hands reach the Office Laptop cleanly.
      const deskOffset = isConciergeDesk ? 1.0 : 0.55;
      const tableX = point[0] + Math.sin(face) * deskOffset * (override ? 1 : scaleX);
      const tableZ = point[1] + Math.cos(face) * deskOffset * (override ? 1 : scaleZ);
      const halfWidth = (isConciergeDesk ? 1.5 : key === "ceo" ? 1.9 : key === "csuite" ? 1.6 : 1.5) / 2 * (override ? 1 : scaleX);
      const halfDepth = (isConciergeDesk ? 0.43 : 0.38) * (override ? 1 : scaleZ);
      // Keep the bot's seat origin (0, 0) strictly clear of the desk obstacle even if resized.
      const deskClearance = isConciergeDesk ? 0.28 : Math.min(0.12, 0.12 * (override ? 1 : scaleZ));
      addObstacle(tableX, tableZ, halfWidth, halfDepth, face, deskClearance);
    }
  }

  for (const room of layout.customRooms ?? []) {
    const slots = slotsFor(layout, room.id);
    slots.forEach((slot, index) => {
      const agent = agents.find((item) => item.room === room.id && item.deskIndex === index);
      const override = agent ? layout.desks[String(agent.id)] : undefined;
      const [x, z] = override ? [override.x, override.z] : slotWorldPoint(layout, room.id, slot);
      const face = override ? override.rotation * Math.PI / 180 : slot.rotation * Math.PI / 180;
      addObstacle(x + Math.sin(face) * 0.55, z + Math.cos(face) * 0.55, 0.75, 0.38, face, 0.12);
    });
  }

  const security = agents.find((agent) => agent.tier === "security");
  const securityPlacement = security ? layout.desks[String(security.id)] : undefined;
  const securityPoint: Pt = securityPlacement ? [securityPlacement.x, securityPlacement.z] : ROOMS.gate.stand[0] ? [ROOMS.gate.stand[0].x, ROOMS.gate.stand[0].z] : [3.9, 10.7];
  const securityAngle = securityPlacement ? securityPlacement.rotation * Math.PI / 180 : 0;
  addObstacle(securityPoint[0] + Math.cos(securityAngle) * 1.1, securityPoint[1] - Math.sin(securityAngle) * 1.1, 0.41, 0.31, securityAngle);

  const CEO_TABLE_POS = transformRoomPoint(layout, "ceo", CEO_TABLE[0], CEO_TABLE[1]);
  addObstacle(CEO_TABLE_POS[0], CEO_TABLE_POS[1], 0.8 * (layout.rooms.ceo.width / 9), 0.8 * (layout.rooms.ceo.depth / 8));
  for (const [key, tables] of Object.entries(DINING_TABLES) as ["cafeteria" | "restaurant", Pt[]][]) {
    for (const [x, z] of tables) {
      const [tx, tz] = transformRoomPoint(layout, key, x, z);
      const sx = layout.rooms[key].width / (ROOMS[key].rect![2] - ROOMS[key].rect![0]);
      const sz = layout.rooms[key].depth / (ROOMS[key].rect![3] - ROOMS[key].rect![1]);
      addObstacle(tx, tz, (key === "cafeteria" ? 0.6 : 0.5) * sx, (key === "cafeteria" ? 0.6 : 0.5) * sz);
    }
  }
  const scrumTable = transformRoomPoint(layout, "scrum", 11.4, -6.4);
  addObstacle(scrumTable[0], scrumTable[1], 0.42 * (layout.rooms.scrum.width / 10), 0.42 * (layout.rooms.scrum.depth / 8));

  const furnitureSize: Record<string, [number, number]> = {
    large_tv: [1.65, 0.18],
    round_table: [0.85, 0.85],
    conference_table: [1.5, 0.68],
    rectangular_table: [0.8, 0.45],
    chair: [0.38, 0.38],
  };
  for (const item of layout.objects) {
    const size = furnitureSize[item.type];
    if (!size) continue;
    const room = layout.rooms[item.room as (typeof EDITABLE_ROOMS)[number]] ?? layout.customRooms.find((entry) => entry.id === item.room);
    if (!room) continue;
    const x = room.x + item.x * room.width;
    const z = room.z + item.z * room.depth;
    const angle = item.rotation * Math.PI / 180;
    const halfX = Math.abs(Math.cos(angle)) * size[0] + Math.abs(Math.sin(angle)) * size[1] + 0.28;
    const halfZ = Math.abs(Math.sin(angle)) * size[0] + Math.abs(Math.cos(angle)) * size[1] + 0.28;
    props.push({ minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ });
  }
  return { structural, props };
}

/**
 * The fixed corridor partitions from the floor plan (`WALLS`), converted to the
 * same rectangle language as the room shells: each wall is sliced into segments
 * around its door gaps, exactly the way the scene draws it. These walls do not
 * move when a room is edited, and the router must not route through them either.
 */

function shellWallRects(): Rect[] {
  const rects: Rect[] = [];
  for (const w of WALLS) {
    const gaps = [...(w.gaps ?? [])].sort((a, b) => a[0] - b[0]);
    const segments: [number, number][] = [];
    let cursor = w.from;
    for (const [center, width] of gaps) {
      segments.push([cursor, center - width / 2]);
      cursor = center + width / 2;
    }
    segments.push([cursor, w.to]);
    for (const [a, b] of segments) {
      if (b - a < 0.05) continue;
      if (w.axis === "x") {
        rects.push({ minX: a - HALF_WALL, maxX: b + HALF_WALL, minZ: w.at - HALF_WALL, maxZ: w.at + HALF_WALL });
      } else {
        rects.push({ minX: w.at - HALF_WALL, maxX: w.at + HALF_WALL, minZ: a - HALF_WALL, maxZ: b + HALF_WALL });
      }
    }
  }
  return rects;
}

/**
 * One obstacle world shared by the router and the bots' collision checks, so a
 * routed leg and a movement step can never disagree about what is a wall:
 *
 *   - `structural` — room shells + fixed corridor partitions (bots may never enter);
 *   - `props`      — desks, tables and furniture (routing avoids them, crowding may brush);
 *   - `all`        — both, for the router's visibility tests (today's behaviour plus
 *                    the shell partitions).
 */

export function officeObstacleWorld(
  layout: OfficeLayoutConfig,
  agents: TourAgentDTO[],
): { structural: Rect[]; props: Rect[]; all: Rect[] } {
  const { structural, props } = layoutObstacles(layout, agents);
  const walls = [...structural, ...shellWallRects()];
  return { structural: walls, props, all: [...walls, ...props] };
}
