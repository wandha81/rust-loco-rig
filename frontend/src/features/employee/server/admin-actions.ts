"use server";

import { revalidatePath } from "next/cache";
import {
  registerEmployeeAdmin,
  resetEmployeePasswordAdmin,
  setEmployeeActiveAdmin,
  type EmployeeRegistration,
  type RegisterEmployeeResult,
  type ResetEmployeePasswordResult,
} from "../application/admin";
import { employeeAdminDeps } from "./deps";

/**
 * Staff console: bind a human employee to a bot and mint one-time credentials. The owner-CEO
 * rule is re-checked inside the workstation library on every call (demo mode never qualifies).
 */
export async function registerEmployeeAction(input: EmployeeRegistration): Promise<RegisterEmployeeResult> {
  const result = await registerEmployeeAdmin(input, employeeAdminDeps);
  if (!result.ok) return result;
  revalidatePath("/agents");
  revalidatePath("/account");
  return result;
}

/** Staff console: rotate the one-time password and revoke every live employee session. */
export async function resetEmployeePasswordAction(accountId: number): Promise<ResetEmployeePasswordResult> {
  const result = await resetEmployeePasswordAdmin(accountId, employeeAdminDeps);
  if (!result.ok) return result;
  revalidatePath("/agents");
  revalidatePath("/account");
  return result;
}

/** Staff console: deactivate (revokes sessions atomically) or reactivate an employee account. */
export async function setEmployeeActiveAction(accountId: number, active: boolean): Promise<{ ok: boolean; error?: string }> {
  const result = await setEmployeeActiveAdmin(accountId, active, employeeAdminDeps);
  if (!result.ok) return result;
  revalidatePath("/agents");
  revalidatePath("/account");
  return result;
}
