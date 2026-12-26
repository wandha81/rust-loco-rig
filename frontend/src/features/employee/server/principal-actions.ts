"use server";

import { signIn, changePassword, signOut } from "../application/principal";
import type { EmployeeActionState } from "../application/state";
import { employeePrincipalRepository } from "../infrastructure/principal";

/** Employee sign-in. */
export async function employeeSignInAction(_previous: EmployeeActionState, formData: FormData): Promise<EmployeeActionState> {
  return signIn(
    {
      workspaceId: formData.get("workspaceId"),
      employeeId: formData.get("employeeId"),
      password: formData.get("password"),
      returnTo: formData.get("returnTo"),
    },
    employeePrincipalRepository,
  );
}

/** Password change forced on first sign-in (and reachable after a reset). */
export async function employeePasswordChangeAction(_previous: EmployeeActionState, formData: FormData): Promise<EmployeeActionState> {
  return changePassword(
    {
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
      returnTo: formData.get("returnTo"),
    },
    employeePrincipalRepository,
  );
}

/** Sign out: revoke only the caller's employee session. */
export async function employeeSignOutAction(formData: FormData): Promise<void> {
  return signOut({ returnTo: formData.get("returnTo") }, employeePrincipalRepository);
}
