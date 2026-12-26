import { moveBlocked, pushOutOfRects, shouldYieldStep, YIELD_TIMEOUT_SECONDS, type ObstacleRect, type YieldPeer } from "../../domain/collision";

export type OfficePoint = [number, number];

export interface OfficeBotMotionState {
  pos: OfficePoint;
  path: OfficePoint[];
  node: OfficePoint | null;
  yieldStart: number | null;
  lastReroute: number;
  blockedDestKey: string | null;
  heading: number;
}

export interface OfficeBotMotionOptions {
  state: OfficeBotMotionState;
  id: number;
  peers: YieldPeer[];
  distance: number;
  now: number;
  destination: OfficePoint;
  destinationKey: string;
  structural: readonly ObstacleRect[];
  route: (from: OfficePoint, to: OfficePoint) => OfficePoint[];
  wallClearance: number;
  rerouteThrottle: number;
}

/** Applies yielding, collision checks, wall slides and throttled re-routing to one bot step. */
export function advanceOfficeBot(options: OfficeBotMotionOptions): OfficeBotMotionState {
  const { state, id, peers, now, destination, destinationKey, structural, route, wallClearance, rerouteThrottle } = options;
  let step = options.distance;
  const nextWaypoint = state.path[0];
  if (nextWaypoint && step > 0) {
    const yielding = shouldYieldStep(
      { id, x: state.pos[0], z: state.pos[1], nextX: nextWaypoint[0], nextZ: nextWaypoint[1] },
      peers,
    );
    if (yielding) {
      if (state.yieldStart === null) state.yieldStart = now;
      if (now - state.yieldStart < YIELD_TIMEOUT_SECONDS) step = 0;
      else state.yieldStart = null;
    } else state.yieldStart = null;
  } else state.yieldStart = null;

  while (step > 0 && state.path.length) {
    const [tx, tz] = state.path[0];
    const dx = tx - state.pos[0];
    const dz = tz - state.pos[1];
    const dist = Math.hypot(dx, dz);
    const arrive = dist <= step;
    const take = arrive ? dist : step;
    const nx = dist > 1e-9 ? state.pos[0] + (dx / dist) * take : tx;
    const nz = dist > 1e-9 ? state.pos[1] + (dz / dist) * take : tz;
    const blocked = moveBlocked(state.pos, [nx, nz], structural, wallClearance) &&
      moveBlocked(state.pos, [nx, nz], structural, 0);
    if (!blocked) {
      state.pos = [nx, nz];
      if (arrive) {
        state.node = state.path.shift() ?? state.node;
        step -= dist;
      } else {
        state.heading = Math.atan2(dx, dz);
        step = 0;
      }
      continue;
    }

    const slideX = Math.abs(nx - state.pos[0]) > 1e-9 &&
      !(moveBlocked(state.pos, [nx, state.pos[1]], structural, wallClearance) &&
        moveBlocked(state.pos, [nx, state.pos[1]], structural, 0));
    const slideZ = !slideX && Math.abs(nz - state.pos[1]) > 1e-9 &&
      !(moveBlocked(state.pos, [state.pos[0], nz], structural, wallClearance) &&
        moveBlocked(state.pos, [state.pos[0], nz], structural, 0));
    if (slideX || slideZ) {
      state.pos = slideX ? [nx, state.pos[1]] : [state.pos[0], nz];
      state.heading = Math.atan2(dx, dz);
      step = 0;
      continue;
    }

    step = 0;
    if (now - state.lastReroute > rerouteThrottle) {
      state.lastReroute = now;
      state.path = route(state.pos, destination);
      state.blockedDestKey = state.path.length === 0 &&
        Math.hypot(state.pos[0] - destination[0], state.pos[1] - destination[1]) >= 0.3 ? destinationKey : null;
    }
    break;
  }
  return state;
}

export function clampOfficeBotBodies(
  bots: Array<{ pos: OfficePoint; group: { visible: boolean; position: { set(x: number, y: number, z: number): void } } }>,
  structural: readonly ObstacleRect[],
  clearance: number,
): void {
  for (const bot of bots) {
    if (!bot.group.visible) continue;
    const safe = pushOutOfRects(bot.pos[0], bot.pos[1], structural, clearance);
    if (Math.abs(safe.x - bot.pos[0]) + Math.abs(safe.z - bot.pos[1]) < 1e-4) continue;
    bot.pos = [safe.x, safe.z];
    bot.group.position.set(safe.x, 0, safe.z);
  }
}
