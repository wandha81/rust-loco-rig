import type { EmployeeActionState } from "./state";

/**
 * The employee principal: sign-in, the forced password change and sign-out. Every rule that
 * needs a database, a cookie or a key derivation stays behind a port; the sequence, the single
 * refusal and the redirect targets live here.
 */

export type EmployeeDestination = "employee" | "smart-workstation" | "mod-workspace";

/** The account fields these use cases read; the row itself carries more. */
export interface EmployeeAccountRef {
  id: number;
  employeeId: string;
  agentId: number;
  isActive: boolean;
  mustChangePassword: boolean;
  passwordHash: string | null;
  passwordSalt: string | null;
}

export interface EmployeeSessionRef {
  accountId: number;
  employeeId: string;
}

export interface EmployeePrincipalPorts {
  enabled(): boolean;
  disabledMessage: string;
  /** One rate-limit slot for this attempt; a fault in the limiter fails closed. */
  allowLogin(): Promise<boolean>;
  /** A closed destination set; arbitrary paths from a form are never accepted. */
  destination(value: unknown): EmployeeDestination;
  /** The public workspace id, compared in constant time (and shaped before it is compared). */
  workspaceMatches(raw: string): Promise<boolean>;
  seed(): Promise<void>;
  /** Null when the id is not the accepted employee shape; the password check still runs. */
  findAccount(employeeId: string): Promise<EmployeeAccountRef | null>;
  passwordMatches(password: string, account: EmployeeAccountRef | null): boolean;
  /** False for a missing account and for a retired bot. */
  botUsable(account: EmployeeAccountRef | null): Promise<boolean>;
  accountBy(ref: EmployeeSessionRef): Promise<EmployeeAccountRef | null>;
  createSession(accountId: number): Promise<void>;
  logSignInFault(error: unknown): void;
  markSignedIn(accountId: number): Promise<void>;
  event(accountId: number, actor: "employee", action: "signed_in" | "password_changed", detail: string): Promise<void>;
  rotatePassword(accountId: number, password: string): Promise<void>;
  session(): Promise<EmployeeSessionRef | null>;
  revoke(): Promise<void>;
  passwordPath(employeeId: string, destination: EmployeeDestination): string;
  workstationPath(employeeId: string, destination: EmployeeDestination): string;
  signOutPath(destination: EmployeeDestination): string;
  /** Throws the framework's redirect; it never returns. */
  redirect(path: string): never;
}

/** One identical refusal for any mismatch, and always one scrypt derivation. */
export const EMPLOYEE_REFUSAL = "Those credentials do not match this workspace.";
export const EMPLOYEE_SIGN_IN_FAULT = "Sign-in is temporarily unavailable. Please try again.";
export const EMPLOYEE_PASSWORD_SHORT = "Use a password of at least 12 characters.";
export const EMPLOYEE_PASSWORD_MISMATCH = "The two new passwords do not match.";
export const EMPLOYEE_PASSWORD_REUSED = "Pick a new password that is different from your current one.";
export const EMPLOYEE_PASSWORD_WRONG = "Your current password is not correct.";

const MAX_PASSWORD_LENGTH = 256;
const NEW_PASSWORD_MIN = 12;
const NEW_PASSWORD_MAX = 1024;

export interface SignInForm {
  workspaceId: unknown;
  employeeId: unknown;
  password: unknown;
  returnTo: unknown;
}

export interface PasswordChangeForm {
  currentPassword: unknown;
  newPassword: unknown;
  confirmPassword: unknown;
  returnTo: unknown;
}

export async function signIn(form: SignInForm, ports: EmployeePrincipalPorts): Promise<EmployeeActionState> {
  if (!ports.enabled()) return { error: ports.disabledMessage };
  if (!(await ports.allowLogin())) return { error: EMPLOYEE_REFUSAL };

  const workspaceId = typeof form.workspaceId === "string" ? form.workspaceId.trim().toUpperCase() : "";
  const employeeId = typeof form.employeeId === "string" ? form.employeeId.trim().toLowerCase() : "";
  const password = typeof form.password === "string" && form.password.length <= MAX_PASSWORD_LENGTH ? form.password : "";
  const destination = ports.destination(form.returnTo);

  const workspaceMatches = await ports.workspaceMatches(workspaceId);
  await ports.seed();
  const account = await ports.findAccount(employeeId);
  const passwordMatches = ports.passwordMatches(password, account);
  const botUsable = await ports.botUsable(account);
  const accountValid = Boolean(account?.isActive && botUsable);
  if (!workspaceMatches || !passwordMatches || !accountValid || !account) {
    return { error: EMPLOYEE_REFUSAL };
  }

  try {
    await ports.createSession(account.id);
  } catch (error) {
    ports.logSignInFault(error);
    return { error: EMPLOYEE_SIGN_IN_FAULT };
  }
  await ports.markSignedIn(account.id);
  await ports.event(account.id, "employee", "signed_in", "Employee signed in to the workstation.");
  return ports.redirect(
    account.mustChangePassword
      ? ports.passwordPath(account.employeeId, destination)
      : ports.workstationPath(account.employeeId, destination),
  );
}

export async function changePassword(form: PasswordChangeForm, ports: EmployeePrincipalPorts): Promise<EmployeeActionState> {
  if (!ports.enabled()) return { error: ports.disabledMessage };
  const session = await ports.session();
  if (!session) return ports.redirect("/employee");

  const destination = ports.destination(form.returnTo);
  const currentPassword = typeof form.currentPassword === "string" ? form.currentPassword : "";
  const newPassword = typeof form.newPassword === "string" ? form.newPassword : "";
  const confirm = typeof form.confirmPassword === "string" ? form.confirmPassword : "";

  if (newPassword.length < NEW_PASSWORD_MIN || newPassword.length > NEW_PASSWORD_MAX) {
    return { error: EMPLOYEE_PASSWORD_SHORT };
  }
  if (newPassword !== confirm) return { error: EMPLOYEE_PASSWORD_MISMATCH };
  if (newPassword === currentPassword) return { error: EMPLOYEE_PASSWORD_REUSED };

  const account = await ports.accountBy(session);
  if (!account) return ports.redirect("/employee");
  if (!ports.passwordMatches(currentPassword, account)) return { error: EMPLOYEE_PASSWORD_WRONG };

  await ports.rotatePassword(account.id, newPassword);
  await ports.event(account.id, "employee", "password_changed", "Employee set a permanent password.");
  return ports.redirect(ports.workstationPath(session.employeeId, destination));
}

/** Sign out: revoke only the caller's employee session. */
export async function signOut(form: { returnTo: unknown }, ports: EmployeePrincipalPorts): Promise<void> {
  const destination = ports.destination(form.returnTo);
  await ports.revoke();
  return ports.redirect(ports.signOutPath(destination));
}
