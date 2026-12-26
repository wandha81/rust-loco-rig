/** Heartbeats older than this are ignored, so a closed tab disappears on its own. */
export const PRESENCE_TTL_MS = 15_000;
/** World bounds shared with the scene clamps; slightly wider to tolerate drift. */
export const PRESENCE_BOUNDS = { x: 30, zMin: -25, zMax: 30 } as const;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** Normalize any finite angle into (-180°, 180°]. */
export function normalizeYaw(yaw: number): number {
  const tau = Math.PI * 2;
  let value = yaw % tau;
  if (value > Math.PI) value -= tau;
  if (value <= -Math.PI) value += tau;
  return value;
}

export interface PresenceSample {
  /** World x of the human avatar. */
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  /** World position of the employee's assistant bot, which accompanies them. */
  botX: number;
  botZ: number;
  botYaw: number;
}

export interface RemotePresence extends PresenceSample {
  /** Opaque numeric key for rendering (the employee_accounts row id). Not the employee uuid. */
  key: number;
  fullName: string;
  gender: string;
  department: string;
  title: string;
  shirtColor: string;
  hairColor: string;
  accent: string;
  /** The linked assistant bot, which the scene repositions to match the employee. */
  botId: number;
  botName: string;
}

/** Coerce an untrusted JSON payload into a clamped sample, or null when it is not usable. */
export function parsePresenceSample(body: unknown): PresenceSample | null {
  if (!body || typeof body !== "object") return null;
  const input = body as Record<string, unknown>;
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const x = num(input.x);
  const z = num(input.z);
  const yaw = num(input.yaw);
  const botX = num(input.botX);
  const botZ = num(input.botZ);
  const botYaw = num(input.botYaw);
  if ([x, z, yaw, botX, botZ, botYaw].some((value) => value === null)) return null;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  return {
    x: clamp(round3(x!), -PRESENCE_BOUNDS.x, PRESENCE_BOUNDS.x),
    z: clamp(round3(z!), PRESENCE_BOUNDS.zMin, PRESENCE_BOUNDS.zMax),
    yaw: round3(normalizeYaw(yaw!)),
    moving: input.moving === true,
    botX: clamp(round3(botX!), -PRESENCE_BOUNDS.x, PRESENCE_BOUNDS.x),
    botZ: clamp(round3(botZ!), PRESENCE_BOUNDS.zMin, PRESENCE_BOUNDS.zMax),
    botYaw: round3(normalizeYaw(botYaw!)),
  };
}
