import type {
  V7Actor,
  V7Data,
  V7Object,
  V7Point,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { v7Interior, v7Local } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { openConditions, openMaterial } from './open-physical.js';
import { shelterTemperature } from './forest-thermal.js';
import { smallFireComposition } from './long-ex21-small-combustion-physics.js';
import {
  WEATHER_SHELTER,
  shelterRainMmPerHour,
  shelterWindMs,
} from './long-ex24-weather-shelter-physics.js';

/** ex27: geometry, measures, cover, structural checks, occupancy and exposure of a one-person
 * lean-to of fallen branches and bark against a standing tree. The physiology hook is read by
 * the ordinary exposure chain (forest-environment) and returns its input unchanged unless this
 * revision is installed and the person is the admitted occupant of a tested, intact shelter. */
export const LEAN_TO_ID = 'assemble-weather-shelter';
export const LEAN_TO_REVISION = `${LEAN_TO_ID}@1`;
export const LEAN_TO_KIND = 'weather-lean-to';
/** The record on a part that left a shelter (`processing.weatherLeanToPart`). */
export const LEAN_TO_PART = 'weatherLeanToPart';

/** Declared version-1 design in metres. Local x runs along the ridge from the high end at the
 * support (x = 0) to the foot on the ground (x = run); local y runs across the floor. */
export const LEAN_TO = {
  /** One fallen-branch unit is one 2 m member: the shelter basis of simple-shelter@1, restated
   * by bark-separation@1. Its diameter follows from its mass at the material-geometry law
   * version 2 density of branch wood (open-shelter-material.ts), with that law's strength,
   * stiffness and wet weakening. */
  piece: 2,
  density: 350,
  strength: 45e6,
  modulus: 4e9,
  wetWeakening: 0.6,
  /** Rigid members bend at most flexibility 3 of 10 (ex21 SMALL_FIRE.rigid). */
  rigid: 3,
  /** Height of the support's low fork. Forks are not represented: a declared assumption. */
  fork: 0.8,
  /** Rib feet stand 0.5 m either side of the ridge line: a 1 m wide floor. */
  half: 0.5,
  /** The fork, and the high end of the floor, 0.1 m beyond the support's surface. */
  gap: 0.1,
  /** Rib positions along the run on both sides. */
  ribs: [0, 0.5, 1, 1.5],
  /** simple-shelter@1: one bark unit is 0.5 m2 of overlapped roofing. */
  barkArea: 0.5,
  /** Interior margin beyond the body on every side (0.2 m in length and in width). */
  margin: 0.1,
  /** One entry or exit move is at most navigate's 0.8 per round. */
  step: 0.8,
  /** Declared wood-on-soil friction at the ridge foot, and the structural safety factor. */
  friction: 0.5,
  safety: 2,
  /** ex24 design protection: rain on a covered body x (1 - 0.8 x cover), wind x (1 - 0.5 x cover). */
  rainShield: WEATHER_SHELTER.rainShield,
  windShield: WEATHER_SHELTER.windShield,
  /** The existing open-refuge convention: wind-driven rain from world +x slants 0.25 x wind. */
  slant: 0.25,
  /** Cover holds water up to its own dry mass (ex24). */
  hold: 1,
  /** ex24 cover rule: gaps open below 0.75; below 0.5 the cover is displaced. */
  sound: 0.75,
  loose: 0.5,
  /** A weather test needs at least this much rain (kg) above the roof in its interval, and
   * passes when at most 20% of it reached the floor (the 0.8 design shield). */
  conclusive: 0.005,
  leak: 0.2,
  waterlogging: 0.1,
} as const;
const G = LEAN_TO;
const GRAVITY = 9.81;
const round = (x: number) => v7RoundNumber(x);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
/** Represented treatments that make a unit unusable as a plain piece. */
const TREATED = [
  'physical',
  'materialLayer',
  'canopyDrying',
  'frictionKit',
  'waterCup',
  'mantle',
  'fuelMoisture',
  'componentLots',
] as const;

export type LeanToSide = 'A' | 'B';
export const LEAN_TO_SIDES: LeanToSide[] = ['A', 'B'];
/** Horizontal run of a ridge of this length resting at the fork height. */
export const leanToRun = (length: number) =>
  round(Math.sqrt(Math.max(0, length ** 2 - G.fork ** 2)));
/** Ridge height above the floor at x. */
export const leanToHeight = (run: number, x: number) =>
  run > 0 ? Math.max(0, G.fork * (1 - x / run)) : 0;
/** Sloping cover area (m2) of one side between x0 and x1: the integral of sqrt(h^2 + b^2) dx. */
export function leanToArea(run: number, x0: number, x1: number): number {
  const F = (h: number) => {
    const s = Math.hypot(h, G.half);
    return (h * s) / 2 + (G.half ** 2 / 2) * Math.log(h + s);
  };
  return round(
    (run / G.fork) * (F(leanToHeight(run, x0)) - F(leanToHeight(run, x1))),
  );
}

export interface LeanToSlot {
  slot: string;
  part: 'ridge' | 'rib';
  side: LeanToSide | null;
  x: number;
}
/** The ridge, then ribs along the run, side A first. */
export const LEAN_TO_SLOTS: LeanToSlot[] = [
  { slot: 'ridge', part: 'ridge', side: null, x: 0 },
  ...G.ribs.flatMap((x) =>
    LEAN_TO_SIDES.map((side) => ({
      slot: `rib-${side}-${String(Math.round(x * 10))}`,
      part: 'rib' as const,
      side,
      x,
    })),
  ),
];

export interface LeanToPanel extends V7Data {
  id: string;
  side: LeanToSide;
  from: number;
  to: number;
  area: number;
  /** Bark tenths the panel needs, laid area (m2), condition and installed lots. */
  need: number;
  laid: number;
  condition: number;
  lots: V7Data[];
}
/** Cover panels: one per side between consecutive ribs and from the last rib to the foot. */
export function leanToPanels(run: number): LeanToPanel[] {
  return LEAN_TO_SIDES.flatMap((side) =>
    G.ribs.map((from, i) => {
      const to = G.ribs[i + 1] ?? run,
        area = leanToArea(run, from, to);
      return {
        id: `${side}-${String(i)}`,
        side,
        from,
        to: round(to),
        area,
        need: Math.ceil((area * 10) / G.barkArea - 1e-9),
        laid: 0,
        condition: 1,
        lots: [],
      };
    }),
  );
}

/** The floor footprint: its high end `gap` beyond the support, along `orientation` degrees. */
export function leanToSpatial(
  support: V7Spatial,
  orientation: number,
  run: number,
): V7Spatial {
  const angle = round((orientation * Math.PI) / 180),
    rho = support.shape.kind === 'circle' ? support.shape.radius : 0,
    d = rho + G.gap + run / 2;
  return {
    x: round(support.x + d * Math.cos(angle)),
    y: round(support.y + d * Math.sin(angle)),
    angle,
    shape: { kind: 'rectangle', width: run, height: 2 * G.half },
    solid: false,
    reserved: true,
    interaction: 0.65,
    entrances: [],
  };
}
/** World point of local (x from the high end, y across). */
export function leanToPoint(
  s: V7Spatial,
  run: number,
  x: number,
  y: number,
): V7Point {
  const u = x - run / 2;
  return {
    x: round(s.x + u * Math.cos(s.angle) - y * Math.sin(s.angle)),
    y: round(s.y + u * Math.sin(s.angle) + y * Math.cos(s.angle)),
  };
}
export function leanToLocal(s: V7Spatial, run: number, p: V7Point) {
  const q = v7Local(p, s);
  return { x: q.x + run / 2, y: q.y };
}
/** The lying spot: on the ridge line, the body and its margin just inside the high end. */
export const leanToLie = (r: number) => ({ x: round(r + G.margin), y: 0 });
/** Where a person stands to enter: beside the high end on one side, clear of the support. */
export const leanToApproach = (side: LeanToSide) => ({
  x: -0.1,
  y: side === 'A' ? 0.6 : -0.6,
});
/** The side facing away from wind from world +x comes first. */
export function leanToSides(s: V7Spatial): LeanToSide[] {
  return Math.sin(s.angle) >= 0 ? ['A', 'B'] : ['B', 'A'];
}

/** The usable interior for a body of radius r: length along the ridge line where the roof
 * clears the body, and width at the lying spot at body height. */
export function leanToInterior(run: number, r: number) {
  const lie = leanToLie(r),
    h = leanToHeight(run, lie.x);
  return {
    length: round(run * Math.max(0, 1 - r / G.fork)),
    width: round(h > r ? 2 * G.half * (1 - r / h) : 0),
    needed: round(2 * r + 2 * G.margin),
  };
}
/** The whole body lies on the floor and the roof over its centre clears it. */
export function leanToFits(o: V7Object, p: V7Point, r: number): boolean {
  const run = Number(o.data.run ?? 0),
    q = leanToLocal(o.spatial, run, p);
  return (
    q.x - r >= -1e-9 &&
    q.x + r <= run + 1e-9 &&
    Math.abs(q.y) + r <= G.half + 1e-9 &&
    leanToHeight(run, q.x) * (1 - Math.abs(q.y) / G.half) >= r - 1e-9
  );
}
/** Living bodies whose centre is on the floor. */
export function leanToBodies(w: V7World, o: V7Object): V7Actor[] {
  const run = Number(o.data.run ?? 0);
  return w.actors.filter((a) => {
    if (a.vitals.health <= 0) return false;
    const q = leanToLocal(o.spatial, run, a.position);
    return q.x >= 0 && q.x <= run && Math.abs(q.y) <= G.half;
  });
}
/** Whether the straight move from p to q passes the high end between the rib feet. */
export function leanToThroughEnd(
  s: V7Spatial,
  run: number,
  p: V7Point,
  q: V7Point,
): boolean {
  const a = leanToLocal(s, run, p),
    b = leanToLocal(s, run, q);
  if (a.x < 0 === b.x < 0 || a.x === b.x) return false;
  const y = a.y + ((b.y - a.y) * (0 - a.x)) / (b.x - a.x);
  return Math.abs(y) <= G.half + 1e-9;
}
export const leanToOccupants = (o: V7Object): string[] =>
  Array.isArray(o.data.occupants)
    ? o.data.occupants.filter((x): x is string => typeof x === 'string')
    : [];
export const leanToPanelList = (o: V7Object): LeanToPanel[] =>
  Array.isArray(o.data.panels)
    ? (o.data.panels as unknown as LeanToPanel[])
    : [];

/** Effective cover of a panel: its laid share, with measured gaps below condition 0.75. */
export function leanToPanelCover(o: V7Object, p: LeanToPanel): number {
  if (text(o.data.status) === 'collapsed' || p.area <= 0) return 0;
  return round(
    Math.min(1, p.laid / p.area) * Math.min(1, p.condition / G.sound),
  );
}
/** Area-weighted cover of the panels overlapping [x0, x1] (all panels by default). */
export function leanToCover(o: V7Object, x0 = -Infinity, x1 = Infinity) {
  const list = leanToPanelList(o).filter((p) => p.to > x0 && p.from < x1),
    area = list.reduce((n, p) => n + p.area, 0);
  return area > 0
    ? round(
        list.reduce((n, p) => n + p.area * leanToPanelCover(o, p), 0) / area,
      )
    : 0;
}
/** Share of the high end left open beside the support, facing the wind from world +x. */
export function leanToOpenEnd(o: V7Object) {
  const rho = Number(o.data.supportRadius ?? 0);
  return {
    open: round(Math.max(0, 1 - rho / G.half)),
    facing: round(Math.max(0, -Math.cos(o.spatial.angle))),
  };
}

/** Measured properties of one unit of a stack, from its records. */
export function leanToMeasure(w: V7World, s: V7Stack) {
  const r = w.resources.find((x) => x.id === s.resource),
    c = smallFireComposition(w, s),
    share = c.unitMass > 0 ? round(c.unitWater / c.unitMass) : 0,
    part = s.processing?.[LEAN_TO_PART] as V7Data | undefined,
    condition = Number(part?.condition ?? 1),
    member =
      s.resource === 'branch'
        ? {
            length: G.piece,
            diameter: round(
              Math.sqrt((4 * c.unitMass) / (Math.PI * G.density * G.piece)),
            ),
            strength: round(G.strength * (1 - G.wetWeakening * share)),
          }
        : null;
  return {
    resource: s.resource,
    origin: s.origin,
    unitMass: c.unitMass,
    unitSolids: c.unitSolids,
    waterShare: share,
    flexibility: r?.properties?.flexibility ?? 0,
    condition,
    broken: part?.broken === true,
    treated:
      TREATED.some((k) => s[k] !== undefined) ||
      Object.keys(s.processing ?? {}).some((k) => k !== LEAN_TO_PART),
    member,
    sheet:
      s.resource === 'bark' && r
        ? {
            area: G.barkArea,
            waterResistance: openMaterial(r).waterResistance,
          }
        : null,
  };
}
export type LeanToMeasure = ReturnType<typeof leanToMeasure>;
/** Why a unit cannot serve as this part, or null. */
export function leanToUnsuitable(
  m: LeanToMeasure,
  part: string,
): string | null {
  if (m.treated) return 'worked or treated; only plain units are used';
  if (m.broken || m.condition < G.sound)
    return `a used part at condition ${String(round(m.condition))}`;
  if (part === 'cover')
    return m.sheet
      ? null
      : `${m.resource} has no represented overlapped coverage; bark is the only roofing with one`;
  if (part === 'load') return null;
  if (!m.member)
    return `${m.resource} has no represented member length; fallen branches are 2 m members`;
  if (m.flexibility > G.rigid)
    return `${m.resource} bends too easily (flexibility ${String(m.flexibility)})`;
  return null;
}

/** One installed member or cover lot: the moved unit's record and its measured values. */
export interface LeanToPiece extends V7Data {
  id: string;
  resource: string;
  origin: string;
  quantity: number;
  part: string;
  slot: string;
  condition: number;
  mass: number;
  solids: number;
}
export const leanToMembers = (o: V7Object): LeanToPiece[] =>
  Array.isArray(o.data.members)
    ? (o.data.members as unknown as LeanToPiece[])
    : [];

export interface LeanToDesignMember {
  slot: string;
  side: LeanToSide | null;
  diameter: number;
  strength: number;
  condition: number;
  mass: number;
}
/** Bending of the ridge and ribs under their own weight, the cover with all the water it can
 * hold and a point test load at mid-ridge, with the ridge-foot friction need and deflection. */
export function leanToStructure(
  run: number,
  members: LeanToDesignMember[],
  cover: { side: LeanToSide; mass: number; solids: number }[],
  load: number,
) {
  const length = Math.hypot(run, G.fork),
    sin = G.fork / length,
    cos = run / length,
    ridge = members.find((m) => m.slot === 'ridge'),
    ribs = members.filter((m) => m.slot !== 'ridge'),
    wet = (side: LeanToSide | null) =>
      cover
        .filter((c) => side === null || c.side === side)
        .reduce((n, c) => n + c.mass + G.hold * c.solids, 0),
    W =
      GRAVITY *
      ((ridge?.mass ?? 0) +
        ribs.reduce((n, m) => n + m.mass, 0) / 2 +
        wet(null) / 2),
    P = GRAVITY * load,
    section = (d: number) => (Math.PI * d ** 3) / 32,
    rows: V7Data[] = [],
    broken: string[] = [];
  const check = (m: LeanToDesignMember, moment: number) => {
    // A member without a measured section carries nothing (a finite stand-in for no section).
    const stress =
        m.diameter > 0 ? moment / section(m.diameter) : Number.MAX_SAFE_INTEGER,
      capacity = m.strength * m.condition;
    if (stress > capacity) broken.push(m.slot);
    rows.push({
      slot: m.slot,
      stress: round(stress),
      allowed: round(capacity / G.safety),
      held: stress <= capacity / G.safety,
    });
  };
  if (ridge) check(ridge, (W * run) / 8 + (P * run) / 4);
  for (const m of ribs) {
    const side = ribs.filter((x) => x.side === m.side).length;
    check(
      m,
      (GRAVITY * (m.mass + wet(m.side) / Math.max(1, side) / 2) * G.half) / 8,
    );
  }
  const I = ridge ? (Math.PI * ridge.diameter ** 4) / 64 : 0,
    EI = G.modulus * I,
    deflection =
      EI > 0
        ? (5 * ((W * cos) / length) * length ** 4) / (384 * EI) +
          (P * cos * length ** 3) / (48 * EI)
        : 0,
    friction = (cos * sin) / 2 / (1 - cos ** 2 / 2);
  return {
    held:
      !!ridge &&
      ribs.length === G.ribs.length * 2 &&
      rows.every((r) => r.held === true) &&
      friction <= G.friction,
    broken,
    members: rows,
    ridgeLoad: round(W),
    testLoad: round(P),
    deflection: round(deflection),
    footFriction: round(friction),
  };
}

/** Actual protection for one person; null when no shelter holds this person on its floor. */
export function leanToExposure(w: V7World, a: V7Actor) {
  if (!w.revisions.includes(LEAN_TO_REVISION) || !w.config.experience)
    return null;
  const climate = forestClimate(w, a.position);
  if (climate.indoor) return null;
  const o = w.objects.find(
    (o) =>
      o.kind === LEAN_TO_KIND &&
      leanToOccupants(o).includes(a.id) &&
      leanToFits(o, a.position, a.radius),
  );
  if (!o) return null;
  const run = Number(o.data.run ?? 0),
    rain = climate.rain ?? 0,
    wind = climate.wind ?? 0,
    bodies = leanToBodies(w, o).length,
    status = text(o.data.status),
    q = leanToLocal(o.spatial, run, a.position),
    over = leanToCover(o, q.x - a.radius, q.x + a.radius),
    all = leanToCover(o),
    end = leanToOpenEnd(o),
    saturated = (o.data.water as V7Data | undefined)?.saturated === true,
    withheld =
      status !== 'complete'
        ? `the shelter is ${status}`
        : bodies > 1
          ? 'more than one person on the one-person floor'
          : shelterRainMmPerHour(rain) > WEATHER_SHELTER.rating.rain
            ? 'rain beyond the 5 mm/h rating'
            : shelterWindMs(wind) > WEATHER_SHELTER.rating.wind
              ? 'wind beyond the 5 m/s rating'
              : openConditions(w, o.spatial).waterlogging > G.waterlogging
                ? 'water standing on the floor'
                : null,
    entering = end.open * end.facing,
    rainShield =
      withheld || saturated
        ? 0
        : round(G.rainShield * over * (1 - G.slant * wind * entering)),
    windShield = withheld ? 0 : round(G.windShield * all * (1 - entering)),
    exposure = w.config.experience.exposure;
  return {
    target: o.id,
    rain,
    wind,
    rainMmPerHour: shelterRainMmPerHour(rain),
    windMs: shelterWindMs(wind),
    windFrom: '+x',
    snow: rain > 0 && climate.temperature <= 0,
    coverOverBody: over,
    cover: all,
    openEnd: end.open,
    openEndFacing: end.facing,
    saturated,
    occupants: bodies,
    withheld,
    rainShield,
    windShield,
    rainReaching: round(rain * (1 - rainShield)),
    outdoorChill: round(exposure * (rain + wind)),
    avoidedChill: round(exposure * (rain * rainShield + wind * windShield)),
    ambient: climate.temperature,
  };
}

/** Physiology hook: only the avoided part of the existing rain and wind chill, for the admitted
 * occupant; the same-round body update with and without it is measured. It never stacks on
 * another shelter rule, adds no heat and leaves air temperature unchanged. */
export function leanToPhysiology(
  w: V7World,
  a: V7Actor,
  ambient: number,
): number {
  if (!w.revisions.includes(LEAN_TO_REVISION)) return ambient;
  const m = leanToExposure(w, a);
  if (!m || ambient !== m.ambient) return ambient;
  const exchange = round(ambient + m.avoidedChill),
    // The insulation the ordinary update uses (forestPhysiology), unchanged.
    insulation = Math.max(
      0,
      Number(a.extensionState.insulation ?? 0),
      ...w.objects
        .filter((o) => v7Interior(a.position, o.spatial))
        .map((o) => Number(o.data.insulation ?? 0)),
    ),
    body = a.vitals.temperature,
    without = shelterTemperature(body, ambient, insulation, false).temperature,
    sheltered = shelterTemperature(
      body,
      exchange,
      insulation,
      false,
    ).temperature;
  forestEvent(
    w,
    'weather-lean-to-exposure-measured',
    m.withheld
      ? `The shelter gave no protection this round: ${m.withheld}.`
      : `Under the cover ${String(Math.round(m.rainReaching * 100) / 100)} of rain index ${String(Math.round(m.rain * 100) / 100)} reached the body and wind chill was cut by ${String(Math.round(m.windShield * 100))}%; body ${sheltered.toFixed(3)} instead of ${without.toFixed(3)} in the open. Air temperature is unchanged.`,
    a.position,
    a.id,
    {
      ...m,
      exchange,
      bodyBefore: body,
      unshelteredBody: without,
      shelteredBody: sheltered,
      avoidedCooling: round(sheltered - without),
    },
    m.target,
  );
  const e = w.events.at(-1);
  if (e?.type === 'weather-lean-to-exposure-measured') e.interface = LEAN_TO_ID;
  return exchange;
}
