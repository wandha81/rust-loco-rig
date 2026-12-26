/**
 * Bot crowding rules for the 3D office.
 *
 * Pure geometry, no Three.js and no DOM, so the office scene and the tests use the same
 * rules. Two concerns live here:
 *
 *   - `separateBodies` keeps bots out of each other's personal space. It is deterministic:
 *     immovable bodies (a bot seated at its own desk) never move, and ties break on id.
 *   - `gatherSpots` lays a meeting group out inside a room *from the room's bounds*, so the
 *     floorplan is the only source of geometry.
 */

/** Half-width of a bot's footprint, in office metres. */
export const BOT_RADIUS = 0.31;
/** Minimum centre-to-centre distance two bots may share. */
export const BOT_MIN_DISTANCE = BOT_RADIUS * 2;

export interface BotBody {
  id: number;
  x: number;
  z: number;
  /** False for a bot anchored to its own workstation; it is never displaced. */
  movable: boolean;
}

export interface ResolvedBody {
  id: number;
  x: number;
  z: number;
}

/**
 * Resolve overlaps between bots.
 *
 * `maxCorrection` bounds how far one pass may move a body, so a collision is eased over a
 * few frames instead of teleporting anyone through a wall. Four passes settle a dense group.
 */
export function separateBodies(
  bodies: readonly BotBody[],
  minDistance: number = BOT_MIN_DISTANCE,
  maxCorrection = 0.18,
): ResolvedBody[] {
  const out = bodies.map((body) => ({ id: body.id, x: body.x, z: body.z, movable: body.movable }));
  const min2 = minDistance * minDistance;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        if (!a.movable && !b.movable) continue;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min2) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-4) {
          // Exactly coincident: break the tie deterministically from the pair's indices.
          const angle = (i * 2.399963 + j * 1.618034) % (Math.PI * 2);
          dx = Math.sin(angle);
          dz = Math.cos(angle);
          d = 1;
        }
        const ux = dx / d;
        const uz = dz / d;
        const overlap = Math.min(minDistance - Math.sqrt(d2), maxCorrection);
        if (a.movable && b.movable) {
          a.x -= (ux * overlap) / 2;
          a.z -= (uz * overlap) / 2;
          b.x += (ux * overlap) / 2;
          b.z += (uz * overlap) / 2;
        } else if (a.movable) {
          a.x -= ux * overlap;
          a.z -= uz * overlap;
        } else {
          b.x += ux * overlap;
          b.z += uz * overlap;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out.map(({ id, x, z }) => ({ id, x, z }));
}

/* ---------- wall collision ---------- */

/** Axis-aligned obstacle rectangle in office metres; edges are inclusive. */
export interface ObstacleRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Point2 extends Array<number> {
  0: number;
  1: number;
}

/**
 * True when the straight segment a→b touches the rectangle (slab test, both axes).
 * The same rule the office router uses for visibility, so movement and routing can
 * never disagree about which legs are legal. Points are `[x, z]` pairs (`Pt`).
 */
export function segmentHitsRect(a: Point2, b: Point2, rect: ObstacleRect): boolean {
  let near = 0;
  let far = 1;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  for (const [origin, delta, min, max] of [
    [a[0], dx, rect.minX, rect.maxX],
    [a[1], dz, rect.minZ, rect.maxZ],
  ] as const) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < min || origin > max) return false;
      continue;
    }
    let t1 = (min - origin) / delta;
    let t2 = (max - origin) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1);
    far = Math.min(far, t2);
    if (near > far) return false;
  }
  return far >= 0 && near <= 1;
}

/**
 * Collision gate for one movement step: true when stepping from→to would carry the
 * bot's centre into any obstacle. `margin` inflates each rectangle, letting the
 * scene prefer a little clearance while still accepting a router leg that grazes
 * an edge (margin 0 is exactly the router's own rule, so a routed path never
 * dead-ends against this check).
 */
export function moveBlocked(from: Point2, to: Point2, rects: readonly ObstacleRect[], margin = 0): boolean {
  for (const rect of rects) {
    const test =
      margin > 0
        ? { minX: rect.minX - margin, maxX: rect.maxX + margin, minZ: rect.minZ - margin, maxZ: rect.maxZ + margin }
        : rect;
    if (segmentHitsRect(from, to, test)) return true;
  }
  return false;
}

