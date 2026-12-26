import { EDITABLE_ROOMS, isSlotRoom, type OfficeLayoutConfig } from "../../domain/floor-plan";
import { slotWorldPoint, slotsFor } from "../../domain/office-slots";
import { CEO_TABLE, DINING_TABLES, ROOMS, WALLS, type Pt } from "../../domain/rooms";
import { segmentHitsRect } from "../../domain/collision";
import type { TourAgentDTO } from "@/features/agents";

import { HALF_WALL, officeObstacleWorld, segmentIntersectsRect } from "./obstacles";
export { officeObstacleWorld } from "./obstacles";
import type { Rect } from "./obstacles";

const GRID = 0.5;
const MIN_X = -26;
const MIN_Z = -18;
const GRID_OFFSET = 0.25;
const MAX_I = Math.round((52 - GRID_OFFSET * 2) / GRID);
const MAX_J = Math.round((40 - GRID_OFFSET * 2) / GRID);

function makeGridPoint(i: number, j: number): Pt {
  return [MIN_X + GRID_OFFSET + i * GRID, MIN_Z + GRID_OFFSET + j * GRID];
}
const keyOf = (i: number, j: number) => `${i},${j}`;
const decode = (key: string): [number, number] => key.split(",").map(Number) as [number, number];

function nearestVisibleNodes(point: Pt, walls: Rect[]): { key: string; point: Pt; cost: number }[] {
  const centerI = Math.round((point[0] - MIN_X - GRID_OFFSET) / GRID);
  const centerJ = Math.round((point[1] - MIN_Z - GRID_OFFSET) / GRID);
  const candidates: { key: string; point: Pt; cost: number }[] = [];
  for (let radius = 0; radius <= 2; radius++) {
    for (let i = centerI - radius; i <= centerI + radius; i++) {
      for (let j = centerJ - radius; j <= centerJ + radius; j++) {
        if (i < 0 || i > MAX_I || j < 0 || j > MAX_J) continue;
        if (radius > 0 && Math.max(Math.abs(i - centerI), Math.abs(j - centerJ)) !== radius) continue;
        const node = makeGridPoint(i, j);
        const cost = Math.hypot(node[0] - point[0], node[1] - point[1]);
        if (cost > 1.1 || walls.some((wall) => segmentIntersectsRect(point, node, wall))) continue;
        candidates.push({ key: keyOf(i, j), point: node, cost });
      }
    }
    if (candidates.length) break;
  }
  return candidates;
}

interface HeapItem { key: string; score: number }
function heapPush(heap: HeapItem[], item: HeapItem) {
  heap.push(item);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (heap[parent].score <= item.score) break;
    heap[index] = heap[parent];
    index = parent;
  }
  heap[index] = item;
}
function heapPop(heap: HeapItem[]): HeapItem | undefined {
  if (!heap.length) return undefined;
  const first = heap[0];
  const last = heap.pop()!;
  if (heap.length) {
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= heap.length) break;
      const child = right < heap.length && heap[right].score < heap[left].score ? right : left;
      if (heap[child].score >= last.score) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
  }
  return first;
}

/** Build an A* navigator whose links cannot cross room walls except at their configured doorway. */
export function buildOfficeRouter(layout: OfficeLayoutConfig, agents: TourAgentDTO[] = []) {
  const { all: walls } = officeObstacleWorld(layout, agents);
  const clear = (a: Pt, b: Pt) => !walls.some((wall) => segmentIntersectsRect(a, b, wall));

  return function route(from: Pt, to: Pt): Pt[] {
    if (Math.hypot(from[0] - to[0], from[1] - to[1]) < 0.08) return [];
    if (clear(from, to)) return [to];

    const starts = nearestVisibleNodes(from, walls);
    const goals = nearestVisibleNodes(to, walls);
    if (!starts.length || !goals.length) return [];
    const goalByKey = new Map(goals.map((entry) => [entry.key, entry]));
    const goalPoints = goals.map((entry) => entry.point);
    const dist = new Map<string, number>();
    const previous = new Map<string, string>();
    const open: HeapItem[] = [];
    const closed = new Set<string>();
    const heuristic = (p: Pt) => Math.min(...goalPoints.map((goal) => Math.abs(p[0] - goal[0]) + Math.abs(p[1] - goal[1])));

    for (const start of starts) {
      const old = dist.get(start.key);
      if (old !== undefined && old <= start.cost) continue;
      dist.set(start.key, start.cost);
      heapPush(open, { key: start.key, score: start.cost + heuristic(start.point) });
    }

    let reached: string | null = null;
    const directions: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (open.length) {
      const current = heapPop(open)!;
      if (closed.has(current.key)) continue;
      closed.add(current.key);
      if (goalByKey.has(current.key)) { reached = current.key; break; }
      const [i, j] = decode(current.key);
      const point = makeGridPoint(i, j);
      const baseCost = dist.get(current.key)!;
      for (const [di, dj] of directions) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || ni > MAX_I || nj < 0 || nj > MAX_J) continue;
        const nextPoint = makeGridPoint(ni, nj);
        if (!clear(point, nextPoint)) continue;
        const nextKey = keyOf(ni, nj);
        if (closed.has(nextKey)) continue;
        const nextCost = baseCost + GRID;
        if (nextCost >= (dist.get(nextKey) ?? Infinity)) continue;
        dist.set(nextKey, nextCost);
        previous.set(nextKey, current.key);
        heapPush(open, { key: nextKey, score: nextCost + heuristic(nextPoint) });
      }
    }
    if (!reached) return [];

    const reversed: Pt[] = [];
    let key = reached;
    for (;;) {
      const [i, j] = decode(key);
      reversed.push(makeGridPoint(i, j));
      const before = previous.get(key);
      if (!before) break;
      key = before;
    }
    reversed.reverse();
    const start = starts.find((candidate) => Math.abs(candidate.point[0] - reversed[0][0]) < 1e-6 && Math.abs(candidate.point[1] - reversed[0][1]) < 1e-6);
    const goal = goalByKey.get(reached)!;
    const route = [...(start && start.cost > 0.08 ? [start.point] : []), ...reversed.slice(1)];
    if (!goal || !clear(goal.point, to)) return [];
    if (!route.length || Math.hypot(route[route.length - 1][0] - to[0], route[route.length - 1][1] - to[1]) > 0.08) route.push(to);
    else route[route.length - 1] = to;

    // Collapse grid stair-steps into longer safe legs while retaining door/furniture clearance.
    const smoothed: Pt[] = [];
    let anchor = from;
    let index = 0;
    while (index < route.length) {
      let farthest = index;
      for (let candidate = route.length - 1; candidate >= index; candidate--) {
        if (clear(anchor, route[candidate])) { farthest = candidate; break; }
      }
      smoothed.push(route[farthest]);
      anchor = route[farthest];
      index = farthest + 1;
    }
    return smoothed;
  };
}

