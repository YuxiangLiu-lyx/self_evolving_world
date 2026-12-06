import type {
  V7Actor,
  V7Data,
  V7Object,
  V7Spatial,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7SegmentClear,
  v7ShapeDistance,
  v7TerrainObstacles,
  v7Walls,
} from './continuous-geometry.js';
import { isWarmingFire, warmingStage } from './long-ex27-fire-physics.js';

/** ex27 search-vegetation-by-touch@1: the surface-contact resolver and the coverage ledger. Pure:
 * no randomness, clock or I/O. A lane is a straight hand stroke along its centre line; the
 * resolver walks it in 0.01 m steps and counts only steps that lie on a represented exterior of a
 * selected surface, within 0.65 m of the body position, with a clear straight hand path. Empty
 * patch area, out-of-reach parts and parts after an obstruction are never counted as examined. */
export const VEGETATION_TOUCH = {
  /** Reviewed patch side and lane geometry. */
  side: 0.5,
  minSide: 0.1,
  lanes: 5,
  laneWidth: 0.1,
  /** Hand reach from the body position. */
  reach: 0.65,
  /** Resolver step along a lane centre line. */
  step: 0.01,
  /** Reviewed costs: 1 round and 0.2 energy per started lane and per assessment. */
  laneEnergy: 0.2,
  assessEnergy: 0.2,
  /** navigate's own effort: distance x 2, scaled by carried mass. */
  moveEnergy: 2,
  /** Distance from a patch centre at which an automatic approach stops (0.28 + half diagonal
   * of a 0.5 m patch = 0.634 m, inside the reach). */
  approach: 0.28,
  maxPatches: 4,
  maxWaypoints: 4,
  /** Spacing of the observed-terrain check along a route leg. */
  routeStep: 0.25,
} as const;

/** A plain point, so records stay JSON. */
export type Pt = { x: number; y: number };
const WATER = ['~', '='];
const r = (x: number) => v7RoundNumber(x);

export type TouchPatch = {
  x: number;
  y: number;
  side: number;
};
export type TouchLane = {
  patch: number;
  lane: number;
  from: Pt;
  to: Pt;
  width: number;
  length: number;
};
export type LaneOutcome = {
  status: 'complete' | 'partial' | 'blocked' | 'empty';
  /** Contacted length of the centre line, m. */
  contacted: number;
  /** Contacted area: contacted length x lane width, m2. */
  area: number;
  /** Lane length off every selected surface (never counted), m. */
  off: number;
  /** Lane length on a surface but beyond reach (never counted), m. */
  beyond: number;
  /** Lane length not swept after an obstruction, m. */
  unswept: number;
  surfaces: string[];
  obstruction: string | null;
  stopAt: Pt | null;
};
export interface LedgerEntry extends V7Data {
  patch: number;
  lane: number;
  status: string;
  tick: number;
  pose: { x: number; y: number; angle: number };
  geometry: { from: Pt; to: Pt; width: number; length: number };
  contacted: number;
  area: number;
  off: number;
  beyond: number;
  unswept: number;
  surfaces: string[];
  revisions: string[];
  obstruction: string | null;
  energy: number;
}

/** Five lanes at most 0.1 m wide across a patch, stacked from the edge nearest the body. */
export function touchLanes(at: Pt, p: TouchPatch, index: number) {
  const h = p.side / 2,
    dx = p.x - at.x,
    dy = p.y - at.y,
    alongX = Math.abs(dx) >= Math.abs(dy),
    dir = (alongX ? dx : dy) >= 0 ? 1 : -1,
    width = r(p.side / VEGETATION_TOUCH.lanes);
  const out: TouchLane[] = [];
  for (let i = 0; i < VEGETATION_TOUCH.lanes; i++) {
    const c = (alongX ? p.x : p.y) + dir * (-h + width * (i + 0.5));
    out.push({
      patch: index,
      lane: i,
      from: alongX ? { x: r(c), y: r(p.y - h) } : { x: r(p.x - h), y: r(c) },
      to: alongX ? { x: r(c), y: r(p.y + h) } : { x: r(p.x + h), y: r(c) },
      width,
      length: r(p.side),
    });
  }
  return out;
}

const person = (o: V7Actor): V7Spatial => ({
  ...o.position,
  angle: 0,
  shape: { kind: 'circle', radius: o.radius },
  solid: true,
  interaction: 0,
  entrances: [],
});
const ground = (w: V7World, p: Pt) =>
  w.terrain[Math.floor(p.y)]?.[Math.floor(p.x)] ?? '';

/** What a point of the hand stroke meets that stops it: water, a burning or smoldering fire, a
 * person, a wall or another solid object (never a selected surface). */
export function touchHazard(
  w: V7World,
  a: V7Actor,
  p: Pt,
  surfaces: V7Object[],
): string | null {
  if (WATER.includes(ground(w, p))) return 'water';
  const fire = w.objects.find(
    (o) =>
      isWarmingFire(o) &&
      ['burning', 'smoldering'].includes(warmingStage(o, w.tick)) &&
      v7ShapeDistance(p, o.spatial) <= 0,
  );
  if (fire) return `fire ${fire.id}`;
  const other = w.actors.find(
    (o) =>
      o.id !== a.id &&
      o.vitals.health > 0 &&
      v7Distance(o.position, p) <= o.radius,
  );
  if (other) return `person ${other.id}`;
  const ids = new Set(surfaces.map((s) => s.id));
  const solid = w.objects.find(
    (o) =>
      !ids.has(o.id) &&
      v7Walls(o.spatial).some((s) => s.solid && v7ShapeDistance(p, s) <= 0),
  );
  return solid ? `solid ${solid.id}` : null;
}

