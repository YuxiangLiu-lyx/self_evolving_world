import type {
  V7Action,
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7Load, v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  V7ComputePause,
  v7Clone,
  v7Id,
  v7Json,
  v7RoundNumber,
  v7Validate,
} from './continuous-data.js';
import {
  v7Distance,
  v7ShapeDistance,
  v7Visible,
} from './continuous-geometry.js';
import { v7NavigateStep } from './continuous-kernel.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { openConditions } from './open-physical.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import { isWarmingFire, warmingStage } from './long-ex27-fire-physics.js';
import { LOCAL_SCAN } from './long-ex27-local-scan.js';
import {
  VEGETATION_TOUCH as T,
  legObserved,
  resolveLane,
  touchCoverage,
  touchLanes,
} from './long-ex27-vegetation-touch-physics.js';
import type {
  LedgerEntry,
  Pt,
  TouchLane,
  TouchPatch,
} from './long-ex27-vegetation-touch-physics.js';

/** ex27: search reachable surfaces and vegetation by touch. A bounded session of one engine step
 * a round: first the movement legs, each advanced one kernel navigate step at a time
 * (v7NavigateStep, the kernel.navigate of foundation-forest@1, priced first on a discarded copy
 * of the world), then the contact lanes, one lane a round, resolved by the surface-contact
 * resolver and written to the coverage ledger. Every step is preceded by fresh checks of life,
 * health 20, body 7, the next ordinary body update (7 and health 20, simulated on a discarded copy
 * with the step's cost), the 10-energy reserve and the remaining round, energy and distance
 * ceilings. Nothing is created, collected, eaten or rewarded; hidden stock is never read. */

const ID = 'search-vegetation-by-touch';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['assess', 'search', 'resume', 'cancel'] as const;
const NAVIGATE = { ability: 'navigate', handler: 'kernel.navigate' };
const P = {
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  cold: COLD_RESPONSE.cold,
  light: LOCAL_SCAN.light,
  keep: 8,
} as const;
const EVENTS = {
  assessed: 'vegetation-touch-assessed',
  refused: 'vegetation-touch-refused',
  moveStarted: 'vegetation-touch-move-started',
  movePartial: 'vegetation-touch-move-partial',
  moveComplete: 'vegetation-touch-move-complete',
  moveBlocked: 'vegetation-touch-move-blocked',
  contactStarted: 'vegetation-touch-contact-started',
  contactPartial: 'vegetation-touch-contact-partial',
  contactComplete: 'vegetation-touch-contact-complete',
  contactBlocked: 'vegetation-touch-contact-blocked',
  paused: 'vegetation-touch-paused',
  cancelled: 'vegetation-touch-cancelled',
  report: 'vegetation-touch-report',
} as const;
const LABELS = {
  seen: 'visible identification',
  touch: 'unidentified touch',
  structure: 'surface contacted; structure unresolved',
} as const;
const NEVER =
  'no digging, climbing, breaking, shaking, extracting, tasting or travel through unobserved terrain; creates, reveals, collects or eats no food; reads no hidden stock; no nutrition, warmth, healing or reward';
const UNKNOWN = [
  'fine plant structure (fruit, leaves, stems) is not represented: structure unresolved',
  'touch does not identify species or certify edibility',
  'food quantity is not resolvable by this contact',
  'unswept, out-of-reach and off-surface parts say nothing about what lies there',
];

type Status =
  'active' | 'paused' | 'completed' | 'stopped' | 'cancelled' | 'ended';
interface Reason {
  code: string;
  text: string;
}
interface Session extends V7Data {
  operation: string;
  id: string;
  actor: string;
  status: Status;
  purpose: string;
  targets: { id: string; revision: string }[];
  region: boolean;
  patches: TouchPatch[];
  lanes: TouchLane[];
  route: Pt[];
  leg: number;
  legStarted: boolean;
  limits: { rounds: number; energy: number; distance: number };
  used: { rounds: number; energy: number; distance: number; moves: number };
  ledger: LedgerEntry[];
  interruptions: { tick: number; reason: string }[];
  startedAt: number;
  lastStep: number;
  endedAt: number | null;
  stopReason: string | null;
  /** The compiled quote accepted at the start. */
  quote: V7Data;
}
interface Plan {
  targets: V7Object[];
  region: boolean;
  patches: TouchPatch[];
  route: Pt[];
  limits: { rounds: number; energy: number; distance: number };
  purpose: string;
}

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const open = (s: Session | null): s is Session =>
  !!s && (s.status === 'active' || s.status === 'paused');
function session(a: V7Actor): Session | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as Session) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
const save = (a: V7Actor, s: Session) => {
  a.extensionState[STATE] = v7Json(s);
};
const pose = (a: V7Actor) => ({
  x: round(a.position.x),
  y: round(a.position.y),
  angle: round(a.angle),
});
/** The engine's own conversion: config.dt time units a round at config.speed, divided by the
 * local travel factor in development worlds (exactly as the kernel navigate step). */
function conversion(w: V7World, at: Pt) {
  const factor = w.config.development ? openConditions(w, at).travelFactor : 1;
  return {
    timeUnitsPerRound: w.config.dt,
    speedPerTimeUnit: w.config.speed,
    travelFactor: round(factor),
    distancePerRound: round((w.config.speed * w.config.dt) / factor),
  };
}

/** The next ordinary body update on a discarded copy after a step's cost (and pose). */
function forecast(w: V7World, a: V7Actor, cost: number, at: Pt = a.position) {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  me.vitals.energy = round(Math.max(0, me.vitals.energy - cost));
  me.position = { ...at };
  forestPhysiology(copy, me);
  const v = me.vitals;
  if (![v.temperature, v.health, v.satiety].every(Number.isFinite)) return null;
  return {
    temperature: round(v.temperature),
    health: round(v.health),
    satiety: round(v.satiety),
  };
}