/** True when `point` sits outside every inflated rectangle. */
function clearOfAll(point: { x: number; z: number }, rects: readonly ObstacleRect[], margin: number): boolean {
  for (const rect of rects) {
    if (point.x < rect.minX - margin || point.x > rect.maxX + margin) continue;
    if (point.z < rect.minZ - margin || point.z > rect.maxZ + margin) continue;
    return false;
  }
  return true;
}

/**
 * Ejects a point that ended up inside an obstacle (a crowding pass or a stale
 * destination can push a bot into a wall) by moving it out through the nearest
 * face of the first rectangle that contains it. Idempotent: a point already
 * clear of every rectangle is returned unchanged.
 *
 * Exits are tried in nearest order, and an exit that lands in *another* obstacle
 * is skipped: a thin wall next to another wall (an opening, a corner, a doorway)
 * must not dump the point on the far side of the wall. When no exit is clean the
 * nearest one is taken anyway — being outside a wall beats being stuck inside it.
 */
export function pushOutOfRects(
  x: number,
  z: number,
  rects: readonly ObstacleRect[],
  margin = 0,
): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const rect of rects) {
      const minX = rect.minX - margin;
      const maxX = rect.maxX + margin;
      const minZ = rect.minZ - margin;
      const maxZ = rect.maxZ + margin;
      if (px < minX || px > maxX || pz < minZ || pz > maxZ) continue;
      const exits = [
        { d: px - minX, nx: minX - 0.01, nz: pz },
        { d: maxX - px, nx: maxX + 0.01, nz: pz },
        { d: pz - minZ, nx: px, nz: minZ - 0.01 },
        { d: maxZ - pz, nx: px, nz: maxZ + 0.01 },
      ].sort((a, b) => a.d - b.d);
      let chosen = exits[0];
      for (const exit of exits) {
        const lands = { x: exit.nx, z: exit.nz };
        if (clearOfAll(lands, rects, margin)) {
          chosen = exit;
          break;
        }
      }
      px = chosen.nx;
      pz = chosen.nz;
      moved = true;
    }
    if (!moved) break;
  }
  return { x: px, z: pz };
}

/* ---------- right of way ---------- */

/** A neighbouring bot as seen by the yield rule. `nextX/Z` is null while resting. */
export interface YieldPeer {
  id: number;
  x: number;
  z: number;
  nextX: number | null;
  nextZ: number | null;
}

export interface YieldSelf {
  id: number;
  x: number;
  z: number;
  nextX: number;
  nextZ: number;
}

/** Peers inside this radius can influence a step. */
export const YIELD_RANGE = 0.9;
/** A resting peer this close to my next waypoint is camping it. */
export const YIELD_CAMP_RANGE = 0.55;
/** A peer this far ahead down my corridor is the leader of the queue. */
export const YIELD_LEADER_RANGE = 0.75;
/**
 * How long a bot may keep yielding before it proceeds anyway. The priority rules
 * are acyclic so this is only a backstop against pathological stand-offs (for
 * example a resting bot exactly on the waypoint); it must stay finite.
 */
export const YIELD_TIMEOUT_SECONDS = 2.2;

/**
 * Door/corridor jam resolution: true when this step must wait for a peer.
 *
 * Deterministic, acyclic priority so two bots can never wait on each other:
 *   1. Head-on in a passage — the lower id proceeds, the other waits.
 *   2. A leader ahead down my own corridor — the leader never yields to its follower.
 *   3. A peer camping my next waypoint — the lower id proceeds.
 * Everything else (crossing paths, out of range) falls through to the crowding
 * pass, which pushes bodies apart instead of freezing them.
 */
