import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import {db} from "@/platform/db/client";
import { agents, employeeAccounts } from "@/platform/db/schema/index";
import { ensureSeed } from "@/features/workspace/server/seed-actions";
import { constantTimeTextEqual } from "@/platform/auth/constant-time";
import { hashPassword, verifyPassword } from "@/platform/auth/password";
import { pruneRateLimitBuckets, requestRateLimitIdentity, takeRateLimitSlot } from "@/features/identity";
import { appendEmployeeEvent, getWorkspaceId } from "@/features/employee/infrastructure/admin";
import {
  EMPLOYEE_ID_PATTERN,
  createEmployeeSession,
  getEmployeeSession,
  revokeCurrentEmployeeSession,
} from "./session";
import { isEmployeeViewEnabled, EMPLOYEE_VIEW_DISABLED_MESSAGE } from "./employee-view";
import {
  employeePasswordPath,
  employeeWorkstationPath,
  parseEmployeeDestination,
} from "../domain/destination";

import { createLogger } from "@/platform/logging/logger";

const log = createLogger("features.employee.infrastructure.principal");
const MAX_LOGIN_ATTEMPTS = 12;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const WORKSPACE_ID_PATTERN = /^RWS-[A-Z2-7]{8}$/;

export const employeePrincipalRepository = {
  enabled: isEmployeeViewEnabled,
  disabledMessage: EMPLOYEE_VIEW_DISABLED_MESSAGE,
  async allowLogin() {
    try {
      const identity = await requestRateLimitIdentity("employee-login");
      const slot = await takeRateLimitSlot({ scope: "employee-login", identity, limit: MAX_LOGIN_ATTEMPTS, windowMs: LOGIN_WINDOW_MS });
      if (Math.random() < 0.01) await pruneRateLimitBuckets().catch(() => undefined);
      return slot.allowed;
    } catch {
      return false;
    }
  },
  destination: parseEmployeeDestination,
  async workspaceMatches(raw: string) {
    const expected = await getWorkspaceId();
    return WORKSPACE_ID_PATTERN.test(raw) && constantTimeTextEqual(raw, expected);
  },
  seed: ensureSeed,
  async findAccount(employeeId: string) {
    if (!EMPLOYEE_ID_PATTERN.test(employeeId)) return null;
    const [account] = await db.select().from(employeeAccounts).where(eq(employeeAccounts.employeeId, employeeId)).limit(1);
    return account ?? null;
  },
  passwordMatches(password: string, account: { passwordHash: string | null; passwordSalt: string | null } | null) {
    return verifyPassword(password, account?.passwordHash, account?.passwordSalt);
  },
  async botUsable(account: { agentId: number } | null) {
    if (!account) return false;
    const [bot] = await db.select({ id: agents.id, isRetired: agents.isRetired })
      .from(agents).where(eq(agents.id, account.agentId)).limit(1);
    return Boolean(bot && !bot.isRetired);
  },
  async accountBy(ref: { accountId: number }) {
    const [account] = await db.select().from(employeeAccounts).where(eq(employeeAccounts.id, ref.accountId)).limit(1);
    return account ?? null;
  },
  createSession: createEmployeeSession,
  logSignInFault(error: unknown) {
    log.error("employee_session_could_not_be_created", { error: error });
  },
  async markSignedIn(accountId: number) {
    await db.update(employeeAccounts).set({ lastSignInAt: new Date(), updatedAt: new Date() })
      .where(eq(employeeAccounts.id, accountId));
  },
  event: (accountId: number, actor: "employee", action: "signed_in" | "password_changed", detail: string) =>
    appendEmployeeEvent(accountId, actor, action, detail),
  async rotatePassword(accountId: number, password: string) {
    const { hash, salt } = hashPassword(password);
    await db.update(employeeAccounts)
      .set({ passwordHash: hash, passwordSalt: salt, mustChangePassword: false, updatedAt: new Date() })
      .where(eq(employeeAccounts.id, accountId));
  },
  session: getEmployeeSession,
  revoke: revokeCurrentEmployeeSession,
  passwordPath: employeePasswordPath,
  workstationPath: employeeWorkstationPath,
  signOutPath(destination: "employee" | "smart-workstation" | "mod-workspace") {
    if (destination === "smart-workstation") return "/smart-workstation";
    if (destination === "mod-workspace") return "/mod-workspace";
    return "/employee";
  },
  redirect,
};