/** Life, health 20, body 7 and the next update's 7 and health 20; unknown is not a pass. */
function bodyChecks(w: V7World, a: V7Actor, cost: number, at?: Pt): Reason[] {
  const v = a.vitals,
    out: Reason[] = [],
    add = (code: string, why: string) => out.push({ code, text: why });
  if (v.health <= 0) return [{ code: 'not-alive', text: 'you are not alive' }];
  if (v.health < P.collapse)
    add('health-below-20', `your health ${two(v.health)} is below 20`);
  if (v.temperature < P.cold)
    add(
      'body-below-7',
      `your body temperature ${two(v.temperature)} is below 7, where cold damage has begun: movement and hand contact are refused`,
    );
  const next = forecast(w, a, cost, at);
  if (!next)
    add('forecast-unknown', 'the next body update could not be forecast');
  else {
    if (next.temperature < P.cold)
      add(
        'forecast-below-7',
        `the next ordinary body update would bring your temperature to ${two(next.temperature)}, below 7`,
      );
    if (next.health < P.collapse)
      add(
        'forecast-health-below-20',
        `the next ordinary body update would bring your health to ${two(next.health)}, below 20`,
      );
  }
  return out;
}

/** Exposure of the ordinary body updates, disclosed before acceptance. */
function exposure(w: V7World, a: V7Actor, rounds: number) {
  const k: { rain?: number; temperature: number; indoor: boolean } =
      forestClimate(w, a.position),
    next = forecast(w, a, T.assessEnergy);
  return {
    rounds,
    outdoors: !k.indoor,
    rain: k.rain ?? null,
    airTemperature: k.temperature,
    body: round(a.vitals.temperature),
    satiety: round(a.vitals.satiety),
    nextUpdate: next,
    cold:
      a.vitals.temperature < P.cold
        ? `body ${two(a.vitals.temperature)} is below 7: each ordinary update in cold rain can cost health`
        : 'body at or above 7',
    hunger: `satiety ${two(a.vitals.satiety)} keeps falling each round; nothing here feeds you`,
  };
}

const lit = (w: V7World, a: V7Actor, at: Pt) => {
  const k = forestClimate(w, at);
  return (
    (k.indoor ? k.light : k.daylight) > P.light && v7Visible(w, a.position, at)
  );
};
const hot = (o: V7Object, tick: number) =>
  isWarmingFire(o) && ['burning', 'smoldering'].includes(warmingStage(o, tick));
const overlaps = (o: V7Object, p: TouchPatch) =>
  v7ShapeDistance({ x: p.x, y: p.y }, o.spatial) <= (p.side / 2) * Math.SQRT2;

/** Surfaces a patch may contact now: the named targets, or in a region every represented
 * vegetation or exposed object meeting the patch (never fires, enclosures or people). */
function surfaces(
  w: V7World,
  s: Pick<Session, 'targets' | 'region'>,
  p: TouchPatch,
) {
  if (!s.region)
    return s.targets
      .map((t) => w.objects.find((o) => o.id === t.id))
      .filter((o): o is V7Object => !!o);
  return w.objects.filter(
    (o) => !o.spatial.enclosure && !isWarmingFire(o) && overlaps(o, p),
  );
}

const num = (v: unknown) => (v === undefined ? NaN : Number(v));
function points(v: unknown): Pt[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v)) return null;
  const out: Pt[] = [];
  for (const x of v) {
    if (!isData(x)) return null;
    const p = { x: Number(x.x), y: Number(x.y) };
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    out.push(p);
  }
  return out;
}

