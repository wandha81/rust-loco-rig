import type { ActionFailure } from "@/shared/result";

/** Only declared codes and deliberately public field errors may cross an action boundary. */
export class AppError extends Error {
  constructor(readonly code: string, readonly fields?: Record<string, string>) {
    super(code);
    this.name = "AppError";
  }
}

export interface ActionErrors {
  messages?: Readonly<Record<string, string>>;
  /** Omit for actions that propagate unexpected exceptions. No implicit logging of sensitive writes. */
  unexpected?: (error: unknown) => ActionFailure;
}

export function toActionError(error: unknown, { messages, unexpected }: ActionErrors): ActionFailure {
  if (error instanceof AppError && messages && Object.hasOwn(messages, error.code)) {
    const message = messages[error.code];
    return error.fields === undefined
      ? { ok: false, error: message }
      : { ok: false, error: message, fields: error.fields };
  }
  if (unexpected) return unexpected(error);
  throw error;
}
