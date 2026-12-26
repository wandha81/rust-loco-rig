import { ROOMS } from "@/features/workspace";
import type { Workspace } from "@/features/workspace";

/**
 * Meeting-place options for booking forms. Extracted from `lib/data.ts`
 * (WP6 slice 6i); the place vocabulary lives in `meetings/domain/invitation`.
 */

/**
 * Rooms a meeting can be booked into, with display names. Kept here so every page
 * that renders a meeting renders the same place names — including custom rooms.
 */
export function meetingPlaceOptions(workspace: Pick<Workspace, "officeLayout">): { key: string; name: string; custom: boolean }[] {
  const builtIn = ["ceo", "csuite", "mgmt", "scrum", "employees", "lobby"];
  return [
    ...builtIn.map((key) => ({ key, name: ROOMS[key]?.name ?? key, custom: false })),
    ...(workspace.officeLayout.customRooms ?? []).map((room) => ({ key: room.id, name: room.name, custom: true })),
  ];
}