export function shouldYieldStep(me: YieldSelf, peers: readonly YieldPeer[], range = YIELD_RANGE): boolean {
  const mdx = me.nextX - me.x;
  const mdz = me.nextZ - me.z;
  const mLen = Math.hypot(mdx, mdz);
  const meMoving = mLen > 0.05;
  const ux = meMoving ? mdx / mLen : 0;
  const uz = meMoving ? mdz / mLen : 0;
  for (const peer of peers) {
    if (peer.id === me.id) continue;
    const dx = peer.x - me.x;
    const dz = peer.z - me.z;
    const dMe = Math.hypot(dx, dz);
    const dNext = Math.hypot(peer.x - me.nextX, peer.z - me.nextZ);
    // A peer can matter either because it is near me (passage rules) or because it
    // sits on my destination waypoint (camping rule) — even if that is far away.
    if (dMe > range && dNext >= YIELD_CAMP_RANGE) continue;
    const pdx = peer.nextX === null ? 0 : peer.nextX - peer.x;
    const pdz = peer.nextZ === null ? 0 : peer.nextZ - peer.z;
    const pLen = Math.hypot(pdx, pdz);
    const peerMoving = pLen > 0.05;

    if (dMe <= range) {
      // 1. Head-on: strictly opposing headings; lower id has right of way.
      if (meMoving && peerMoving) {
        const dot = (mdx * pdx + mdz * pdz) / (mLen * pLen);
        if (dot < -0.2) {
          if (peer.id < me.id) return true;
          continue;
        }
      }

      // 2. Same-corridor queue: the peer sits ahead of me on my own heading.
      if (meMoving) {
        const along = dx * ux + dz * uz;
        const lateral = Math.abs(dx * uz - dz * ux);
        if (along > 0.1 && along < Math.min(mLen, YIELD_LEADER_RANGE + 0.15) && lateral < 0.5) {
          return true;
        }
      }
    }

    // 3. Camping my next waypoint: lower id proceeds.
    if (dNext < YIELD_CAMP_RANGE && peer.id < me.id) return true;
  }
  return false;
}

export interface RoomBounds {
  x: number;
  z: number;
  width: number;
  depth: number;
}

/**
 * Positions for `count` bots inside a room, centred on the room and spaced at least
 * `spacing` apart. Uses the room's real width/depth, so an edited floorplan moves the group.
 */
export function gatherSpots(room: RoomBounds, count: number): [number, number][] {
  const n = Math.max(1, Math.trunc(count));
  const margin = Math.max(BOT_MIN_DISTANCE, Math.min(1.1, Math.min(room.width, room.depth) * 0.1));
  const innerWidth = Math.max(BOT_MIN_DISTANCE, room.width - margin * 2);
  const innerDepth = Math.max(0, room.depth - margin * 2);
  // As many per row as the room's real width can hold at minimum spacing.
  const perRow = Math.max(1, Math.min(n, Math.floor(innerWidth / BOT_MIN_DISTANCE) + 1));
  const rows = Math.ceil(n / perRow);
  const spacingX = perRow > 1 ? innerWidth / (perRow - 1) : 0;
  const spacingZ = rows > 1 ? innerDepth / (rows - 1) : 0;
  const startX = room.x - ((perRow - 1) * spacingX) / 2;
  const startZ = room.z - ((rows - 1) * spacingZ) / 2;
  const spots: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    spots.push([startX + col * spacingX, startZ + row * spacingZ]);
  }
  return spots;
}

/** True when the point sits outside every (margin-inflated) rectangle. */
export function pointClearOfRects(x: number, z: number, rects: readonly ObstacleRect[], margin = 0): boolean {
  for (const rect of rects) {
    if (x < rect.minX - margin || x > rect.maxX + margin) continue;
    if (z < rect.minZ - margin || z > rect.maxZ + margin) continue;
    return false;
  }
  return true;
}

/**
 * Choose the spot a companion bot may occupy relative to its leader. The naive target (a
 * fixed offset behind or ahead of the leader) can land inside a wall or outside the office,
 * so the offset is tried at decreasing scales until the spot is clear of structural geometry
 * with room for the bot's radius and reachable from the bot's own position. When nothing
 * along the ray is legal, the bot stays where it is and re-targets on later frames.
 */
export function safeCompanionTarget(
  desired: [number, number],
  pos: [number, number],
  leaderPos: [number, number],
  route: (from: [number, number], to: [number, number]) => [number, number][],
  obstacles: readonly ObstacleRect[],
  radius: number,
): [number, number] {
  const candidates: [number, number][] = [];
  for (const scale of [1, 0.65, 0.45]) {
    candidates.push([
      leaderPos[0] + (desired[0] - leaderPos[0]) * scale,
      leaderPos[1] + (desired[1] - leaderPos[1]) * scale,
    ] as [number, number]);
  }
  for (const candidate of candidates) {
    if (!pointClearOfRects(candidate[0], candidate[1], obstacles, radius)) continue;
    if (Math.hypot(candidate[0] - pos[0], candidate[1] - pos[1]) < 0.08) return candidate;
    if (route(pos, candidate).length > 0) return candidate;
  }
  return pos;
}
