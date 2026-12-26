import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  authenticateWorkspace,
  changeWorkspacePassword,
  CREDENTIALS_REFUSAL,
  updateWorkspaceEnterpriseName,
} from "./credentials";
import { createSession, requireSession, revokeCurrentSession } from "./session";
import { isAuthDisabled, safeNextPath } from "@/platform/auth/session-rules";
import { pruneRateLimitBuckets, requestRateLimitIdentity, takeRateLimitSlot } from "./rate-limit";

const MAX_LOGIN_ATTEMPTS = 12;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export const authRepository = {
  disabled: isAuthDisabled,
  async allowLogin() {
    try {
      const identity = await requestRateLimitIdentity("staff-login");
      const slot = await takeRateLimitSlot({ scope: "staff-login", identity, limit: MAX_LOGIN_ATTEMPTS, windowMs: LOGIN_WINDOW_MS });
      if (Math.random() < 0.01) await pruneRateLimitBuckets().catch(() => undefined);
      return slot.allowed;
    } catch {
      return false;
    }
  },
  credentialsRefusal: CREDENTIALS_REFUSAL,
  authenticate: authenticateWorkspace,
  createSession,
  revoke: revokeCurrentSession,
  session: (kind?: "must-change") => requireSession(kind === "must-change" ? { allowMustChangePassword: true } : undefined),
  rename: updateWorkspaceEnterpriseName,
  changePassword: changeWorkspacePassword,
  nextPath: safeNextPath,
  revalidate() {
    revalidatePath("/", "layout");
  },
  redirect,
};
