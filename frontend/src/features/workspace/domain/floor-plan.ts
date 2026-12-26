export const EDITABLE_ROOMS = ["ceo", "csuite", "mgmt", "scrum", "employees", "lobby", "cafeteria", "restaurant"] as const;
export type EditableRoomKey = (typeof EDITABLE_ROOMS)[number];

export const OFFICE_OBJECT_TYPES = [
  "large_tv",
  "round_table",
  "conference_table",
  "rectangular_table",
  "chair",
  "laptop",
  "computer",
] as const;
export type OfficeObjectType = (typeof OFFICE_OBJECT_TYPES)[number];

/**
 * The internal pages a placed dashboard screen may open. The list is enforced server-side by
 * `validateOfficeLayout`, so a screen can never point at an arbitrary URL.
 */
export const OFFICE_OBJECT_HREFS = [
  "/management",
  "/finance",
  "/dashboard",
  "/audit",
  "/notifications",
  "/chats",
  "/skills",
  "/contexts",
  "/organization",
  "/visitors",
] as const;
export type OfficeObjectHref = (typeof OFFICE_OBJECT_HREFS)[number];
/** A dashboard screen saved without a target opens the management dashboard. */
export const DEFAULT_SCREEN_HREF: OfficeObjectHref = "/management";
export const OFFICE_OBJECT_HREF_LABELS: Record<OfficeObjectHref, string> = {
  "/management": "Management dashboard",
  "/finance": "Finance",
  "/dashboard": "Project dashboard",
  "/audit": "Audit log",
  "/notifications": "Notifications",
  "/chats": "Conversations",
  "/skills": "Skills library",
  "/contexts": "Context documents",
  "/organization": "Organization chart",
  "/visitors": "Visitor log",
};
export const isOfficeObjectHref = (value: unknown): value is OfficeObjectHref =>
  typeof value === "string" && (OFFICE_OBJECT_HREFS as readonly string[]).includes(value);
/** The page a placed screen opens; a missing or unknown href falls back to the management dashboard. */
export const objectScreenHref = (object: { href?: unknown }): OfficeObjectHref =>
  isOfficeObjectHref(object.href) ? object.href : DEFAULT_SCREEN_HREF;

/** A room wall can be left solid, glazed to the floor (glass), or solid with a glazed band (window). */
export const WALL_KINDS = ["solid", "window", "glass"] as const;
export type WallKind = (typeof WALL_KINDS)[number];
export type WallSide = "north" | "south" | "east" | "west";
export const WALL_SIDES: WallSide[] = ["north", "south", "east", "west"];
export type WallKinds = Record<WallSide, WallKind>;
export const WALL_KIND_LABELS: Record<WallKind, string> = {
  solid: "Solid wall",
  window: "Window",
  glass: "Glass wall",
};
export const DEFAULT_WALLS: WallKinds = { north: "solid", south: "solid", east: "solid", west: "solid" };

export const isWallKind = (value: unknown): value is WallKind => typeof value === "string" && (WALL_KINDS as readonly string[]).includes(value);

/** Tolerant decoder for a saved wall set; anything unrecognised falls back to a solid wall. */
export function normalizeWalls(input: unknown): WallKinds {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    north: isWallKind(raw.north) ? raw.north : "solid",
    south: isWallKind(raw.south) ? raw.south : "solid",
    east: isWallKind(raw.east) ? raw.east : "solid",
    west: isWallKind(raw.west) ? raw.west : "solid",
  };
}

export interface RoomPlacement {
  /** Room center in the floor plan's x/z coordinate system. */
  x: number;
  z: number;
  width: number;
  depth: number;
  /** Door center as a fraction of room width, measured from the room center. */
  doorOffset: number;
}

export interface CustomRoomPlacement extends RoomPlacement {
  id: string;
  name: string;
  doorSide: "north" | "south" | "east" | "west";
  /** Glass and window treatment per wall. Missing means all solid. */
  walls?: WallKinds;
}

