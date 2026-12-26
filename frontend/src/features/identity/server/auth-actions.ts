"use server";

import {
  changeWorkspacePassword,
  signIn,
  signOut,
  updateEnterpriseName,
  type AuthActionState,
} from "../application/auth";
import { authRepository } from "../infrastructure/auth";

/** Public login action. The refusal is identical for every credential mismatch. */
export async function signInAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  return signIn(
    {
      enterpriseName: formData.get("enterpriseName"),
      username: formData.get("username"),
      password: formData.get("password"),
      next: formData.get("next"),
    },
    authRepository,
  );
}

/** Revoke only the current opaque session and clear its httpOnly cookie. */
export async function signOutAction(): Promise<void> {
  return signOut(authRepository);
}

/** Change the operator-editable enterprise label; the server resolves the account from its session. */
export async function updateEnterpriseNameAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  return updateEnterpriseName({ enterpriseName: formData.get("enterpriseName") }, authRepository);
}

/** Change the password, then issue a fresh session after the old sessions are revoked. */
export async function changeWorkspacePasswordAction(_previous: AuthActionState, formData: FormData): Promise<AuthActionState> {
  return changeWorkspacePassword(
    {
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
      enterpriseName: formData.has("enterpriseName") ? formData.get("enterpriseName") : undefined,
      next: formData.get("next"),
    },
    authRepository,
  );
}
