export { VISIT_PURPOSES, toVisitor, type VisitorDTO, type VisitorLogRecord } from "./domain/visitor";
export { validateDepartments, type DepartmentDTO } from "./domain/departments";
export { validateOrganizationUnits, type OrganizationDTO } from "./domain/organizations";
export {
  applyDepartmentChanges,
  refuseOccupiedRemovals,
  type DepartmentWriter,
  type SettingsRepository,
} from "./application/settings";
export type { DressCodeDTO, DressCodeStyle } from "./domain/dress-code";
export { ENTERPRISE_SCOPES, type EnterpriseMode, type EnterpriseResetDTO, type EnterpriseScope } from "./domain/enterprise-types";

export {
  CEO_TABLE, DINING_TABLES, ROOMS, ROOM_MARKERS, SCRUM_CENTER, SMOKE_BIN, WALLS, type Pt, type Spot,
} from "./domain/rooms";
export {
  DEFAULT_SCREEN_HREF, DEFAULT_WALLS, EDITABLE_ROOMS, MAX_SLOTS_PER_ROOM, OFFICE_DECORATION_TYPES,
  OFFICE_OBJECT_HREF_LABELS, OFFICE_OBJECT_HREFS, OFFICE_OBJECT_TYPES, ROOM_LABELS, WALL_KIND_LABELS,
  WALL_KINDS, WALL_SIDES, isOfficeObjectHref, isSlotRoom, normalizeWalls, objectScreenHref,
  type CustomRoomPlacement, type DeskPlacement, type DeskSlot, type EditableRoomKey, type OfficeDecorationPlacement,
  type OfficeDecorationType, type OfficeLayoutConfig, type OfficeObjectHref, type OfficeObjectPlacement,
  type OfficeObjectType, type RoomPlacement, type SlotRoomKey, type WallKind, type WallSide,
} from "./domain/floor-plan";
export { defaultOfficeLayout, doorOffsetLimit, normalizeOfficeLayout, validateOfficeLayout } from "./domain/office-layout";
export {
  WORKSTATION_COMPONENTS, isWorkstationRoom, nextSlotPosition, roomDoorOutside, roomWorkstationLabel,
  slotCoordinatesAtWorld, slotCount, slotSeat, slotWorldPoint, slotsFor, workstationRoomKeys, worldSlots,
} from "./domain/office-slots";
export {
  CLEAN_START_INPUT_REFUSAL,
  CLEAN_START_OWNER_REFUSAL,
  startCleanEnterprise,
} from "./application/clean-start";
export type { CleanStartDeps, CleanStartScope } from "./application/clean-start";
export {
  normalizeYaw,
  parsePresenceSample,
  PRESENCE_BOUNDS,
  PRESENCE_TTL_MS,
} from "./domain/presence";
export type { PresenceSample, RemotePresence } from "./domain/presence";
export type { ConfigUpdateInput } from "./domain/rimora-config-types";
export type { VisitorManageInput } from "./domain/rimora-visitor-types";
export type { Workspace } from "./application/workspace-view";
export {
  BREAKFAST_MINUTES, DINNER_MINUTES, EXEC_SYNC, FLOOR_WALK, HUDDLE_MINUTES, OFFICE_WALK_POINTS,
  STANDUP_MINUTES, activityAt, dayBlocks, fmtDuration, fmtMin, parseTime, planShift,
  type Activity, type ActivityKind, type ActivityOptions, type DayBlock, type LiveWalk,
  type ShiftPlan, type SimAgentFields, type SimContext, type SimLiveMeeting, type SimProject,
} from "./domain/schedule";
export {
  DEFAULT_OFFICE_BOT_MOVEMENT, OFFICE_BOT_MOVEMENT_ENV, OFFICE_BOT_MOVEMENT_PRESETS,
  officeBotMovement, officeBotMovementAllowsSchedule, officeBotMovementPreset, parseOfficeBotMovement,
  type OfficeBotMovement, type OfficeBotMovementPreset,
} from "./domain/movement";
export {
  BOT_MIN_DISTANCE, BOT_RADIUS, YIELD_CAMP_RANGE, YIELD_LEADER_RANGE, YIELD_RANGE, YIELD_TIMEOUT_SECONDS,
  gatherSpots, moveBlocked, pointClearOfRects, pushOutOfRects, safeCompanionTarget, segmentHitsRect,
  separateBodies, shouldYieldStep,
  type BotBody, type ObstacleRect, type ResolvedBody, type RoomBounds, type YieldPeer, type YieldSelf,
} from "./domain/collision";
export { OFFICE_BOT_ALWAYS_ON_ENV, officeBotAlwaysOn, parseOfficeBotAlwaysOn } from "./domain/office-hours";