/** Parses and checks the request into a plan; reasons are refusals before any cost. */
function compile(
  c: V7ActionContext,
  needLimits: boolean,
): {
  plan: Plan | null;
  reasons: Reason[];
} {
  const { world: w, actor: a, action } = c,
    args = action.args,
    reasons: Reason[] = [],
    add = (code: string, why: string) => reasons.push({ code, text: why });
  const purpose = text(args.purpose).trim();
  if (!purpose) add('no-purpose', 'state a purpose for the search');
  const rounds = num(args.maxRounds),
    energy = num(args.maxEnergy),
    distance = num(args.maxDistance);
  if (needLimits || args.maxRounds !== undefined) {
    if (!(Number.isInteger(rounds) && rounds >= 1))
      add('round-ceiling', 'maxRounds must be a finite positive whole number');
    if (!(Number.isFinite(energy) && energy > 0))
      add('energy-ceiling', 'maxEnergy must be finite and positive');
    if (!(Number.isFinite(distance) && distance >= 0))
      add('distance-ceiling', 'maxDistance must be finite and 0 or more');
  }
  const id = text(args.target).replace(/^object:/, '');
  const known = new Set([...a.memory.objects.map((m) => m.object.id)]);
  const target = id ? (w.objects.find((o) => o.id === id) ?? null) : null;
  if (id && (!target || !known.has(id)))
    add('unknown-target', `${id} is not an object you have observed`);
  if (target && (target.spatial.enclosure || hot(target, w.tick)))
    add('not-a-surface', `${id} is not vegetation or an exposed object`);
  if (
    target &&
    (target.data.injurious === true ||
      w.events.some(
        (e) => e.type === 'injured' && e.actor === a.id && e.target === id,
      ))
  )
    add('injurious', `${id} is known to injure`);
  const given = points(args.patches),
    route = points(args.route);
  if (!given || given.length > T.maxPatches)
    add(
      'patches',
      `patches is a list of at most ${String(T.maxPatches)} {x, y, side}`,
    );
  if (!route || route.length > T.maxWaypoints)
    add('route', `route is a list of at most ${String(T.maxWaypoints)} {x, y}`);
  const raw = Array.isArray(args.patches) ? args.patches : [];
  let patches: TouchPatch[] = (given ?? []).map((p, i) => {
    const r0 = raw[i],
      side = isData(r0) && r0.side !== undefined ? Number(r0.side) : T.side;
    return { x: round(p.x), y: round(p.y), side: round(side) };
  });
  if (!patches.length && target)
    patches = [
      { x: round(target.spatial.x), y: round(target.spatial.y), side: T.side },
    ];
  if (!patches.length)
    add('no-patch', 'give an observed target or at least one patch');
  for (const p of patches)
    if (!(p.side >= T.minSide - 1e-9 && p.side <= T.side + 1e-9))
      add('patch-side', 'a patch side is 0.1 to 0.5 m');
  if (target)
    for (const p of patches)
      if (!overlaps(target, p))
        add(
          'patch-off-target',
          `a patch at (${two(p.x)}, ${two(p.y)}) does not meet ${id}`,
        );
  // Water, fire and people are never surfaces.
  for (const p of patches) {
    const h = p.side / 2,
      cells = [
        [p.x - h, p.y - h],
        [p.x + h, p.y - h],
        [p.x - h, p.y + h],
        [p.x + h, p.y + h],
        [p.x, p.y],
      ].map(
        ([x = 0, y = 0]) => w.terrain[Math.floor(y)]?.[Math.floor(x)] ?? '',
      );
    if (cells.some((g) => g === '~' || g === '='))
      add('water', 'a patch lies on water');
    if (w.objects.some((o) => hot(o, w.tick) && overlaps(o, p)))
      add('fire', 'a burning or smoldering fire meets a patch');
    if (
      w.actors.some(
        (o) =>
          o.id !== a.id &&
          o.vitals.health > 0 &&
          v7Distance(o.position, p) <= o.radius + h * Math.SQRT2,
      )
    )
      add('person', 'a person is in a patch: people are not surfaces');
    if (
      !a.memory.cells.includes(
        `${String(Math.floor(p.x))},${String(Math.floor(p.y))}`,
      )
    )
      add('unobserved', 'a patch lies in terrain you have not observed');
  }
  // Optional route. Without one, when the first patch is not wholly within reach, an automatic
  // approach stops 0.28 m short of its centre (0.28 + half its diagonal is within 0.65 m).
  const legs = [...(route ?? [])];
  const end = legs.at(-1) ?? a.position,
    first = patches[0];
  if (
    first &&
    !legs.length &&
    v7Distance(end, first) + (first.side / 2) * Math.SQRT2 > T.reach + 1e-9
  ) {
    const d = v7Distance(a.position, first),
      k = (d - T.approach) / d;
    legs.push({
      x: round(a.position.x + (first.x - a.position.x) * k),
      y: round(a.position.y + (first.y - a.position.y) * k),
    });
  }
  let from: Pt = a.position;
  for (const p of legs) {
    const bad = legObserved(w, a, from, p);
    if (bad)
      add('route-unsafe', `a route leg is not on observed dry ground: ${bad}`);
    from = p;
  }
  if (reasons.length) return { plan: null, reasons };
  return {
    plan: {
      targets: target ? [target] : [],
      region: !target,
      patches,
      route: legs,
      limits: {
        rounds: Number.isFinite(rounds) ? rounds : 1,
        energy: Number.isFinite(energy) ? energy : T.assessEnergy,
        distance: Number.isFinite(distance) ? distance : 0,
      },
      purpose,
    },
    reasons,
  };
}

/** The compiled quote: conversion, route distances, navigation time, lanes, energy, exposure. */
function quote(w: V7World, a: V7Actor, plan: Plan) {
  const conv = conversion(w, a.position),
    load = v7Load(w, a),
    loadFactor = round(
      1 +
        Math.max(0, load - 3) *
          0.15 *
          (w.config.experience?.carryingScale ?? 1),
    );
  let from: Pt = a.position;
  const legs = plan.route.map((p) => {
    const d = round(v7Distance(from, p));
    from = p;
    return {
      to: p,
      distance: d,
      rounds: Math.ceil(d / conv.distancePerRound - 1e-9),
    };
  });
  const routeDistance = round(legs.reduce((n, l) => n + l.distance, 0)),
    navigationRounds = legs.reduce((n, l) => n + l.rounds, 0),
    navigationEnergy = round(
      routeDistance * T.moveEnergy * conv.travelFactor * loadFactor,
    );
  // Lanes predicted from the planned final pose on present geometry.
  const ghost = v7Clone(a);
  ghost.position = { ...from };
  const s = {
    targets: plan.targets.map((o) => ({ id: o.id, revision: o.revision })),
    region: plan.region,
  };
  const lanes = plan.patches.flatMap((p, i) => touchLanes(from, p, i));
  const predicted = lanes.map((l) => {
    const p = plan.patches[l.patch];
    return p
      ? resolveLane(w, ghost, l, surfaces(w, s, p))
      : resolveLane(w, ghost, l, []);
  });
  const contactLanes = predicted.filter((x) => x.status !== 'empty').length,
    rounds = navigationRounds + contactLanes,
    energy = round(navigationEnergy + contactLanes * T.laneEnergy);
  return {
    conversion: conv,
    carriedLoad: round(load),
    loadFactor,
    legs,
    routeDistance,
    navigationRounds,
    navigationTimeUnits: round(navigationRounds * conv.timeUnitsPerRound),
    navigationEnergy,
    lanesPlanned: lanes.length,
    contactLanes,
    contactRounds: contactLanes,
    contactEnergy: round(contactLanes * T.laneEnergy),
    predictedContactLength: round(
      predicted.reduce((n, x) => n + x.contacted, 0),
    ),
    totalRounds: rounds,
    totalEnergy: energy,
    ceilings: plan.limits,
    fitsCeilings:
      rounds <= plan.limits.rounds &&
      energy <= plan.limits.energy + 1e-9 &&
      routeDistance <= plan.limits.distance + 1e-9,
    exposure: exposure(w, a, rounds),
    note: 'navigation distance and energy are straight-leg estimates; only actual travel is charged',
  };
}

