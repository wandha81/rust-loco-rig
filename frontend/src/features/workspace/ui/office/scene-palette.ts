import type { ActivityKind } from "@/features/workspace";

/** Scene palette and wall dimensions shared by the office renderer modules. */
export const WALL_H = 1.15;
export const WALL_T = 0.18;

export const C = {
  bg: 0xeaf3ee,
  ground: 0xdbe8e1,
  slab: 0xf5f8f6,
  stone: 0xf0ece2,
  wall: 0xfbfdfc,
  cap: 0xb2e3cd,
  white: 0xffffff,
  ink: 0x16332a,
  dark: 0x12241e,
  mint: 0x4fcb9b,
  mintSoft: 0xc9eddc,
  wood: 0xdcc8a6,
  woodDark: 0xb99b74,
  leaf: 0x7fc4a3,
  leafDark: 0x5aa888,
  pot: 0xe9e2d6,
  gold: 0xd8b45a,
  navy: 0x26334d,
  teal: 0x3d7c86,
  sun: 0xe2a03a,
  lake: 0x4c8fd9,
  clay: 0xd9604c,
};

export const RING: Record<ActivityKind, number> = {
  work: 0x2bb583,
  wander: 0x4c8fd9,
  walk: 0x4c8fd9,
  return: 0x4c8fd9,
  overtime: 0x8c6bc9,
  scrum: 0x4c8fd9,
  meeting: 0x4c8fd9,
  huddle: 0x4c8fd9,
  chat: 0x4c8fd9,
  summon: 0x4c8fd9,
  walkabout: 0x4c8fd9,
  breakfast: 0xe2a03a,
  lunch: 0xe2a03a,
  dinner: 0xe2a03a,
  smoke: 0x93a29b,
  post: 0x2bb583,
  off: 0xb7c4bd,
};