export interface OfficeObjectPlacement {
  id: string;
  room: string;
  type: OfficeObjectType;
  /** Position as a fraction of room width/depth, from -0.5 to 0.5. */
  x: number;
  z: number;
  rotation: number;
  /** The page a `large_tv` opens when its screen is clicked in the 3D office. Screens only. */
  href?: OfficeObjectHref;
}

export interface DeskPlacement {
  /** Position in world-space metres. */
  x: number;
  z: number;
  /** Heading in degrees. */
  rotation: number;
}

export const OFFICE_DECORATION_TYPES = ["plant", "tree", "planter", "sofa", "round_table"] as const;
export type OfficeDecorationType = (typeof OFFICE_DECORATION_TYPES)[number];

export interface OfficeDecorationPlacement {
  id: string;
  type: OfficeDecorationType;
  /** Position in world-space metres, including the grounds outside rooms. */
  x: number;
  z: number;
  rotation: number;
  scale: number;
}

export interface OfficeLayoutConfig {
  rooms: Record<EditableRoomKey, RoomPlacement>;
  objects: OfficeObjectPlacement[];
  /** Freely placed landscaping and lounge props, in world-space metres. */
  decorations: OfficeDecorationPlacement[];
  /** Optional per-agent workstation overrides, keyed by agent ID. */
  desks: Record<string, DeskPlacement>;
  customRooms: CustomRoomPlacement[];
  /** Optional window / glass-wall treatment for the fixed rooms, keyed by room key. */
  wallKinds?: Partial<Record<EditableRoomKey, WallKinds>>;
  /**
   * One room's workstations, in the room's base-plan metres. The length of a room's list is that
   * room's capacity, and `agents.deskIndex` indexes into it. A missing room falls back to the
   * built-in seat list, so plans saved before workstations were editable still load.
   */
  slots: RoomSlots;
  /** Workstations in user-added rooms, stored as offsets from each room's center. */
  customSlots: Record<string, DeskSlot[]>;
}

export const ROOM_LABELS: Record<EditableRoomKey, string> = {
  ceo: "CEO office",
  csuite: "C-level offices",
  mgmt: "Management offices",
  scrum: "Scrum room",
  employees: "Employee offices",
  lobby: "Reception",
  cafeteria: "Cafeteria",
  restaurant: "Restaurant",
};

/**
 * Workstation slots are data, not code.
 *
 * A room's seats live in the saved `office_layout` setting under `slots`, as the room's own
 * base-plan metres (the coordinate system `ROOMS[key].desks` uses), so moving or resizing a
 * room on `/floorplan` carries its workstations with it exactly like the built-in desks did.
 * A bot still owns its seat through `agents.room` + `agents.deskIndex`, which is an index into
 * this list — so the number of workstations in a room *is* that room's capacity.
 *
 * The lobby keeps its fixed reception counter (the concierge is not seated through the roster),
 * and the cafeteria, restaurant, front door, smoking area and user-added rooms hold no home
 * workstations; they are venues. Live walking uses the wall-aware router in `ui/office/routing.ts`,
 * so a new seat is reached through the room's doorway. Each resolved `Spot` also carries `via`
 * waypoints (doorway → the seat's row) for the static plan graph in `office.ts`.
 */

export const SLOT_ROOMS = ["ceo", "csuite", "mgmt", "scrum", "employees"] as const;
export type SlotRoomKey = (typeof SLOT_ROOMS)[number];

export const isSlotRoom = (value: unknown): value is SlotRoomKey =>
  typeof value === "string" && (SLOT_ROOMS as readonly string[]).includes(value);

/** The most workstations a single room may hold, enforced by `validateOfficeLayout` and the actions. */
export const MAX_SLOTS_PER_ROOM = 12;

export const SLOT_ROOM_LABELS: Record<SlotRoomKey, string> = {
  ceo: "CEO office",
  csuite: "C-level offices",
  mgmt: "Management offices",
  scrum: "Scrum room",
  employees: "Employee offices",
};

/** One workstation in a room's base-plan metres. `rotation` is the seat's facing, in degrees. */
export interface DeskSlot {
  x: number;
  z: number;
  rotation: number;
}

export type RoomSlots = Record<SlotRoomKey, DeskSlot[]>;
export type WorkstationRoomKey = SlotRoomKey | string;
