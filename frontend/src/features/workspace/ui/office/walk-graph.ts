import { ROOMS, type Pt, type Spot } from "../../domain/rooms";
import type { Activity, SimContext } from "../../domain/schedule";
import type { TourAgentDTO } from "@/features/agents";

/* ---------- walking graph ---------- */

const keyOf = (p: Pt) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

interface Graph {
  pts: Map<string, Pt>;
  adj: Map<string, Map<string, number>>;
}

let graph: Graph | null = null;

function getGraph(): Graph {
  if (graph) return graph;
  const pts = new Map<string, Pt>();
  const adj = new Map<string, Map<string, number>>();
  const edges = (k: string) => {
    let m = adj.get(k);
    if (!m) {
      m = new Map();
      adj.set(k, m);
    }
    return m;
  };
  const link = (a: Pt, b: Pt) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === kb) return;
    pts.set(ka, a);
    pts.set(kb, b);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    edges(ka).set(kb, d);
    edges(kb).set(ka, d);
  };

  const corridor = new Map<string, Pt>();
  for (const room of Object.values(ROOMS)) {
    corridor.set(keyOf(room.route[0]), room.route[0]);
    for (const s of [...room.desks, ...room.seats, ...room.stand]) {
      const chain: Pt[] = [...room.route, ...(s.via ?? []), [s.x, s.z]];
      for (let i = 1; i < chain.length; i++) link(chain[i - 1], chain[i]);
    }
  }
  const line = [...corridor.values()].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < line.length; i++) link(line[i - 1], line[i]);

  graph = { pts, adj };
  return graph;
}

/** Shortest walk between two plan nodes. Returns the waypoints after `from`, ending at `to`. */
export function findPath(from: Pt, to: Pt): Pt[] {
  const g = getGraph();
  const start = keyOf(from);
  const goal = keyOf(to);
  if (start === goal) return [];
  if (!g.adj.has(start) || !g.adj.has(goal)) return [to];

  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (;;) {
    let cur: string | null = null;
    let best = Infinity;
    for (const [k, d] of dist) {
      if (!done.has(k) && d < best) {
        best = d;
        cur = k;
      }
    }
    if (cur === null) return [to];
    if (cur === goal) break;
    done.add(cur);
    for (const [n, w] of g.adj.get(cur) ?? []) {
      const nd = best + w;
      if (nd < (dist.get(n) ?? Infinity)) {
        dist.set(n, nd);
        prev.set(n, cur);
      }
    }
  }
  const out: Pt[] = [];
  let k = goal;
  while (k !== start) {
    const p = g.pts.get(k);
    const before = prev.get(k);
    if (!p || before === undefined) return [to];
    out.push(p);
    k = before;
  }
  return out.reverse();
}

/* ---------- who stands where ---------- */

export interface Ranks {
  order: Map<number, number>;
  tierRank: Map<number, number>;
  smoke: Map<number, number>;
  /** Position inside the standing order, so a discussion group spreads round the board rather than stacking. */
  seat: Map<number, number>;
}

export function buildRanks(agents: TourAgentDTO[]): Ranks {
  const order = new Map<number, number>();
  const tierRank = new Map<number, number>();
  const smoke = new Map<number, number>();
  const seat = new Map<number, number>();
  const perTier = new Map<string, number>();
  let n = 0;
  let s = 0;
  for (const a of agents) {
    if (a.tier === "security" || a.tier === "concierge") continue;
    order.set(a.id, n);
    seat.set(a.id, n++);
    const t = perTier.get(a.tier) ?? 0;
    tierRank.set(a.id, t);
    perTier.set(a.tier, t + 1);
    if (a.smoker) smoke.set(a.id, s++);
  }
  return { order, tierRank, smoke, seat };
}

const pick = (list: Spot[], i: number): Spot => list[((i % list.length) + list.length) % list.length];

export function destinationFor(a: TourAgentDTO, act: Activity, ranks: Ranks, ctx: SimContext): Spot {
  const order = ranks.order.get(a.id) ?? 0;
  const tierRank = ranks.tierRank.get(a.id) ?? 0;
  switch (act.kind) {
    case "off":
      return ROOMS.outside.stand[0];
    case "post":
      return a.tier === "security" ? ROOMS.gate.stand[0] : ROOMS.lobby.desks[0];
    case "work":
    case "overtime": {
      // The live scene resolves a bot's own saved workstation first (`office-slots.ts`), so this
      // built-in list is the fallback for a room with no slots and for the static plan graph.
      const home = ROOMS[a.room];
      return pick(home && home.desks.length ? home.desks : ROOMS.employees.desks, a.deskIndex);
    }
    case "return": {
      const home = ROOMS[a.room];
      return pick(home && home.desks.length ? home.desks : ROOMS.employees.desks, a.deskIndex);
    }
    case "wander":
      return act.journey?.length
        ? { x: act.journey[0][0], z: act.journey[0][1], face: 0 }
        : ROOMS.employees.stand[0];
    case "walk":
      return ROOMS.employees.stand[0];
    case "breakfast":
      return pick(ROOMS.cafeteria.seats, order);
    case "lunch":
      return pick(ROOMS[act.room === "restaurant" ? "restaurant" : "cafeteria"].seats, order);
    case "dinner":
      return pick(ROOMS.restaurant.seats, order);
    case "smoke":
      return pick(ROOMS.smoking.stand, ranks.smoke.get(a.id) ?? order);
    case "meeting":
      return pick(ROOMS.ceo.stand, tierRank);
    case "walkabout":
      return pick(ROOMS.employees.stand, tierRank);
    case "huddle":
    case "chat":
    case "summon": {
      // A called meeting gathers in whichever room it was booked into; the Scrum room
      // has seats around the board, other rooms fall back to standing spots or desks.
      const room = ROOMS[act.room] ?? ROOMS.scrum;
      const spots = room.stand.length ? room.stand : room.desks.length ? room.desks : ROOMS.scrum.stand;
      const ids = act.participantIds ?? [];
      const i = Math.max(0, ids.indexOf(a.id));
      const n = Math.max(1, ids.length);
      // Fewer attendees than fixed spots: spread them across the room's seats.
      if (n <= spots.length) return pick(spots, Math.floor((i * spots.length) / n));
      // More attendees than fixed spots: a ring sized for the group gives every bot its own
      // place instead of stacking several on the same chair.
      const center: Pt = room.marker ?? [spots[0].x, spots[0].z];
      const radius = Math.min(3.4, 1.1 + n * 0.18);
      const angle = (i / n) * Math.PI * 2;
      const x = center[0] + Math.sin(angle) * radius;
      const z = center[1] + Math.cos(angle) * radius;
      return { x, z, face: Math.atan2(center[0] - x, center[1] - z) };
    }
    case "scrum": {
      const p = ctx.projects.find((x) => x.id === act.projectId);
      const spots = ROOMS.scrum.stand;
      if (!p) return pick(spots, order);
      const i = Math.max(0, p.memberIds.indexOf(a.id));
      return pick(spots, Math.floor((i * spots.length) / Math.max(p.memberIds.length, 1)));
    }
  }
}

export function roomName(key: string): string {
  return ROOMS[key]?.name ?? "the office";
}