function meta(
  w: V7World,
  a: V7Actor,
  mode: string,
  outcome: string,
  s: Session | null,
  extra: V7Data = {},
): V7Data {
  return {
    operation: ID,
    mode,
    actor: a.id,
    round: w.tick,
    targetReference: s?.targets.map((t) => t.id) ?? [],
    targetRevision: s?.targets.map((t) => t.revision) ?? [],
    pose: pose(a),
    lane: null,
    coverage: s ? touchCoverage(s.patches, s.ledger) : null,
    interval: { start: s?.startedAt ?? w.tick, end: w.tick },
    progress: s
      ? {
          legsDone: s.leg,
          legs: s.route.length,
          lanesDone: s.ledger.length,
          lanes: s.lanes.length,
          rounds: s.used.rounds,
          energy: s.used.energy,
          distance: s.used.distance,
          timeUnits: round(s.used.rounds * w.config.dt),
        }
      : null,
    obstruction: null,
    outcome,
    label: null,
    reward: 'none',
    visual: {
      component: 'vegetation-touch',
      state: outcome,
      handSweep: false,
      coverageTrace: false,
      darknessKept: true,
      discoverySparkle: false,
      collectedIcon: false,
      foodGain: false,
      warmthEffect: false,
      success: false,
    },
    ...extra,
  };
}
function say(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
): string | null {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type !== type) return null;
  e.interface = ID;
  return e.id;
}
function refuse(
  c: V7ActionContext,
  mode: string,
  reasons: Reason[],
  extra: V7Data = {},
): V7HandlerResult {
  const { world: w, actor: a } = c,
    first = reasons[0]?.text ?? 'refused';
  say(
    w,
    a,
    EVENTS.refused,
    `Touch search (${mode}) refused before any cost: ${first}.${
      reasons.length > 1
        ? ` Also: ${reasons
            .slice(1)
            .map((x) => x.text)
            .join('; ')}.`
        : ''
    } Nothing was spent, moved or touched; this says nothing about what lies around you.`,
    {
      ...meta(w, a, mode, 'refused', null),
      reasonCodes: reasons.map((x) => x.code),
      reason: first,
      paidEnergy: 0,
      ...extra,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Identification basis and coarse, mechanically supported features of a contacted surface. */
function contactOf(w: V7World, a: V7Actor, o: V7Object): V7Data {
  const at = { x: o.spatial.x, y: o.spatial.y },
    seen = lit(w, a, at),
    k = forestClimate(w, at),
    m = a.memory.objects.find((x) => x.object.id === o.id),
    prior = Object.values(a.memory.knowledge ?? {})
      .filter((x) => x.subject === o.id)
      .map((x) => ({ key: x.key, property: x.property, tick: x.tick }));
  return {
    id: o.id,
    revision: o.revision,
    label: seen ? LABELS.seen : LABELS.touch,
    structure: LABELS.structure,
    identification: seen
      ? `${o.name} as ordinary sight shows it in adequate light; familiarity is not safety`
      : 'touch only: not identified',
    features: {
      firmness: o.spatial.solid ? 'rigid exterior' : 'yielding exterior',
      wetness: k.moisture >= 0.7 ? 'wet' : k.moisture >= 0.3 ? 'damp' : 'dry',
    },
    priorEvidence: {
      seenAt: m ? m.seenAt : null,
      records: prior,
    },
    food: 'not resolvable by this contact; edibility not certified',
  };
}

function close(
  w: V7World,
  a: V7Actor,
  s: Session,
  status: Status,
  reason: string,
): V7HandlerResult {
  s.status = status;
  s.endedAt = w.tick;
  s.stopReason = reason;
  const coverage = touchCoverage(s.patches, s.ledger);
  const ids = [...new Set(s.ledger.flatMap((e) => e.surfaces))].sort();
  const contacts = ids
    .map((id) => w.objects.find((o) => o.id === id))
    .filter((o): o is V7Object => !!o)
    .map((o) => contactOf(w, a, o));
  const key = JSON.stringify({
    actor: a.id,
    targets: s.targets,
    lanes: s.ledger.map((e) => [e.patch, e.lane, e.status, e.contacted]),
    surfaces: ids,
  });
  const informative =
    s.ledger.some((e) => e.contacted > 0) &&
    !reports(a).some((r) => r.informationKey === key);
  const report: V7Data = {
    report: s.id,
    actor: a.id,
    purpose: s.purpose,
    observedAt: w.tick,
    interval: { start: s.startedAt, end: w.tick },
    result: status,
    stopReason: reason,
    targets: s.targets,
    region: s.region,
    patches: s.patches,
    coverage,
    ledger: s.ledger,
    travel: { distance: s.used.distance, moves: s.used.moves },
    timeUnits: round(s.used.rounds * w.config.dt),
    rounds: s.used.rounds,
    energy: s.used.energy,
    contacts,
    interruptions: s.interruptions,
    unknown: UNKNOWN,
    negativeScope: contacts.length
      ? null
      : 'only the swept lane segments, within the resolver limits; never that the place holds no food',
    informationKey: key,
    informative,
    experience:
      'evidence only: no existing executable rule supports this credit; award 0',
    inventory: 'unchanged',
    never: NEVER,
  };
  a.extensionState[REPORTS] = [...reports(a), report].slice(-P.keep);
  save(a, s);
  const evidence = say(
    w,
    a,
    status === 'cancelled' ? EVENTS.cancelled : EVENTS.report,
    `Touch search ${s.id} ${status} (${reason}): ${String(coverage.lanesComplete)} complete, ${String(coverage.lanesPartial)} partial and ${String(coverage.lanesBlocked)} blocked lane(s); ${two(coverage.contactedArea)} m2 contacted; ${two(s.used.distance)} travelled; ${String(s.used.rounds)} round(s) and ${two(s.used.energy)} energy spent, not refunded. ${contacts.length ? `Contacted: ${contacts.map((x) => `${text(x.id)} (${text(x.label)}; ${LABELS.structure})`).join(', ')}.` : 'No surface contacted.'} Nothing collected or eaten.`,
    {
      ...meta(w, a, 'search', status, s),
      report,
      paidEnergy: 0,
    },
    s.targets[0]?.id ?? null,
  );
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'touch search',
    value: {
      report: s.id,
      result: status,
      targets: s.targets.map((t) => t.id).join(', '),
      contactedArea: coverage.contactedArea,
    },
    method: 'touch',
    condition: `round ${String(w.tick)}`,
    evidence: evidence ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, remaining: 0, writes: [] };
}

function pause(w: V7World, a: V7Actor, s: Session, reason: string) {
  s.status = 'paused';
  s.interruptions = [...s.interruptions, { tick: w.tick, reason }];
  save(a, s);
  say(
    w,
    a,
    EVENTS.paused,
    `Touch search ${s.id} paused before its next step: ${reason}. Nothing was spent for that step; completed work stays recorded; resume rechecks everything; cancel ends it.`,
    meta(w, a, 'search', 'paused', s, { obstruction: reason }),
    s.targets[0]?.id ?? null,
  );
  return { complete: true, remaining: 0, writes: [] };
}

const remaining = (s: Session) =>
  s.route.length - s.leg + s.lanes.length - s.ledger.length;

/** One movement segment: the kernel navigate step, priced first on a discarded copy. */
function move(c: V7ActionContext, s: Session): V7HandlerResult {
  const { world: w, actor: a } = c,
    goal = s.route[s.leg];
  if (!goal) return { complete: true, writes: [] };
  const contract = w.abilities.find((x) => x.id === NAVIGATE.ability);
  if (contract?.handler !== NAVIGATE.handler)
    return pause(w, a, s, 'the ordinary navigate interface is unavailable');
  const action: V7Action = {
    interface: NAVIGATE.ability,
    args: { target: '', x: goal.x, y: goal.y },
  };
  v7Validate(contract.parameters, action.args);
  const copy = v7Clone(w),
    ghost = copy.actors.find((x) => x.id === a.id);
  if (!ghost) return pause(w, a, s, 'your body could not be found');
  let done: boolean;
  try {
    done = v7NavigateStep(
      copy,
      ghost,
      action,
      null,
      c.work,
      () => undefined,
    ).complete;
  } catch (error) {
    if (error instanceof V7ComputePause) throw error;
    const why = error instanceof Error ? error.message : 'navigation failed';
    say(
      w,
      a,
      EVENTS.moveBlocked,
      `Movement toward (${two(goal.x)}, ${two(goal.y)}) blocked before any step: ${why}. Nothing was spent for it.`,
      meta(w, a, 'search', 'blocked', s, { obstruction: why }),
      null,
    );
    return pause(w, a, s, `movement blocked: ${why}`);
  }
  const d = round(v7Distance(a.position, ghost.position)),
    e = round(a.vitals.energy - ghost.vitals.energy),
    conv = conversion(w, a.position);
  const reasons: Reason[] = [];
  if (s.used.rounds + 1 > s.limits.rounds)
    reasons.push({
      code: 'round-ceiling',
      text: 'the round ceiling is reached',
    });
  if (s.used.distance + d > s.limits.distance + 1e-9)
    reasons.push({
      code: 'distance-ceiling',
      text: `the next segment of ${two(d)} would pass the distance ceiling`,
    });
  if (s.used.energy + e > s.limits.energy + 1e-9)
    reasons.push({
      code: 'energy-ceiling',
      text: `the next segment's ${two(e)} energy would pass the energy ceiling`,
    });
  if (a.vitals.energy - e < P.reserve - 1e-9)
    reasons.push({
      code: 'reserve',
      text: 'the next segment would leave less than 10 energy',
    });
  if (reasons.length)
    return close(w, a, s, 'stopped', reasons[0]?.text ?? 'ceiling');
  const body = bodyChecks(w, a, e, ghost.position),
    bad = legObserved(w, a, a.position, ghost.position);
  if (bad) body.push({ code: 'route-unsafe', text: bad });
  if (d > conv.distancePerRound + 1e-6)
    body.push({
      code: 'speed',
      text: 'the segment would be faster than navigate',
    });
  if (body.length) return pause(w, a, s, body[0]?.text ?? 'unsafe');
  if (!s.legStarted) {
    s.legStarted = true;
    say(
      w,
      a,
      EVENTS.moveStarted,
      `Moving toward (${two(goal.x)}, ${two(goal.y)}) through navigate, one bounded segment a round.`,
      meta(w, a, 'search', 'moving', s, { leg: { index: s.leg, to: goal } }),
      null,
    );
  }
  const from = { ...a.position },
    before = a.vitals.energy;
  const result = v7NavigateStep(w, a, action, null, c.work, () => undefined);
  if (
    a.position.x !== ghost.position.x ||
    a.position.y !== ghost.position.y ||
    a.vitals.energy !== ghost.vitals.energy ||
    result.complete !== done
  )
    throw new Error('The navigate step differed from its priced copy.');
  const moved = round(v7Distance(from, a.position)),
    paid = round(before - a.vitals.energy);
  s.used = {
    rounds: s.used.rounds + 1,
    energy: round(s.used.energy + paid),
    distance: round(s.used.distance + moved),
    moves: s.used.moves + 1,
  };
  const reached = result.complete || v7Distance(a.position, goal) < 0.03;
  say(
    w,
    a,
    reached ? EVENTS.moveComplete : EVENTS.movePartial,
    `${reached ? 'Reached' : 'Moved toward'} (${two(goal.x)}, ${two(goal.y)}): ${moved.toFixed(3)} travelled for ${paid.toFixed(3)} energy in 1 round (${two(s.used.distance)} of at most ${two(s.limits.distance)}).`,
    meta(w, a, 'search', reached ? 'moved' : 'moving', s, {
      segment: {
        from,
        to: { ...a.position },
        distance: moved,
        energy: paid,
        conversion: conv,
      },
    }),
    null,
  );
  if (reached) {
    s.leg += 1;
    s.legStarted = false;
  }
  return finish(c, s);
}

/** One contact lane: the resolver from the present pose, written to the ledger. */
function sweep(c: V7ActionContext, s: Session): V7HandlerResult {
  const { world: w, actor: a } = c;
  for (;;) {
    const lane = s.lanes[s.ledger.length];
    if (!lane) return finish(c, s);
    const patch = s.patches[lane.patch];
    if (!patch) return finish(c, s);
    const entry = (
      status: string,
      o: ReturnType<typeof resolveLane> | null,
      list: V7Object[],
      energy: number,
    ): LedgerEntry => ({
      patch: lane.patch,
      lane: lane.lane,
      status,
      tick: w.tick,
      pose: pose(a),
      geometry: {
        from: lane.from,
        to: lane.to,
        width: lane.width,
        length: lane.length,
      },
      contacted: o?.contacted ?? 0,
      area: o?.area ?? 0,
      off: o?.off ?? 0,
      beyond: o?.beyond ?? 0,
      unswept: o?.unswept ?? 0,
      surfaces: o?.surfaces ?? [],
      revisions: (o?.surfaces ?? []).map(
        (id) => list.find((x) => x.id === id)?.revision ?? '',
      ),
      obstruction: o?.obstruction ?? null,
      energy,
    });
    // Changed target geometry invalidates future lanes only.
    const changed = s.targets.find((t) => {
      const o = w.objects.find((x) => x.id === t.id);
      return !o || o.revision !== t.revision;
    });
    const list = surfaces(w, s, patch);
    if (changed) {
      s.ledger = [...s.ledger, entry('invalidated', null, list, 0)];
      continue;
    }
    const predicted = resolveLane(w, a, lane, list);
    if (predicted.status === 'empty') {
      s.ledger = [...s.ledger, entry('empty', predicted, list, 0)];
      continue;
    }
    const reasons: Reason[] = [];
    if (s.used.rounds + 1 > s.limits.rounds)
      reasons.push({
        code: 'round-ceiling',
        text: 'the round ceiling is reached',
      });
    if (s.used.energy + T.laneEnergy > s.limits.energy + 1e-9)
      reasons.push({
        code: 'energy-ceiling',
        text: "a lane's 0.2 energy would pass the energy ceiling",
      });
    if (a.vitals.energy - T.laneEnergy < P.reserve - 1e-9)
      reasons.push({
        code: 'reserve',
        text: 'a lane would leave less than 10 energy',
      });
    if (reasons.length)
      return close(w, a, s, 'stopped', reasons[0]?.text ?? 'ceiling');
    const body = bodyChecks(w, a, T.laneEnergy);
    if (body.length) return pause(w, a, s, body[0]?.text ?? 'unsafe');
    const geometry = {
      patch: lane.patch,
      lane: lane.lane,
      from: lane.from,
      to: lane.to,
      width: lane.width,
    };
    say(
      w,
      a,
      EVENTS.contactStarted,
      `Hand sweep of lane ${String(lane.lane + 1)} of patch ${String(lane.patch + 1)} begins (${two(lane.width)} m wide, ${two(lane.length)} m long).`,
      meta(w, a, 'search', 'sweeping', s, { lane: geometry }),
      s.targets[0]?.id ?? null,
    );
    v7Spend(a, T.laneEnergy);
    const o = resolveLane(w, a, lane, list);
    s.ledger = [...s.ledger, entry(o.status, o, list, T.laneEnergy)];
    s.used = {
      ...s.used,
      rounds: s.used.rounds + 1,
      energy: round(s.used.energy + T.laneEnergy),
    };
    const contacts = o.surfaces
      .map((id) => list.find((x) => x.id === id))
      .filter((x): x is V7Object => !!x)
      .map((x) => contactOf(w, a, x));
    say(
      w,
      a,
      o.status === 'complete'
        ? EVENTS.contactComplete
        : o.status === 'partial'
          ? EVENTS.contactPartial
          : EVENTS.contactBlocked,
      `Lane ${String(lane.lane + 1)} ${o.status}: ${two(o.contacted)} m of surface contacted (${o.area.toFixed(3)} m2); ${two(o.off)} m off any surface and ${two(o.beyond)} m beyond reach not counted${o.obstruction ? `; stopped at ${o.obstruction}` : ''}. ${contacts.length ? `${contacts.map((x) => `${text(x.id)}: ${text(x.label)}; ${LABELS.structure}`).join('; ')}.` : 'No surface contacted.'} 0.2 energy, 1 round.`,
      meta(w, a, 'search', o.status, s, {
        lane: { ...geometry, stopAt: o.stopAt },
        obstruction: o.obstruction,
        label: contacts[0]?.label ?? null,
        contacts,
        paidEnergy: T.laneEnergy,
        visual: {
          component: 'vegetation-touch',
          state: o.status,
          handSweep: true,
          coverageTrace: o.contacted > 0,
          darknessKept: true,
          discoverySparkle: false,
          collectedIcon: false,
          foodGain: false,
          warmthEffect: false,
          success: false,
        },
      }),
      o.surfaces[0] ?? null,
    );
    if (o.obstruction) {
      s.lastStep = w.tick;
      return pause(w, a, s, `the hand met ${o.obstruction}`);
    }
    return finish(c, s);
  }
}

function finish(c: V7ActionContext, s: Session): V7HandlerResult {
  const { world: w, actor: a } = c;
  s.lastStep = w.tick;
  if (remaining(s) <= 0)
    return close(w, a, s, 'completed', 'every planned step is done');
  if (s.used.rounds >= s.limits.rounds)
    return close(w, a, s, 'stopped', 'the round ceiling is reached');
  save(a, s);
  return { complete: false, remaining: remaining(s), writes: [] };
}

function advance(c: V7ActionContext, s: Session): V7HandlerResult {
  if (c.actor.vitals.health <= 0)
    return close(c.world, c.actor, s, 'ended', 'not alive');
  s.status = 'active';
  return s.leg < s.route.length ? move(c, s) : sweep(c, s);
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const { plan, reasons } = compile(c, false);
  if (!plan) return refuse(c, 'assess', reasons);
  const v = a.vitals,
    out: Reason[] = [];
  if (v.health <= 0)
    return refuse(c, 'assess', [
      { code: 'not-alive', text: 'you are not alive' },
    ]);
  if (v.health < P.collapse)
    out.push({
      code: 'health-below-20',
      text: `your health ${two(v.health)} is below 20`,
    });
  if (v.energy - T.assessEnergy < P.reserve - 1e-9)
    out.push({
      code: 'reserve',
      text: 'assessment would leave less than 10 energy',
    });
  if (action.args.maxRounds !== undefined && plan.limits.rounds < 1)
    out.push({ code: 'round-ceiling', text: 'the round ceiling is below 1' });
  if (
    action.args.maxEnergy !== undefined &&
    plan.limits.energy < T.assessEnergy - 1e-9
  )
    out.push({
      code: 'energy-ceiling',
      text: 'the energy ceiling is below 0.2',
    });
  const q = quote(w, a, plan),
    next = forecast(w, a, T.assessEnergy),
    cold = v.temperature < P.cold || !next || next.temperature < P.cold;
  if (cold && action.args.acceptExposure !== true)
    out.push({
      code: 'exposure-not-accepted',
      text: `assessment takes 1 round of ordinary cold and hunger exposure (body ${two(v.temperature)}, next update ${next ? two(next.temperature) : 'unknown'}, satiety ${two(v.satiety)}); give acceptExposure true to accept it`,
    });
  if (out.length) return refuse(c, 'assess', out, { quote: q });
  v7Spend(a, T.assessEnergy);
  const search = bodyChecks(w, a, T.laneEnergy);
  if (!q.fitsCeilings)
    search.push({
      code: 'ceilings',
      text: 'the quoted rounds, energy or distance exceed the ceilings',
    });
  say(
    w,
    a,
    EVENTS.assessed,
    `Assessed a touch search (0.2 energy, 1 round; nothing moved or touched): ${String(q.legs.length)} leg(s), ${two(q.routeDistance)} distance in about ${String(q.navigationRounds)} round(s) at ${String(q.conversion.distancePerRound)} a round (${String(q.conversion.timeUnitsPerRound)} time unit a round), ${String(q.contactLanes)} contact lane(s), about ${two(q.totalEnergy)} energy and ${String(q.totalRounds)} round(s). ${search.length ? `A search is not executable now: ${search[0]?.text ?? ''}.` : 'A search is executable now, with fresh checks before every step.'} Exposure: ${q.exposure.cold}; ${q.exposure.hunger}.`,
    {
      ...meta(w, a, 'assess', 'assessed', null),
      quote: q,
      searchExecutableNow: !search.length,
      searchReasons: search.map((x) => x.code),
      paidEnergy: T.assessEnergy,
    },
    plan.targets[0]?.id ?? null,
  );
  return { complete: true, writes: [] };
}

function start(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    prior = session(a);
  if (open(prior))
    return refuse(c, 'search', [
      { code: 'open', text: `search ${prior.id} is open: resume or cancel it` },
    ]);
  const { plan, reasons } = compile(c, true);
  if (!plan) return refuse(c, 'search', reasons);
  const q = quote(w, a, plan),
    first = plan.route[0];
  const checks = bodyChecks(w, a, first ? 0 : T.laneEnergy);
  if (q.routeDistance > plan.limits.distance + 1e-9)
    checks.push({
      code: 'distance-ceiling',
      text: `the route's ${two(q.routeDistance)} exceeds maxDistance`,
    });
  if (a.vitals.energy - T.laneEnergy < P.reserve - 1e-9)
    checks.push({
      code: 'reserve',
      text: 'a step would leave less than 10 energy',
    });
  if (!q.contactLanes)
    checks.push({
      code: 'nothing-reachable',
      text: 'no lane reaches a represented surface from the planned pose',
    });
  if (checks.length) return refuse(c, 'search', checks, { quote: q });
  const end = plan.route.at(-1) ?? a.position;
  const s: Session = {
    operation: ID,
    id: v7Id(w, 'touch'),
    actor: a.id,
    status: 'active',
    purpose: plan.purpose,
    targets: plan.targets.map((o) => ({ id: o.id, revision: o.revision })),
    region: plan.region,
    patches: plan.patches,
    lanes: plan.patches.flatMap((p, i) => touchLanes(end, p, i)),
    route: plan.route,
    leg: 0,
    legStarted: false,
    limits: plan.limits,
    used: { rounds: 0, energy: 0, distance: 0, moves: 0 },
    ledger: [],
    interruptions: [],
    startedAt: w.tick,
    lastStep: -1,
    endedAt: null,
    stopReason: null,
    quote: q,
  };
  return advance(c, s);
}

function resume(c: V7ActionContext): V7HandlerResult {
  const s = session(c.actor);
  if (!open(s))
    return refuse(c, 'resume', [
      {
        code: 'nothing-open',
        text: 'no search is open: completed work is not repeated',
      },
    ]);
  return advance(c, s);
}

function cancel(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    s = session(a);
  if (!open(s))
    return refuse(c, 'cancel', [
      {
        code: 'nothing-open',
        text: 'no search is open and nothing runs in the background',
      },
    ]);
  return close(w, a, s, 'cancelled', 'cancelled by you; free');
}

/** A session left without a step for a round is paused (lazily; no background process). */
function lapse(w: V7World, a: V7Actor) {
  const s = session(a);
  if (s?.status === 'active' && s.lastStep < w.tick - 1) {
    s.status = 'paused';
    s.interruptions = [
      ...s.interruptions,
      { tick: w.tick, reason: 'a round passed without a search step' },
    ];
    save(a, s);
  }
}

function execute(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    mode = text(c.action.args.mode);
  const s = session(a),
    continuing =
      !!s &&
      s.status === 'active' &&
      s.lastStep === w.tick - 1 &&
      c.operation?.first === false &&
      (mode === 'search' || mode === 'resume');
  if (continuing) return advance(c, s);
  lapse(w, a);
  if (mode === 'assess') return assess(c);
  if (mode === 'search') return start(c);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  return refuse(c, mode, [
    { code: 'mode', text: `mode is one of ${MODES.join(', ')}` },
  ]);
}

export const LONG_EX27_VEGETATION_TOUCH: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Search reachable vegetation and exposed surfaces by touch in a bounded session: navigate segments, then one five-lane hand sweep a round, resolved against represented exterior geometry and hand reach and written to a coverage ledger. Keeps the body-7, next-update and health-20 lines; creates, reveals, collects and eats nothing.',
  reuse: {
    experiment:
      'navigate (foundation-forest@1 kernel.navigate, base:navigate:1) is the movement dependency: its collision, load, travel time and interruption, one priced step a round; search-surfaces-by-touch@1 and examine-material-by-touch@1 are related prior implementations (0.65 m reach, lane sweep, refusal, report and lifecycle patterns; not their floor-only geometry or plant exclusion); pickup, gather and eat stay separate actions',
    source:
      'continuous-kernel.ts (v7NavigateStep); forest-environment.ts (forestPhysiology on a discarded copy); open-physical.ts (openConditions travel factor); long-ex27-cold-response-physics.ts (COLD_RESPONSE); long-ex27-local-scan.ts (LOCAL_SCAN); long-ex27-fire-physics.ts (isWarmingFire, warmingStage); continuous-geometry.ts; forest-climate.ts (forestClimate, forestEvent); continuous-base.ts (v7Load, v7ObjectSchema)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the surface-contact resolver, the coverage ledger, the compiled quote and the session lifecycle. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Search reachable surfaces and vegetation by touch',
      function:
        'For a stated purpose, sweep the exterior of an observed plant or exposed object, or of what a bounded patch region meets, by hand: optional movement along observed dry ground through navigate, then up to five 0.1 m lanes a 0.5 m patch, one lane a round, recording coverage, contacts and unknowns. assess quotes it without touching.',
      equivalence: 'environment:reachable-vegetation:tactile-sweep:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          purpose: { type: 'string', maxLength: 200 },
          target: { type: 'string', maxLength: 200 },
          patches: {
            type: 'array',
            items: v7ObjectSchema({
              x: { type: 'number' },
              y: { type: 'number' },
              side: { type: 'number', minimum: 0.1, maximum: 0.5 },
            }),
          },
          route: {
            type: 'array',
            items: v7ObjectSchema({
              x: { type: 'number' },
              y: { type: 'number' },
            }),
          },
          maxDistance: { type: 'number', minimum: 0 },
          maxRounds: { type: 'integer', minimum: 1 },
          maxEnergy: { type: 'number', minimum: 0 },
          acceptExposure: { type: 'boolean' },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible' },
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds, no energy. assess: 1 round, 0.2 energy, no movement or contact; a quote of the engine round conversion, route distances, navigation rounds, contact lanes, energy and body-update exposure; below body 7 it needs acceptExposure true. search needs finite maxRounds (1+), maxEnergy (>0) and maxDistance (0+; 0 is stationary). Movement: navigate segments, one a round, its actual distance x 2 (more when loaded). Each started lane: 1 round, 0.2 energy, also when stopped by an obstruction. Before every segment and lane: alive, health 20+, body 7+, the next body update 7+ with health 20+, 10 energy kept, ceilings. Refusals, pauses and cancel are free; nothing is refunded.',
      effects:
        'Records requested versus contacted lane length and area (only on represented surfaces within 0.65 m with a clear hand path), travel, rounds, energy, contacted object IDs and revisions, firmness and wetness, identification basis (sight in adequate light, else unidentified touch) and "surface contacted; structure unresolved". A negative covers only swept lanes. No stock, inventory or ownership change; no food, warmth or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.contactComplete,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: null,
        interruption: 'cancel',
        progress:
          'One engine step a round: navigate segments, then lanes. Ledger, travel, rounds, energy, pose, target revisions and remaining ceilings persist. A round without a step pauses the session; resume rechecks everything; changed target geometry invalidates future lanes only. Cancel is immediate and free. Death ends it once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  onDeath(w, a) {
    const s = session(a);
    if (open(s)) close(w, a, s, 'ended', 'ended by death');
  },
};

export {
  ID as VEGETATION_TOUCH_ID,
  REVISION as VEGETATION_TOUCH_REVISION,
  EVENTS as VEGETATION_TOUCH_EVENTS,
};
