/**
 * The staff sign-in surface: sign-in, sign-out, the enterprise label and the password change.
 * The credential comparison, the session cookie and the cache tag stay behind ports; the
 * sequence, the demo refusals and the redirect target live here.
 */

export interface AuthActionState {
  error: string | null;
  success?: string;
}

export interface AuthPorts {
  /** Unauthenticated demo mode: every write refuses with its own message. */
  disabled(): boolean;
  /** One rate-limit slot; a fault in the limiter fails closed. */
  allowLogin(): Promise<boolean>;
  /** The library owns the comparison and answers with the same refusal for any mismatch. */
  credentialsRefusal: string;
  authenticate(input: { enterpriseName: unknown; username: unknown; password: unknown }):
    Promise<{ ok: true; userId: number } | { ok: false; error?: string }>;
  createSession(userId: number): Promise<void>;
  revoke(): Promise<void>;
  /** The current session; `must-change` also admits a first sign-in that must set a password. */
  session(kind?: "must-change"): Promise<{ userId: number }>;
  rename(userId: number, enterpriseName: unknown): Promise<{ ok: true } | { ok: false; error: string }>;
  changePassword(input: {
    userId: number;
    currentPassword: unknown;
    newPassword: unknown;
    confirmPassword: unknown;
    enterpriseName?: unknown;
  }): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Same-origin relative path or null; the library owns the rule. */
  nextPath(value: unknown): string | null;
  revalidate(): void;
  redirect(path: string): never;
}

export const AUTH_DEMO_SIGN_IN = "Sign-in is unavailable while unauthenticated demo mode is active.";
export const AUTH_DEMO_SETTINGS = "Workspace account settings are unavailable in unauthenticated demo mode.";
export const AUTH_DEMO_PASSWORD = "Password changes are unavailable in unauthenticated demo mode.";
export const AUTH_SIGN_IN_FAULT = "Sign-in is temporarily unavailable. Please try again.";
export const AUTH_SESSION_FAULT = "Your password was changed, but a new session could not be started. Sign in again.";
export const AUTH_NAME_UPDATED = "Workspace name updated.";

export async function signIn(
  form: { enterpriseName: unknown; username: unknown; password: unknown; next: unknown },
  ports: AuthPorts,
): Promise<AuthActionState> {
  if (ports.disabled()) return { error: AUTH_DEMO_SIGN_IN };
  if (!(await ports.allowLogin())) return { error: ports.credentialsRefusal };
  const attempt = await ports.authenticate({
    enterpriseName: form.enterpriseName,
    username: form.username,
    password: form.password,
  });
  if (!attempt.ok) return { error: attempt.error || ports.credentialsRefusal };
  try {
    await ports.createSession(attempt.userId);
  } catch {
    return { error: AUTH_SIGN_IN_FAULT };
  }
  ports.revalidate();
  return ports.redirect(ports.nextPath(form.next) ?? "/");
}

/** Revoke only the current opaque session and clear its httpOnly cookie. */
export async function signOut(ports: AuthPorts): Promise<void> {
  if (ports.disabled()) return ports.redirect("/");
  await ports.revoke();
  ports.revalidate();
  return ports.redirect("/login");
}

/** Change the operator-editable enterprise label; the account comes from the session. */
export async function updateEnterpriseName(
  form: { enterpriseName: unknown },
  ports: AuthPorts,
): Promise<AuthActionState> {
  if (ports.disabled()) return { error: AUTH_DEMO_SETTINGS };
  const session = await ports.session();
  const result = await ports.rename(session.userId, form.enterpriseName);
  if (!result.ok) return { error: result.error };
  ports.revalidate();
  return { error: null, success: AUTH_NAME_UPDATED };
}

/** Change the password, then issue a fresh session after the old sessions are revoked. */
export async function changeWorkspacePassword(
  form: { currentPassword: unknown; newPassword: unknown; confirmPassword: unknown; enterpriseName?: unknown; next: unknown },
  ports: AuthPorts,
): Promise<AuthActionState> {
  if (ports.disabled()) return { error: AUTH_DEMO_PASSWORD };
  const session = await ports.session("must-change");
  const result = await ports.changePassword({
    userId: session.userId,
    currentPassword: form.currentPassword,
    newPassword: form.newPassword,
    confirmPassword: form.confirmPassword,
    enterpriseName: form.enterpriseName,
  });
  if (!result.ok) return { error: result.error };
  try {
    await ports.createSession(session.userId);
  } catch {
    return { error: AUTH_SESSION_FAULT };
  }
  ports.revalidate();
  return ports.redirect(ports.nextPath(form.next) ?? "/");
}
