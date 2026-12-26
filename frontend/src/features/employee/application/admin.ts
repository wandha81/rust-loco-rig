/**
 * The owner-CEO's employee-access writes. The rule (owner-CEO only, one bot per employee,
 * one-time passwords, atomic session revocation) lives in the workstation library; these use
 * cases only project its result into the shapes the console renders.
 */

export interface EmployeeRegistration {
  agentId: number;
  fullName: string;
  gender: string;
  department?: string;
  title?: string;
  accent?: string;
}

export interface RegisteredEmployee {
  employeeId: string;
  initialPassword: string;
  fullName: string;
  botName: string;
}

export interface ResetEmployeePassword {
  employeeId: string;
  initialPassword: string;
  fullName: string;
}

export interface EmployeeAdminPorts {
  register(input: EmployeeRegistration): Promise<{ ok: true } & RegisteredEmployee | { ok: false; error: string }>;
  reset(accountId: number): Promise<{ ok: true } & ResetEmployeePassword | { ok: false; error: string }>;
  setActive(accountId: number, active: boolean): Promise<{ ok: true } | { ok: false; error: string }>;
}

export interface RegisterEmployeeResult {
  ok: boolean;
  error?: string;
  /** One-time credentials; shown exactly once in the browser, never persisted client-side. */
  credentials?: { employeeId: string; initialPassword: string; fullName: string; botName: string };
}

export interface ResetEmployeePasswordResult {
  ok: boolean;
  error?: string;
  credentials?: { employeeId: string; initialPassword: string; fullName: string };
}

/** Bind a human employee to a bot and return the one-time credentials once. */
export async function registerEmployeeAdmin(
  input: EmployeeRegistration,
  ports: EmployeeAdminPorts,
): Promise<RegisterEmployeeResult> {
  const result = await ports.register(input);
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    credentials: {
      employeeId: result.employeeId,
      initialPassword: result.initialPassword,
      fullName: result.fullName,
      botName: result.botName,
    },
  };
}

/** Rotate the one-time password; the library revokes every live employee session. */
export async function resetEmployeePasswordAdmin(
  accountId: number,
  ports: EmployeeAdminPorts,
): Promise<ResetEmployeePasswordResult> {
  const result = await ports.reset(accountId);
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    credentials: { employeeId: result.employeeId, initialPassword: result.initialPassword, fullName: result.fullName },
  };
}

/** Deactivate (revokes sessions atomically) or reactivate an employee account. */
export async function setEmployeeActiveAdmin(
  accountId: number,
  active: boolean,
  ports: EmployeeAdminPorts,
): Promise<{ ok: boolean; error?: string }> {
  const result = await ports.setActive(accountId, Boolean(active));
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true };
}