/** The straight hand path from the body to a point is clear of water, walls, other solid
 * objects and other people (selected surfaces are touched, not passed through). */
export function touchPathClear(
  w: V7World,
  a: V7Actor,
  p: Pt,
  surfaces: V7Object[],
): boolean {
  const ids = new Set(surfaces.map((s) => s.id));
  const blockers: V7Spatial[] = [
    ...v7TerrainObstacles(w),
    ...w.objects
      .filter((o) => !ids.has(o.id))
      .flatMap((o) => v7Walls(o.spatial)),
    ...w.actors.filter((o) => o.id !== a.id && o.vitals.health > 0).map(person),
  ];
  return v7SegmentClear(a.position, p, 0, blockers);
}

/** The surface-contact resolver for one lane from the current pose. */
export function resolveLane(
  w: V7World,
  a: V7Actor,
  lane: TouchLane,
  surfaces: V7Object[],
): LaneOutcome {
  const n = Math.max(1, Math.round(lane.length / VEGETATION_TOUCH.step)),
    d = lane.length / n;
  let contacted = 0,
    off = 0,
    beyond = 0,
    unswept = 0,
    obstruction: string | null = null,
    stopAt: Pt | null = null;
  const met = new Set<string>();
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n,
      p = {
        x: lane.from.x + (lane.to.x - lane.from.x) * t,
        y: lane.from.y + (lane.to.y - lane.from.y) * t,
      };
    if (obstruction) {
      unswept += d;
      continue;
    }
    const on = surfaces.find((s) => v7ShapeDistance(p, s.spatial) <= 0);
    if (!on) {
      off += d;
      continue;
    }
    if (v7Distance(a.position, p) > VEGETATION_TOUCH.reach + 1e-9) {
      beyond += d;
      continue;
    }
    const hazard = touchHazard(w, a, p, surfaces);
    if (hazard || !touchPathClear(w, a, p, surfaces)) {
      obstruction = hazard ?? 'the hand path is obstructed';
      stopAt = { x: r(p.x), y: r(p.y) };
      unswept += d;
      continue;
    }
    contacted += d;
    met.add(on.id);
  }
  const status: LaneOutcome['status'] = obstruction
    ? contacted > 1e-9
      ? 'partial'
      : 'blocked'
    : contacted > 1e-9
      ? 'complete'
      : 'empty';
  return {
    status,
    contacted: r(contacted),
    area: r(contacted * lane.width),
    off: r(off),
    beyond: r(beyond),
    unswept: r(unswept),
    surfaces: [...met].sort(),
    obstruction,
    stopAt,
  };
}

/** Requested versus completed coverage from the ledger. */
export function touchCoverage(patches: TouchPatch[], ledger: LedgerEntry[]) {
  const requestedArea = r(patches.reduce((n, p) => n + p.side * p.side, 0)),
    requestedLanes = patches.length * VEGETATION_TOUCH.lanes,
    sum = (f: (e: LedgerEntry) => number) =>
      r(ledger.reduce((n, e) => n + f(e), 0)),
    count = (s: string) => ledger.filter((e) => e.status === s).length;
  return {
    requestedLanes,
    requestedArea,
    lanesComplete: count('complete'),
    lanesPartial: count('partial'),
    lanesBlocked: count('blocked'),
    lanesEmpty: count('empty'),
    lanesInvalidated: count('invalidated'),
    lanesUnexamined: Math.max(0, requestedLanes - ledger.length),
    contactedLength: sum((e) => e.contacted),
    contactedArea: sum((e) => e.area),
    offSurfaceLength: sum((e) => e.off),
    beyondReachLength: sum((e) => e.beyond),
    unsweptLength: sum((e) => e.unswept),
    fraction: requestedArea ? r(sum((e) => e.area) / requestedArea) : 0,
  };
}

/** Whether every point of a straight leg is in observed, dry terrain inside the world. */
export function legObserved(
  w: V7World,
  a: V7Actor,
  from: Pt,
  to: Pt,
): string | null {
  const cells = new Set(a.memory.cells),
    n = Math.max(
      1,
      Math.ceil(v7Distance(from, to) / VEGETATION_TOUCH.routeStep),
    );
  for (let k = 0; k <= n; k++) {
    const p = {
      x: from.x + ((to.x - from.x) * k) / n,
      y: from.y + ((to.y - from.y) * k) / n,
    };
    if (
      p.x < a.radius ||
      p.y < a.radius ||
      p.x > w.config.width - a.radius ||
      p.y > w.config.height - a.radius
    )
      return 'outside the world';
    const key = `${String(Math.floor(p.x))},${String(Math.floor(p.y))}`;
    if (!cells.has(key)) return `unobserved terrain at ${key}`;
    if (WATER.includes(ground(w, p))) return `water at ${key}`;
  }
  return null;
}
