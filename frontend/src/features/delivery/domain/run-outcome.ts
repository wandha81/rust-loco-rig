/**
 * N2.2 — outcome vocabulary for bounded sandbox runs. Transport acceptance (the signed call came
 * back authentic) is separate from execution success: only a `succeeded` run is `ok`. A failed,
 * cancelled or timed-out run, or an unknown status, is answered with a named error and a non-2xx
 * status so no caller can read it as success. Pure; the route only maps this onto HTTP.
 */
export type SandboxRunOutcome =
  | { ok: true }
  | { ok: false; error: "run_failed" | "run_cancelled" | "run_timed_out"; httpStatus: number };

export function sandboxRunOutcome(status: unknown): SandboxRunOutcome {
  switch (status) {
    case "succeeded":
      return { ok: true };
    case "cancelled":
      return { ok: false, error: "run_cancelled", httpStatus: 409 };
    case "timed_out":
      return { ok: false, error: "run_timed_out", httpStatus: 504 };
    case "failed":
      return { ok: false, error: "run_failed", httpStatus: 422 };
    default:
      // Unknown status is never success (fail closed).
      return { ok: false, error: "run_failed", httpStatus: 502 };
  }
}
