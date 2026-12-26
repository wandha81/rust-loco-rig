import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { toActionError, type ActionErrors } from "@/platform/errors/action-error";
import type { ActionFailure, ActionResult } from "@/shared/result";
import type { Access } from "./access";

type Path = readonly [path: string, type?: "layout" | "page"];
type Handler<T> = (raw: unknown) => Promise<ActionResult<T>>;
type MaybePromise<T> = T | Promise<T>;

interface Definition<Principal, Input, Data> extends ActionErrors {
  access: Access<Principal>;
  input: z.ZodType<Input>;
  invalid: string | ((error: z.ZodError) => ActionFailure);
  /** Additional field checks with reads that must propagate faults outside the write mapper. */
  validate?: (input: Input) => MaybePromise<ActionFailure | void>;
  authorize?: (input: Input, principal: Principal) => MaybePromise<ActionFailure | void>;
  run: (input: Input, principal: Principal) => MaybePromise<ActionResult<Data>>;
  revalidate?: readonly Path[] | ((data: Data, input: Input) => readonly Path[]);
}

// Some writes project a DTO only after invalidation. A projection changes the return type, never the guard.
export function defineAction<P, I, D, R>(
  spec: Definition<P, I, D> & { present: (data: D) => R },
  invalidate?: typeof revalidatePath,
): Handler<R>;
export function defineAction<P, I, D>(spec: Definition<P, I, D>, invalidate?: typeof revalidatePath): Handler<D>;
export function defineAction<P, I, D, R>(
  spec: Definition<P, I, D> & { present?: (data: D) => R },
  invalidate = revalidatePath,
): Handler<D | R> {
  return async (raw) => {
    // An access refusal (including a session-only gate) must win over a malformed request.
    // Guard exceptions and redirects are not failures of the write.
    const access = await spec.access();
    if (!access.ok) return access;
    const parsed = spec.input.safeParse(raw);
    if (!parsed.success) {
      return typeof spec.invalid === "string" ? { ok: false, error: spec.invalid } : spec.invalid(parsed.error);
    }

    if (spec.validate) {
      const invalid = await spec.validate(parsed.data);
      if (invalid) return invalid;
    }

    try {
      const refusal = await spec.authorize?.(parsed.data, access.data);
      if (refusal) return refusal;
      const result = await spec.run(parsed.data, access.data);
      if (!result.ok) return result;
      const paths = typeof spec.revalidate === "function"
        ? spec.revalidate(result.data, parsed.data)
        : spec.revalidate;
      for (const path of paths ?? []) invalidate(...path);
      return spec.present ? { ok: true, data: spec.present(result.data) } : result;
    } catch (error) {
      unstable_rethrow(error);
      return toActionError(error, spec);
    }
  };
}
