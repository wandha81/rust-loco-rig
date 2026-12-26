"use server";

import { staffAccess } from "@/features/identity";
import type { ActionResult } from "@/shared/result";
import type { Assignment, WorkstationUpdate } from "../application/seating";
import type { DepartmentDTO } from "../domain/departments";
import type { OfficeLayoutConfig } from "../domain/floor-plan";
import type { OrganizationDTO } from "../domain/organizations";
import type { VisitorDTO } from "../domain/visitor";
import { seatingRepository } from "../infrastructure/seating";
import { settingsRepository } from "../infrastructure/settings";
import { visitorRepository } from "../infrastructure/visitors";
import { seatingHandlers } from "./seating";
import { settingsHandlers, type DressCodeForm } from "./settings";
import { visitorHandlers, type CheckInForm } from "./visitors";

const seating = seatingHandlers(staffAccess, seatingRepository);
const settings = settingsHandlers(staffAccess, settingsRepository);
const visits = visitorHandlers(staffAccess, visitorRepository);

export async function checkInVisitor(input: CheckInForm): Promise<ActionResult<VisitorDTO>> {
  return visits.checkIn(input);
}

export async function checkOutVisitor(id: number): Promise<ActionResult<VisitorDTO>> {
  return visits.checkOut(id);
}

/** Reissue an unexpired or expired pass only while its visitor remains checked in. */
export async function reissueVisitorAccessCode(visitorId: number, accessHours?: number): Promise<ActionResult<{ accessExpiresAt: string }>> {
  return visits.reissue({ visitorId, accessHours });
}

export async function saveDepartments(input: DepartmentDTO[]): Promise<ActionResult> {
  return settings.saveDepartments(input);
}

export async function saveOrganizationUnits(input: OrganizationDTO[]): Promise<ActionResult> {
  return settings.saveOrganizationUnits(input);
}

export async function saveDressCodeDay(input: DressCodeForm): Promise<ActionResult> {
  return settings.saveDressCodeDay(input);
}

export async function removeDressCodeDay(dateValue: string): Promise<ActionResult> {
  return settings.removeDressCodeDay(dateValue);
}

export async function updateOfficeLayout(assignments: Assignment[]): Promise<ActionResult> {
  return seating.updateOfficeLayout(assignments);
}

export async function addWorkstation(room: string): Promise<ActionResult<WorkstationUpdate>> {
  return seating.addWorkstation(room);
}

export async function removeWorkstation(room: string): Promise<ActionResult<WorkstationUpdate>> {
  return seating.removeWorkstation(room);
}

export async function saveOfficeFloorplan(input: OfficeLayoutConfig): Promise<ActionResult> {
  return seating.saveOfficeFloorplan(input);
}
