/**
 * The public guest gateway. It can only mint a guest grant, never a staff session: a valid
 * admission redirects into the tour, and every failure (refused, thrown, or malformed) answers
 * with the same message so the form cannot be used to probe the visitor list.
 */

export interface GuestGatewayPorts {
  failureMessage: string;
  /** The library owns the code, name and gender comparison and the grant signing key. */
  admit(input: unknown): Promise<{ ok: true } | { ok: false }>;
  redirect(path: string): never;
}

export const GUEST_GATE_PATH = "/tour";

export async function guestGateway(
  input: unknown,
  ports: GuestGatewayPorts,
): Promise<{ error: string | null }> {
  try {
    const result = await ports.admit(input);
    if (!result.ok) return { error: ports.failureMessage };
  } catch {
    return { error: ports.failureMessage };
  }
  return ports.redirect(GUEST_GATE_PATH);
}
