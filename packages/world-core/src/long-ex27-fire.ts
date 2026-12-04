import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Point,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Id,
  v7Json,
  v7Number,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import {
  v7Distance,
  v7Inside,
  v7Obstacles,
  v7Reach,
  v7SegmentClear,
  v7ShapeDistance,
  v7Visible,
} from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openConditions } from './open-physical.js';
import { openRemember } from './open-foundation.js';
import { ex19MaterialGround } from './long-ex19-material-contact.js';
import {
  collectiveJobs,
  workAllocations,
  workCreate,
  workFind,
  workPay,
  workReserve,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import { BURN, HEAT } from './long-thermal-physics.js';
import {
  SMALL_FIRE,
  SMALL_FIRE_COVERS,
  SMALL_FIRE_COVER_MASS,
  SMALL_FIRE_EXPOSURE,
  smallFireCombustible,
  smallFireComposition,
  smallFireConsume,
  smallFireCover,
  smallFireExposed,
  smallFireFuelMass,
  smallFireLot,
  smallFireLotMass,
  smallFireLotWater,
  smallFireOf,
  smallFireOffer,
  smallFireTinder,
  smallFireWeather,
} from './long-ex21-small-combustion-physics.js';
import type {
  SmallFire,
  SmallFireCover,
} from './long-ex21-small-combustion-physics.js';
import {
  WARMING,
  WARMING_EVENTS as EVENTS,
  WARMING_ID as ID,
  WARMING_KIND,
  WARMING_MATERIALS,
  WARMING_MEASURE,
  WARMING_REVISION as REVISION,
  WARMING_STATE,
  WARMING_USES,
  isWarmingFire,
  warmingBedRecord,
  warmingBurnEstimate,
  warmingChemical,
  warmingEvent,
  warmingFireRound,
  warmingFires,
  warmingLotEnergy,
  warmingOf,
  warmingRefresh,
  warmingStage,
  warmingStaged,
  warmingTransferHeat,
} from './long-ex27-fire-physics.js';
import type { WarmingRecord, WarmingUse } from './long-ex27-fire-physics.js';

/** ex27: establish and tend a small warming fire. A general operation: inspect sites, materials
 * and sources; prepare an outdoor bed with owned material and a set-aside extinguishing cover;
 * light it only by carrying flame from an existing, verified burning bed; tend, measure and
 * smother it. The bed burns by the reused ex21 physics whoever is present. */

const HANDLER = `long.${ID}`;
const MODES = [
  'inspect',
  'prepare',
  'ignite',
  'tend',
  'measure',
  'extinguish',
  'resume',
  'cancel',
] as const;
const SITE_KEY = `long:${ID}:site`;

interface FireFields {
  fire?: string | null;
  siteX?: number;
  siteY?: number;
  use?: string;
  item?: string;
  requested?: number;
  handled?: number;
  arranged?: boolean;
  steps?: V7Data[];
  source?: string;
  allocated?: number;
  attemptsMade?: number;
  lastAttempt?: number;
  warned?: V7Data[];
  plan?: V7Data;
  stopReason?: string | null;
}
type Job = CollectiveWork & FireFields;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const jobs = (w: V7World) => collectiveJobs(w, ID) as Job[];
const tenthsOf = (lots: V7Stack[]) =>
  lots.reduce((n, s) => n + foodTenths(s.quantity), 0);
const escrowOf = (w: V7World, j: Job) =>
  w.stacks.filter((s) => s.reservedFor === j.id && s.quantity > 0);
const units = (f: SmallFire, tinder: boolean) =>
  round(
    f.lots
      .filter((l) => (l.role === 'tinder') === tinder)
      .reduce((n, l) => n + l.quantity, 0),
  );
const massOf = (w: V7World, lots: V7Stack[]) =>
  round(
    lots.reduce(
      (n, s) => n + s.quantity * smallFireComposition(w, s).unitMass,
      0,
    ),
  );

/** The person's record of the current or last work order; it confers nothing. */
function summary(w: V7World, j: Job): V7Data {
  const o = w.objects.find((x) => x.id === j.fire);
  return {
    operation: ID,
    actionId: j.id,
    actor: j.owner,
    order: j.mode,
    status: j.status,
    fire: j.fire ?? null,
    site: j.siteX === undefined ? null : { x: j.siteX, y: j.siteY ?? 0 },
    use: j.use ?? null,
    item: j.item ?? null,
    requested: j.requested ?? 0,
    handled: j.handled ?? 0,
    remaining: round((j.requested ?? 0) - (j.handled ?? 0)),
    setAside: tenthsOf(escrowOf(w, j)) / 10,
    source: j.source ?? null,
    allocatedTinder: j.allocated ?? null,
    attemptsMade: j.attemptsMade ?? 0,
    warned: j.warned ?? [],
    rounds: j.completedWork,
    paidEnergy: round(j.paidEnergy),
    stopReason: j.stopReason ?? null,
    visual: {
      component: `${WARMING_KIND}-work`,
      state: j.status,
      order: j.mode,
      fireStage: o && isWarmingFire(o) ? warmingStage(o, w.tick) : null,
      // An attempt shows hands at the source and the bed, never a flame of its own.
      attemptRound: j.lastAttempt ?? null,
    },
  };
}
function sync(w: V7World, a: V7Actor, j: Job): void {
  a.extensionState[WARMING_STATE] = summary(w, j);
}

/** Why this body cannot do the hand work now, or null. */
function incapable(a: V7Actor): string | null {
  if (a.vitals.health <= 0) return 'you are not alive';
  if (a.vitals.health < WARMING.collapse)
    return `your health ${shown(a.vitals.health)} is below 20: the body has collapsed and cannot do hand work`;
  return null;
}
/** Why paying `cost` now is not allowed, or null: every paid step leaves 10 energy. */
function unaffordable(a: V7Actor, cost: number, extra = 0): string | null {
  return a.vitals.energy + 1e-8 < cost + extra + WARMING.reserve
    ? `energy ${shown(a.vitals.energy)} would fall below the 10-energy reserve (this step ${shown(cost)}${extra ? `, then ${shown(extra)} more for what it commits` : ''})`
    : null;
}

function bedSpatial(p: V7Point): V7Spatial {
  return {
    x: p.x,
    y: p.y,
    angle: 0,
    shape: { kind: 'circle', radius: SMALL_FIRE.bedRadius },
    solid: false,
    interaction: SMALL_FIRE.reach,
    entrances: [],
  };
}
const visible = (w: V7World, a: V7Actor, o: V7Object) =>
  v7ShapeDistance(a.position, o.spatial) <= w.config.vision &&
  (!!o.spatial.enclosure || v7Visible(w, a.position, o.spatial));

/** Static site checks of a bed footprint at p (no bed, or the bed `self`). */
function siteProblems(w: V7World, p: V7Point, self: string | null): string[] {
  const r = SMALL_FIRE.bedRadius,
    out: string[] = [];
  if (!v7Inside(w, p, r)) out.push('the bed does not fit inside the land');
  if (forestClimate(w, p).indoor)
    out.push(
      'enclosed: no implemented airflow model supports air supply and smoke exhaust here, so an enclosed site is refused; inspect an outdoor site',
    );
  for (const q of [
    p,
    ...[0, 1, 2, 3].map((i) => ({
      x: p.x + r * Math.cos((i * Math.PI) / 2),
      y: p.y + r * Math.sin((i * Math.PI) / 2),
    })),
  ])
    if (
      ex19MaterialGround(w, q) ||
      openConditions(w, q).regime === 'saturated soil'
    ) {
      out.push(
        'not firm dry ground: water, a wet bank, waterlogged or saturated soil',
      );
      break;
    }
  const close = w.objects.find(
    (o) =>
      o.id !== self &&
      v7ShapeDistance(p, o.spatial) <
        (isWarmingFire(o) ? r + SMALL_FIRE_EXPOSURE : SMALL_FIRE_EXPOSURE),
  );
  if (close)
    out.push(
      `${close.name} (${close.id}) lies within the 0.45 m clearance of the bed`,
    );
  const probe: V7Object = {
    id: self ?? '',
    kind: WARMING_KIND,
    name: '',
    spatial: bedSpatial(p),
    visual: { component: '', color: '', accent: '', label: '', state: '' },
    data: {},
    createdBy: null,
    createdAt: 0,
    revision: REVISION,
  };
  const loose = smallFireExposed(w, probe).items;
  if (loose.length)
    out.push(
      `loose combustible material lies within 0.45 m: ${loose.map((s) => s.id).join(', ')}`,
    );
  const body = w.actors.find(
    (x) => x.vitals.health > 0 && v7Distance(x.position, p) < x.radius + r,
  );
  if (body) out.push(`${body.name} stands on the footprint`);
  return out;
}

/** A clear 1 m path straight away from the bed behind where the person stands, or a reason. */
function retreat(w: V7World, a: V7Actor, p: V7Point): string | null {
  const d = v7Distance(a.position, p);
  const to = {
    x:
      a.position.x +
      ((a.position.x - p.x) / Math.max(1e-9, d)) * WARMING.retreat,
    y:
      a.position.y +
      ((a.position.y - p.y) / Math.max(1e-9, d)) * WARMING.retreat,
  };
  return d > 1e-6 &&
    v7Inside(w, to, a.radius) &&
    v7SegmentClear(a.position, to, a.radius, v7Obstacles(w))
    ? null
    : 'no clear 1 m retreat path straight away from the bed behind you';
}

/** People other than you within `radius` of p. */
const peopleWithin = (w: V7World, a: V7Actor, p: V7Point, radius: number) =>
  w.actors.filter(
    (x) =>
      x.id !== a.id &&
      x.vitals.health > 0 &&
      v7Distance(x.position, p) < radius,
  );

/** Why an owned stack cannot be laid for this use, or null. */
function unsuitable(w: V7World, s: V7Stack, use: WarmingUse): string | null {
  const r = w.resources.find((x) => x.id === s.resource);
  if (!r) return `${s.resource} is unknown`;
  if (
    s.componentLots ||
    s.mantle ||
    s.frictionKit ||
    s.waterCup ||
    s.materialLayer ||
    Object.keys(s.processing ?? {}).length
  )
    return 'equipment, a combined lot or worked material; only plain units are laid';
  if (use === 'cover')
    return (SMALL_FIRE_COVERS as readonly string[]).includes(s.resource)
      ? null
      : `${s.resource} is not sand or clay; only these close the bed to air here`;
  if (r.nutrition > 0) return `${s.resource} is food; food is never fuel here`;
  const m = WARMING_MATERIALS[s.resource];
  if (!m || !smallFireCombustible(w, s.resource))
    return `${s.resource} is not a supported fuel (dry-grass, bark, moss, reed, branch, birch, oak or willow)`;
  if (use === 'tinder' && !(m.tinder && smallFireTinder(w, s.resource)))
    return `${s.resource} is not fine tinder (dry-grass, bark, moss or reed)`;
  return null;
}

/** The person's own bed named as target, in reach. */
function ownBed(c: V7ActionContext): V7Object {
  const id = text(c.action.args.target);
  if (!id) throw nothing('Name your bed (target).');
  const o = c.world.objects.find((x) => x.id === id && isWarmingFire(x));
  if (!o) throw nothing('target is not a bed of this operation.');
  if (smallFireOf(o).builder !== c.actor.id)
    throw nothing(`${o.id} was prepared by someone else; only they work it.`);
  if (!v7Reach(c.actor, o.spatial))
    throw nothing(`${o.id} is out of reach: come within arm's length.`);
  return o;
}

function newBed(w: V7World, a: V7Actor, p: V7Point, site: V7Data): V7Object {
  const air = smallFireWeather(w, p).temperature;
  const fire: SmallFire = {
    version: 1,
    builder: a.id,
    laidAt: w.tick,
    lit: false,
    litAt: null,
    embers: 0,
    burnFraction: 0,
    covered: false,
    coveredAt: null,
    covers: [],
    lots: [],
    bed: round(air),
    air: round(air),
    wind: 0,
    rain: 0,
    pool: 0,
    offered: 0,
    ledger: {
      laid: 0,
      caught: 0,
      rain: 0,
      ember: 0,
      brands: 0,
      burned: 0,
      ash: 0,
      exhaust: 0,
      vapour: 0,
      dust: 0,
      cover: 0,
      coverVapour: 0,
    },
    heat: {
      released: 0,
      vapour: 0,
      bed: 0,
      actors: 0,
      environment: 0,
      loss: 0,
      probes: 0,
      cover: 0,
    },
    ignitions: 0,
    failures: 0,
    inspections: [],
    verifiedCold: null,
    flameOutAt: null,
    lastTick: -1,
    log: [],
  };
  const warming: WarmingRecord = {
    version: WARMING.version,
    arrangedAt: w.tick,
    site,
    attempts: [],
    failure: null,
    planned: null,
    plannedAt: null,
    inspections: [],
    pending: [],
    transferHeat: 0,
    transferWater: 0,
    oxygen: 0,
    roundBurned: 0,
    roundExhaust: 0,
    roundReleased: 0,
  };
  const o: V7Object = {
    id: v7Id(w, 'warming-fire'),
    kind: WARMING_KIND,
    name: 'Small fire bed',
    spatial: bedSpatial(p),
    visual: {
      component: WARMING_KIND,
      color: '#7a6a52',
      accent: '#a89470',
      label: 'Prepared bed, unlit',
      state: 'prepared-unlit',
    },
    data: { fire, warming, availableHeat: 0 },
    // Observers see only the stage; readings come from inspection.
    createdBy: null,
    createdAt: w.tick,
    revision: REVISION,
  };
  w.objects.push(o);
  warmingRefresh(w, o);
  return o;
}

/** Owned stacks and their suitability, for inspection. */
function materials(w: V7World, a: V7Actor): V7Data[] {
  return w.stacks
    .filter((s) => s.owner === a.id && !s.reservedFor && s.quantity > 0)
    .slice(0, 6)
    .map((s) => {
      const comp = smallFireComposition(w, s),
        share = comp.unitMass > 0 ? round(comp.unitWater / comp.unitMass) : 0,
        uses = WARMING_USES.filter((u) => !unsuitable(w, s, u));
      const lot = smallFireLot(
        w,
        { item: s.id, resource: s.resource, origin: s.origin, role: 'fuel' },
        1,
        comp,
      );
      return {
        item: s.id,
        resource: s.resource,
        quantity: s.quantity,
        unitMassKg: comp.unitMass,
        waterShare: share,
        uses: uses.length ? uses : 'none',
        chemicalMJPerUnit: uses.some((u) => u !== 'cover')
          ? round((warmingLotEnergy(w, lot) * HEAT.fuelJoules) / 1e6)
          : 0,
      };
    });
}

/** Burning beds in sight: a flame, or an ember bed at 300 C or more. */
function sourceState(w: V7World, o: V7Object): string | null {
  const f = warmingBedRecord(o);
  if (!f || f.covered || !f.lit) return null;
  if (f.burnFraction > 0 && f.lastTick >= w.tick - 1) return 'flame';
  return f.bed >= SMALL_FIRE.hotIgnition ? 'embers' : null;
}
function sourcesInSight(w: V7World, a: V7Actor) {
  return w.objects
    .filter((o) => warmingBedRecord(o) && sourceState(w, o) && visible(w, a, o))
    .map((o) => ({
      source: o.id,
      state: sourceState(w, o),
      distance: round(v7Distance(a.position, o.spatial)),
      reachable: v7Reach(a, o.spatial),
    }));
}

/** The prepare work estimate a site inspection publishes. */
function estimate(
  w: V7World,
  a: V7Actor,
  bed: V7Object | null,
  owned: V7Data[],
): V7Data {
  const f = bed ? smallFireOf(bed) : null,
    staged = bed ? massOf(w, warmingStaged(w, bed)) : 0,
    tinder = Math.max(0, BURN.tinder - (f ? units(f, true) : 0)),
    fuel = Math.max(0, BURN.kindling - (f ? units(f, false) : 0)),
    coverKg = Math.max(0, SMALL_FIRE_COVER_MASS - staged),
    cover = owned.find(
      (m) => Array.isArray(m.uses) && m.uses.includes('cover'),
    ),
    coverUnits =
      coverKg > 0
        ? Math.ceil(
            (coverKg / Math.max(1e-9, Number(cover?.unitMassKg ?? 1.4))) * 10 -
              1e-9,
          ) / 10
        : 0,
    handled = round(tinder + fuel + coverUnits),
    handlingRounds =
      Math.ceil(tinder) + Math.ceil(fuel) + Math.ceil(coverUnits),
    arrange = bed ? 0 : 1,
    extinguishRounds = Math.ceil(
      SMALL_FIRE_COVER_MASS /
        Math.min(
          SMALL_FIRE_COVER_MASS,
          Number(cover?.unitMassKg ?? 1.4) * (WARMING.perRound / 10),
        ) -
        1e-9,
    );
  const energy = round(
    arrange * WARMING.arrange +
      handled * WARMING.handle +
      WARMING.attempt +
      extinguishRounds * WARMING.handle,
  );
  return {
    siteArrangement: { rounds: arrange, energy: arrange * WARMING.arrange },
    handling: {
      tinderUnits: round(tinder),
      fuelUnits: round(fuel),
      coverKg: round(coverKg),
      coverUnits,
      rounds: handlingRounds,
      energy: round(handled * WARMING.handle),
    },
    ignition: {
      planRounds: 1,
      attemptRounds: 1,
      energy: WARMING.attempt,
      maxAttempts: WARMING.attempts,
    },
    extinguish: {
      rounds: extinguishRounds,
      energy: extinguishRounds * WARMING.handle,
    },
    totalRounds: arrange + handlingRounds + 2 + extinguishRounds,
    totalEnergy: energy,
    reserve: WARMING.reserve,
    energyNow: a.vitals.energy,
    affordable: a.vitals.energy + 1e-8 >= energy + WARMING.reserve,
    notIncluded:
      'gathering, picking up and travel keep their own costs; owned material is needed first',
  };
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  if (a.vitals.energy + 1e-8 < WARMING.observe)
    throw nothing(
      `Inspection is an observation at 0.2 energy, as probe; you have ${shown(a.vitals.energy)}.`,
    );
  const target = text(action.args.target)
    ? w.objects.find((o) => o.id === action.args.target && isWarmingFire(o))
    : undefined;
  if (text(action.args.target) && !target)
    throw nothing('target is not a bed of this operation.');
  if (target && !v7Reach(a, target.spatial))
    throw nothing(`${target.id} is out of reach: come within arm's length.`);
  const hasXY = action.args.x !== undefined || action.args.y !== undefined;
  if (hasXY && target) throw nothing('Name either a target bed or x and y.');
  const site = hasXY
    ? { x: v7Number(action.args.x, 'x'), y: v7Number(action.args.y, 'y') }
    : null;
  if (site && !v7Reach(a, bedSpatial(site)))
    throw nothing(
      'Inspect a site within reach: its 0.2 m bed must lie within arm’s length of where you stand.',
    );
  const distance =
    action.args.distance === undefined
      ? null
      : v7Number(action.args.distance, 'distance', 0, WARMING.hazard);
  if (distance !== null && !target)
    throw nothing('distance plans an approach to a target bed.');
  v7Spend(a, WARMING.observe);
  const here = forestClimate(w, a.position),
    owned = materials(w, a),
    sources = sourcesInSight(w, a),
    gatherable = w.objects
      .filter(
        (o) =>
          typeof o.data.resource === 'string' &&
          (WARMING_MATERIALS[o.data.resource] !== undefined ||
            (SMALL_FIRE_COVERS as readonly string[]).includes(
              o.data.resource,
            )) &&
          visible(w, a, o),
      )
      .slice(0, 6)
      .map((o) => ({
        object: o.id,
        resource: text(o.data.resource),
        distance: round(v7Distance(a.position, o.spatial)),
        reachable: v7Reach(a, o.spatial),
      }));
  const point =
    site ?? (target ? { x: target.spatial.x, y: target.spatial.y } : null);
  const wx = point ? smallFireWeather(w, point) : null;
  const back = point ? retreat(w, a, point) : null;
  const problems = point
    ? [...siteProblems(w, point, target?.id ?? null), ...(back ? [back] : [])]
    : [];
  const zone = point
    ? peopleWithin(w, a, point, WARMING.hazard).map((x) => x.id)
    : [];
  const warn = point
    ? peopleWithin(w, a, point, w.config.vision).map((x) => x.id)
    : [];
  let bed: V7Data | null = null;
  let cold = false;
  if (target) {
    const f = smallFireOf(target),
      r = warmingOf(target);
    r.inspections = [...r.inspections, { actor: a.id, tick: w.tick }].slice(-6);
    cold =
      !f.lit &&
      (f.covered || f.ignitions > 0) &&
      f.verifiedCold === null &&
      f.bed <= f.air + SMALL_FIRE.cooled;
    if (cold) f.verifiedCold = w.tick;
    const staged = warmingStaged(w, target);
    bed = {
      fire: target.id,
      stage: warmingStage(target, w.tick),
      flame: f.lit && f.burnFraction > 0,
      embers: f.lit && f.burnFraction <= 0,
      bedTemperature: {
        reading: round(Math.round(f.bed * 10) / 10),
        uncertainty: round(Math.max(5, Math.abs(f.bed) * 0.1)),
        air: round(f.air),
      },
      fuel: f.lots.map((l) => ({
        item: l.item,
        resource: l.resource,
        use: l.role,
        quantity: round(l.quantity),
        waterShare: round(smallFireLotWater(l)),
      })),
      tinderUnits: units(f, true),
      fuelUnits: units(f, false),
      fuelKg: round(smallFireFuelMass(f)),
      chemicalMJ: round(warmingChemical(f) / 1e6),
      coverStagedKg: massOf(w, staged),
      coverNeededKg: SMALL_FIRE_COVER_MASS,
      coverLaidKg: round(r.pending.reduce((n, x) => n + x.mass, 0)),
      covered: f.covered,
      attempts: r.attempts.length,
      lastFailure: r.failure,
      burnedKg: f.ledger.burned,
      ashKg: f.ledger.ash,
      releasedMJ: round(f.heat.released / 1e6),
      ...(f.lit ? { burnEstimate: warmingBurnEstimate(f) } : {}),
    };
    warmingRefresh(w, target);
  }
  let approach: V7Data | null = null;
  if (target && distance !== null) {
    const f = smallFireOf(target),
      d0 = v7Distance(a.position, target.spatial),
      u =
        d0 > 1e-9
          ? {
              x: (a.position.x - target.spatial.x) / d0,
              y: (a.position.y - target.spatial.y) / d0,
            }
          : { x: 1, y: 0 },
      p = {
        x: round(target.spatial.x + u.x * distance),
        y: round(target.spatial.y + u.y * distance),
      },
      off = distance >= SMALL_FIRE.bedRadius + a.radius + 0.05,
      clear =
        v7Inside(w, p, a.radius) &&
        v7SegmentClear(a.position, p, a.radius, v7Obstacles(w));
    approach = {
      x: p.x,
      y: p.y,
      distance,
      offTheBed: off,
      clearPath: clear,
      withinHeatRange: distance < SMALL_FIRE.warmthRange,
      lawAtMost: round(
        SMALL_FIRE.warmth *
          (f.lit ? f.burnFraction : 0) *
          Math.max(0, 1 - distance / SMALL_FIRE.warmthRange) *
          (1 - 0.5 * f.wind),
      ),
      use:
        off && clear
          ? 'navigate there; heat is limited by the near-field share and is not guaranteed'
          : 'not a safe approach point',
    };
  }
  const tinderOwned = owned.some(
      (m) => Array.isArray(m.uses) && m.uses.includes('tinder'),
    ),
    fuelOwned = owned.some(
      (m) => Array.isArray(m.uses) && m.uses.includes('fuel'),
    ),
    coverOwned = owned.some(
      (m) => Array.isArray(m.uses) && m.uses.includes('cover'),
    ),
    tf = target ? smallFireOf(target) : null;
  const missing = [
    ...(sources.some((s) => s.reachable)
      ? []
      : [
          sources.length
            ? 'a verified burning source within reach (one is in sight)'
            : 'a verified burning source: no flame or ember of a bed is in sight, and this operation lights only by carrying flame from one',
        ]),
    ...(tinderOwned || (tf && units(tf, true) >= BURN.tinder)
      ? []
      : ['suitable tinder (owned dry-grass, bark, moss or reed)']),
    ...(fuelOwned || (tf && units(tf, false) >= BURN.kindling)
      ? []
      : ['owned fuel (a supported material)']),
    ...(point && !problems.length
      ? []
      : [
          'a validated safe site: an outdoor, clear, firm bed site within reach',
        ]),
    ...(coverOwned ||
    (target && massOf(w, warmingStaged(w, target)) >= SMALL_FIRE_COVER_MASS)
      ? []
      : [
          `an extinguishing arrangement: ${SMALL_FIRE_COVER_MASS.toFixed(2)} kg of sand or clay set aside at the bed`,
        ]),
  ];
  const status = missing.length ? 'unresolved' : 'inspected';
  const findings: V7Data = {
    status,
    body: a.vitals.temperature,
    health: a.vitals.health,
    energy: a.vitals.energy,
    here: {
      air: here.temperature,
      enclosed: here.indoor,
      airflowModel: 'none: enclosed sites are refused',
    },
    materials: v7Json(owned),
    sourcesInSight: v7Json(sources),
    supportedMaterialsInSight: v7Json(gatherable),
    ...(point
      ? {
          site: {
            x: point.x,
            y: point.y,
            problems,
            ground: openConditions(w, point).regime,
            air: wx?.temperature ?? null,
            rain: wx?.rain ?? null,
            wind: wx?.wind ?? null,
            ignitionLimits: {
              rain: BURN.rain,
              wind: BURN.wind,
              douses: BURN.rainOut,
            },
            peopleInHeatZone: zone,
            peopleToWarn: warn,
            clearance: SMALL_FIRE_EXPOSURE,
            hazardRadius: WARMING.hazard,
          },
          estimate: estimate(w, a, target ?? null, owned),
        }
      : {}),
    ...(bed ? { bed } : {}),
    ...(approach ? { approach } : {}),
    missing,
  };
  if (site)
    a.extensionState[SITE_KEY] = {
      x: site.x,
      y: site.y,
      tick: w.tick,
      problems,
    };
  openRemember(c, {
    key: `${ID}:inspection`,
    subject: ID,
    property: 'fire site, materials and sources in reach',
    value: v7Json(findings),
    method:
      'direct observation of the site, your own material and beds in sight; the bed reading is hand-held; estimates are modelled',
    condition: `${here.indoor ? 'inside' : 'outside'}, ${status}`,
    verified: false,
  });
  warmingEvent(
    w,
    a.id,
    EVENTS.inspected,
    `Inspected (0.2 energy): ${status}.${missing.length ? ` Missing: ${missing.join('; ')}.` : ''}${problems.length ? ` Site: ${problems.join('; ')}.` : ''} No material, source or fire is created by inspecting.`,
    { operation: ID, actor: a.id, ...findings },
    target?.id ?? a.id,
    a.position,
  );
  if (target && cold)
    warmingEvent(
      w,
      a.id,
      EVENTS.verified,
      `${target.id} is out: no flame or ember and a bed reading within 5 C of the air. Safe extinction verified.`,
      {
        operation: ID,
        fire: target.id,
        reading: smallFireOf(target).bed,
        air: smallFireOf(target).air,
      },
      target.id,
      target.spatial,
    );
  return { complete: true, writes: target ? [target.id] : [] };
}

/** One paid prepare step: the site arrangement round, or at most one unit handled. */
function prepareStep(c: V7ActionContext, j: Job): V7HandlerResult {
  const { world: w, actor: a } = c;
  if (!j.arranged) {
    if (!workPay(c, j, WARMING.arrange))
      throw new Error('Energy changed before the arrangement.');
    a.vitals.energy = round(a.vitals.energy);
    j.paidEnergy = round(j.paidEnergy);
    const p = { x: j.siteX ?? a.position.x, y: j.siteY ?? a.position.y };
    const o = newBed(w, a, p, {
      x: p.x,
      y: p.y,
      checkedAt: w.tick,
      ground: openConditions(w, p).regime,
      enclosed: false,
    });
    j.arranged = true;
    j.fire = o.id;
    j.target = o.id;
    j.outputs = [o.id];
    j.steps = [
      ...(j.steps ?? []),
      { tick: w.tick, step: 'site', energy: WARMING.arrange },
    ];
    j.status = 'paused';
    sync(w, a, j);
    warmingEvent(
      w,
      a.id,
      EVENTS.arranged,
      `Arranged the bed site ${o.id} at (${shown(p.x)}, ${shown(p.y)}): a cleared 0.2 m patch of firm open ground, no digging (1 energy). Nothing is laid or lit yet; resume handles the set-aside material.`,
      { ...summary(w, j), fire: o.id, site: { x: p.x, y: p.y } },
      o.id,
      a.position,
    );
    return { complete: true, writes: [j.id, o.id] };
  }
  const o = w.objects.find((x) => x.id === j.fire);
  if (!o || !isWarmingFire(o)) throw new Error('Missing bed.');
  const f = smallFireOf(o),
    use = (j.use ?? 'fuel') as WarmingUse,
    left = foodTenths((j.requested ?? 0) - (j.handled ?? 0)),
    take = Math.min(WARMING.perRound, left),
    cost = round((take / 10) * WARMING.handle);
  if (!workPay(c, j, cost))
    throw new Error('Energy changed before the handling step.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  const moved: V7Data[] = [];
  let rest = take;
  for (const s of escrowOf(w, j)) {
    const n = Math.min(rest, foodTenths(s.quantity));
    if (!n) continue;
    const unit = smallFireComposition(w, s);
    if (use === 'cover') {
      const part: V7Stack = {
        ...materialPortion(s, n),
        id: v7Id(w, 'item'),
        owner: null,
        position: { x: o.spatial.x, y: o.spatial.y },
        reservedFor: o.id,
      };
      w.stacks.push(part);
      moved.push({
        item: part.id,
        from: s.id,
        resource: s.resource,
        origin: s.origin,
        quantity: n / 10,
        massKg: round((n / 10) * unit.unitMass),
      });
    } else {
      const lot = smallFireLot(
        w,
        { item: s.id, resource: s.resource, origin: s.origin, role: use },
        n / 10,
        unit,
      );
      lot.energy = warmingLotEnergy(w, lot);
      f.lots.push(lot);
      f.ledger.laid = round(f.ledger.laid + smallFireLotMass(lot));
      moved.push({
        item: s.id,
        resource: s.resource,
        origin: s.origin,
        quantity: n / 10,
        massKg: round(smallFireLotMass(lot)),
        waterShare: round(smallFireLotWater(lot)),
      });
    }
    foodSetQuantity(s, foodTenths(s.quantity) - n);
    rest -= n;
    if (!rest) break;
  }
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  j.handled = round((j.handled ?? 0) + take / 10);
  j.steps = [
    ...(j.steps ?? []),
    { tick: w.tick, step: use, quantity: take / 10, energy: cost },
  ].slice(-12);
  const done = (j.handled ?? 0) >= (j.requested ?? 0) - 1e-9;
  j.status = done ? 'completed' : 'paused';
  j.stopReason = null;
  warmingRefresh(w, o);
  sync(w, a, j);
  const injury =
    a.vitals.temperature < 7
      ? ' Your body is below 7: cold damage continues while you work.'
      : '';
  warmingEvent(
    w,
    a.id,
    EVENTS.placed,
    `Placed ${String(take / 10)} of your ${use === 'cover' ? 'covering material beside' : `${use} in`} ${o.id} (${shown(cost)} energy); mass, water and origin are kept.${injury}`,
    { operation: ID, actionId: j.id, fire: o.id, use, moved, energy: cost },
    o.id,
    a.position,
  );
  if (done)
    warmingEvent(
      w,
      a.id,
      EVENTS.prepared,
      `Preparation done: ${shown(j.handled ?? 0)} of ${use} handled. ${o.id} holds ${String(units(f, true))} tinder and ${String(units(f, false))} fuel units and ${shown(massOf(w, warmingStaged(w, o)))} kg of set-aside cover. It is unlit.`,
      { ...summary(w, j), stage: warmingStage(o, w.tick) },
      o.id,
      a.position,
    );
  return { complete: true, writes: [j.id, o.id] };
}

function prepare(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(
      `Your work order ${existing.id} is still open: resume or cancel it first.`,
    );
  const why = incapable(a);
  if (why) throw nothing(`No preparation: ${why}.`);
  const use = WARMING_USES.find((u) => u === action.args.use);
  if (!use) throw nothing('use is tinder, fuel or cover.');
  const quantity = v7Number(action.args.quantity, 'quantity', 0.1);
  const item = text(action.args.item);
  if (!item)
    throw nothing('Name your own material (item): gather or pick it up first.');
  const allocation = workAllocations(c, [{ itemId: item, quantity }]),
    stack = allocation[0]?.stack;
  if (!stack) throw nothing('The named material is not yours.');
  const bad = unsuitable(w, stack, use);
  if (bad) throw nothing(`Not usable as ${use}: ${bad}.`);
  const hasXY = action.args.x !== undefined || action.args.y !== undefined;
  let bed: V7Object | null = null;
  let site: V7Point | null = null;
  if (text(action.args.target)) {
    if (hasXY)
      throw nothing(
        'x and y only arrange a new site; omit them to add to your bed.',
      );
    bed = ownBed(c);
    const f = smallFireOf(bed);
    if (f.lit || f.covered || f.ignitions > 0)
      throw nothing(
        `${bed.id} is ${warmingStage(bed, w.tick)}: prepare only an unlit bed; feed a burning one with tend.`,
      );
  } else {
    site = { x: v7Number(action.args.x, 'x'), y: v7Number(action.args.y, 'y') };
    const seen = a.extensionState[SITE_KEY];
    if (
      !seen ||
      typeof seen !== 'object' ||
      Array.isArray(seen) ||
      Math.abs(Number(seen.x) - site.x) > 1e-6 ||
      Math.abs(Number(seen.y) - site.y) > 1e-6 ||
      w.tick - Number(seen.tick) > WARMING.inspected
    )
      throw nothing(
        'Inspect this exact site (x, y) within the last 10 rounds first: it publishes the work estimate.',
      );
    if (!v7Reach(a, bedSpatial(site)))
      throw nothing('The site must lie within reach of where you stand.');
    const problems = siteProblems(w, site, null);
    if (problems.length)
      throw nothing(`Not a safe site: ${problems.join('; ')}.`);
  }
  if (bed && use !== 'cover') {
    const added = quantity * smallFireComposition(w, stack).unitMass,
      present = smallFireFuelMass(smallFireOf(bed));
    if (present + added > SMALL_FIRE.capacity + 1e-9)
      throw nothing(
        `The 0.2 m bed holds ${String(SMALL_FIRE.capacity)} kg of fuel; it has ${shown(present)} kg and this adds ${shown(added)} kg.`,
      );
  } else if (!bed && use !== 'cover') {
    const added = quantity * smallFireComposition(w, stack).unitMass;
    if (added > SMALL_FIRE.capacity + 1e-9)
      throw nothing(
        `The 0.2 m bed holds ${String(SMALL_FIRE.capacity)} kg of fuel; this is ${shown(added)} kg.`,
      );
  }
  const first = bed
    ? (Math.min(WARMING.perRound, foodTenths(quantity)) / 10) * WARMING.handle
    : WARMING.arrange;
  const poor = unaffordable(a, first);
  if (poor) throw nothing(`No preparation: ${poor}.`);
  const rounds = (bed ? 0 : 1) + Math.ceil(foodTenths(quantity) / 10);
  const j: Job = workCreate(c, 'prepare', rounds);
  workReserve(c, j, allocation, false);
  j.fire = bed?.id ?? null;
  j.target = bed?.id ?? null;
  j.siteX = bed ? bed.spatial.x : (site?.x ?? a.position.x);
  j.siteY = bed ? bed.spatial.y : (site?.y ?? a.position.y);
  j.use = use;
  j.item = stack.id;
  j.requested = quantity;
  j.handled = 0;
  j.arranged = !!bed;
  j.steps = [];
  j.stopReason = null;
  return prepareStep(c, j);
}

/** Why the next prepare step cannot be done now, or null (fresh checks on resume). */
function prepareBlocked(w: V7World, a: V7Actor, j: Job): string | null {
  const why = incapable(a);
  if (why) return why;
  const left = foodTenths((j.requested ?? 0) - (j.handled ?? 0)),
    escrow = escrowOf(w, j);
  if (tenthsOf(escrow) < left)
    return 'part of the set-aside material is gone; cancel to take back what is left';
  const bad = escrow
    .map((s) => unsuitable(w, s, (j.use ?? 'fuel') as WarmingUse))
    .find((x) => x !== null);
  if (bad) return `the set-aside material is unsuitable now: ${bad}`;
  if (!j.arranged) {
    const p = { x: j.siteX ?? 0, y: j.siteY ?? 0 };
    if (!v7Reach(a, bedSpatial(p))) return 'the site is out of reach';
    const problems = siteProblems(w, p, null);
    if (problems.length)
      return `the site is no longer safe: ${problems.join('; ')}`;
    return unaffordable(a, WARMING.arrange);
  }
  const o = w.objects.find((x) => x.id === j.fire);
  if (!o || !isWarmingFire(o)) return 'your bed is gone';
  if (!v7Reach(a, o.spatial)) return `${o.id} is out of reach`;
  const f = smallFireOf(o);
  if (f.lit || f.covered) return `${o.id} is ${warmingStage(o, w.tick)} now`;
  return unaffordable(
    a,
    (Math.min(WARMING.perRound, left) / 10) * WARMING.handle,
  );
}

/** A source in sight and reach that holds flame or a bed at 300 C or more, with the heat a
 * carried portion needs, or the reason there is none. */
function verifiedSource(
  c: V7ActionContext,
  bed: V7Object,
  need: number,
): { source: V7Object; state: string } | string {
  const { world: w, actor: a } = c;
  const named = text(c.action.args.source);
  const candidates = w.objects.filter(
    (o) =>
      o.id !== bed.id &&
      warmingBedRecord(o) !== null &&
      (!named || o.id === named),
  );
  if (named && !candidates.length)
    return `no verified burning source: ${named} is not a bed that can hold flame`;
  const live = candidates.filter((o) => sourceState(w, o) && visible(w, a, o));
  if (!live.length)
    return 'no verified burning source: no flame or ember of a bed is in sight. Ignition is unavailable; this operation lights only by carrying flame from one, never by friction or sparks';
  const reach = live.filter((o) => v7Reach(a, o.spatial));
  if (!reach.length)
    return `no verified burning source within reach: ${live.map((o) => o.id).join(', ')} is in sight but beyond arm's length while you are at the bed`;
  const hot = reach.find(
    (o) => Number(o.data.availableHeat ?? 0) * 1e6 + 1e-6 >= need,
  );
  if (!hot)
    return `the burning source cannot give the ${shown(need / 1000)} kJ the carried tinder needs this round`;
  return { source: hot, state: sourceState(w, hot) ?? 'flame' };
}

/** The tinder lot a portion is carried from. */
const portionLot = (f: SmallFire) =>
  f.lots.find(
    (l) => l.role === 'tinder' && l.quantity >= WARMING.portion - 1e-9,
  );

/** Weather at the bed that would put out a carried flame, or null. */
function weatherFailure(
  w: V7World,
  o: V7Object,
): { condition: string; reason: string } | null {
  const wx = smallFireWeather(w, o.spatial);
  if (wx.rain > BURN.rain)
    return {
      condition: 'rain',
      reason: `rain ${shown(wx.rain)} above 0.15 put out the carried flame and wets the tinder`,
    };
  if (wx.wind > BURN.wind)
    return {
      condition: 'wind',
      reason: `wind ${shown(wx.wind)} above 0.65 blew out the carried flame and scatters the tinder`,
    };
  return null;
}

/** Checks before an ignition plan or attempt, all before any cost. */
function ignitionProblems(
  c: V7ActionContext,
  o: V7Object,
  allocated: number,
): {
  problems: string[];
  source: V7Object | null;
  need: number;
  state: string;
} {
  const { world: w, actor: a } = c;
  const f = smallFireOf(o),
    r = warmingOf(o),
    out: string[] = [];
  const why = incapable(a);
  if (why) out.push(why);
  if (f.lit || f.covered || f.ignitions > 0)
    out.push(
      `${o.id} is ${warmingStage(o, w.tick)}, not an unlit prepared bed`,
    );
  if (
    units(f, true) + 1e-9 < BURN.tinder ||
    units(f, false) + 1e-9 < BURN.kindling
  )
    out.push(
      'the bed needs at least 0.5 tinder and 0.5 fuel units laid with prepare',
    );
  if (allocated + 1e-9 < BURN.tinder || allocated > units(f, true) + 1e-9)
    out.push(
      `allocate 0.5 to ${shown(units(f, true))} of the bed's tinder (quantity)`,
    );
  const lot = portionLot(f);
  const need = lot
    ? warmingTransferHeat(
        WARMING.portion,
        lot,
        smallFireWeather(w, o.spatial).temperature,
      ).joules
    : 0;
  const found = verifiedSource(c, o, need);
  if (typeof found === 'string') out.push(found);
  out.push(...siteProblems(w, o.spatial, o.id));
  const zone = peopleWithin(w, a, o.spatial, WARMING.hazard);
  if (zone.length)
    out.push(
      `${zone.map((x) => x.name).join(', ')} ${zone.length > 1 ? 'are' : 'is'} within 2 m of the bed (heat and smoke zone); they must move away by their own choice`,
    );
  const back = retreat(w, a, o.spatial);
  if (back) out.push(back);
  const staged = massOf(w, warmingStaged(w, o));
  if (staged + 1e-9 < SMALL_FIRE_COVER_MASS)
    out.push(
      `no extinguishing arrangement: ${shown(staged)} kg of sand or clay is set aside at the bed; ${SMALL_FIRE_COVER_MASS.toFixed(2)} kg is needed`,
    );
  const rounds = coverRounds(w, o);
  const poor = unaffordable(a, WARMING.attempt, rounds * WARMING.handle);
  if (poor) out.push(poor);
  if (r.failure) {
    const now = weatherFailure(w, o);
    if (now && now.condition === r.failure.condition)
      out.push(
        `the last attempt failed (${text(r.failure.reason)}) and that condition is unchanged`,
      );
  }
  return {
    problems: out,
    source: typeof found === 'string' ? null : found.source,
    need,
    state: typeof found === 'string' ? '' : found.state,
  };
}
/** Rounds to smother the bed with its staged cover, at most one unit a round. */
function coverRounds(w: V7World, o: V7Object): number {
  const per = warmingStaged(w, o)
    .map((s) => smallFireComposition(w, s).unitMass)
    .reduce((n, m) => Math.max(n, m), 0);
  return per > 0
    ? Math.ceil(
        SMALL_FIRE_COVER_MASS / Math.min(SMALL_FIRE_COVER_MASS, per) - 1e-9,
      )
    : 2;
}

/** Warns every other living person within sight of the bed, once per work order. */
function warn(w: V7World, a: V7Actor, j: Job, o: V7Object): string[] {
  const already = new Set((j.warned ?? []).map((x) => text(x.id)));
  const fresh = peopleWithin(w, a, o.spatial, w.config.vision).filter(
    (x) => !already.has(x.id),
  );
  for (const x of fresh)
    warmingEvent(
      w,
      x.id,
      EVENTS.warned,
      `${a.name} warns you: a small fire will be lit at ${o.id} (${shown(o.spatial.x)}, ${shown(o.spatial.y)}) in a coming round. Within 2 m of it are heat, smoke and burns. Where you go is your own choice.`,
      {
        operation: ID,
        from: a.id,
        fire: o.id,
        hazardRadius: WARMING.hazard,
        position: { x: o.spatial.x, y: o.spatial.y },
      },
      o.id,
      x.position,
    );
  j.warned = [
    ...(j.warned ?? []),
    ...fresh.map((x) => ({ id: x.id, tick: w.tick })),
  ];
  return fresh.map((x) => x.id);
}

function ignite(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(
      `Your work order ${existing.id} is still open: resume or cancel it first.`,
    );
  // Without any flame or hot bed in sight there is nothing to carry flame from: refused first.
  if (!sourcesInSight(w, a).length)
    throw nothing(
      'No ignition: no verified burning source: no flame or ember of a bed is in sight. Ignition is unavailable; this operation lights only by carrying flame from one, never by friction or sparks.',
    );
  const o = ownBed(c),
    f = smallFireOf(o),
    allocated =
      action.args.quantity === undefined
        ? Math.min(units(f, true), 1)
        : v7Number(action.args.quantity, 'quantity', 0.1);
  foodTenths(allocated);
  const check = ignitionProblems(c, o, allocated);
  if (check.problems.length || !check.source)
    throw nothing(`No ignition: ${check.problems.join('; ')}.`);
  const wx = smallFireWeather(w, o.spatial),
    burn = warmingBurnEstimate(f),
    d = v7Distance(a.position, o.spatial),
    lot = portionLot(f),
    likely = weatherFailure(w, o);
  const plan: V7Data = {
    allocatedTinder: allocated,
    portion: WARMING.portion,
    portionKg: round(
      WARMING.portion * ((lot?.unitSolids ?? 0) + (lot?.unitWater ?? 0)),
    ),
    bedTinderUnits: units(f, true),
    bedFuelKg: round(smallFireFuelMass(f)),
    durationRounds: 1,
    maxEnergy: WARMING.attempt,
    source: check.source.id,
    sourceState: check.state,
    sourceRequirement: `a flame, or a bed at 300 C or more, in your reach; it gives the ${shown(check.need / 1000)} kJ that dries the portion to water share 0.35 and brings it to 300 C`,
    weatherLimits: { rain: BURN.rain, wind: BURN.wind, douses: BURN.rainOut },
    weatherNow: { rain: wx.rain, wind: wx.wind, air: wx.temperature },
    expected: {
      ifLit: `burns up to 1 fuel unit (2 MJ) a round, first round fraction ${shown(burn.burnFraction)}, about ${String(burn.rounds)} rounds of present fuel; within 2 m a body gains at most 0.6 x burn x (1 - d / 2) x (1 - 0.5 x wind) degrees a round, limited to a tenth of the heat released`,
      atYourDistance: round(
        SMALL_FIRE.warmth *
          burn.burnFraction *
          Math.max(0, 1 - d / SMALL_FIRE.warmthRange) *
          (1 - 0.5 * wx.wind),
      ),
      ifFailed:
        'the carried flame goes out; what is left of the portion stays in the bed; 1 energy is spent; no fire',
      likely: likely ? `failure: ${likely.reason}` : 'the bed catches',
    },
    extinguishing: {
      stagedKg: massOf(w, warmingStaged(w, o)),
      rounds: coverRounds(w, o),
      energy: coverRounds(w, o) * WARMING.handle,
    },
  };
  const j: Job = workCreate(c, 'ignite', WARMING.attempts);
  j.fire = o.id;
  j.target = o.id;
  j.siteX = o.spatial.x;
  j.siteY = o.spatial.y;
  j.source = check.source.id;
  j.allocated = allocated;
  j.attemptsMade = 0;
  j.warned = [];
  j.plan = plan;
  j.status = 'paused';
  j.stopReason = null;
  warmingOf(o).planned = j.id;
  warmingOf(o).plannedAt = w.tick;
  const warned = warn(w, a, j, o);
  warmingRefresh(w, o);
  sync(w, a, j);
  warmingEvent(
    w,
    a.id,
    EVENTS.planned,
    `Ignition planned at ${o.id} from ${check.source.id} (no energy yet). The attempt takes 1 round and 1 energy, carries ${String(WARMING.portion)} of the allocated ${String(allocated)} tinder to the source and back, and may fail; expected: ${text((plan.expected as V7Data).likely)}. ${warned.length ? `Warned: ${warned.join(', ')}.` : 'Nobody else is within 5 m.'} resume makes the attempt after fresh checks.`,
    { ...summary(w, j), plan },
    o.id,
    a.position,
  );
  return { complete: true, writes: [j.id, o.id] };
}

/** The attempt: carry a portion of the allocated tinder to the source, where its flame dries and
 * lights it, and lay it burning in the bed's tinder. */
function attempt(c: V7ActionContext, j: Job): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const o = w.objects.find((x) => x.id === j.fire && isWarmingFire(x));
  const refuse = (why: string): V7HandlerResult => {
    j.stopReason = why;
    sync(w, a, j);
    warmingEvent(
      w,
      a.id,
      EVENTS.refused,
      `Attempt refused after fresh checks: ${why}. Nothing was spent; the ignition order stays paused.`,
      { ...summary(w, j), cause: 'check' },
      j.id,
      a.position,
    );
    return { complete: true, writes: [j.id] };
  };
  if (!o) return refuse('your bed is gone');
  if (!v7Reach(a, o.spatial)) return refuse(`${o.id} is out of reach`);
  const f = smallFireOf(o),
    r = warmingOf(o);
  if ((j.attemptsMade ?? 0) >= WARMING.attempts)
    return refuse('this order has used its two attempts');
  if ((j.attemptsMade ?? 0) > 0) {
    const fresh = r.inspections.some(
      (i) => i.actor === a.id && Number(i.tick) > (j.lastAttempt ?? -1),
    );
    if (!fresh) return refuse('inspect the bed again after the failed attempt');
    if (action.args.quantity === undefined)
      return refuse(
        'allocate the tinder for the second attempt again (quantity)',
      );
    j.allocated = v7Number(action.args.quantity, 'quantity', 0.1);
  }
  const check = ignitionProblems(c, o, j.allocated ?? 0);
  if (check.problems.length || !check.source)
    return refuse(check.problems.join('; '));
  const late = warn(w, a, j, o);
  if (late.length)
    return refuse(
      `${late.join(', ')} came within 5 m and ${late.length > 1 ? 'were' : 'was'} warned now; the attempt waits a round`,
    );
  const unwarned = (j.warned ?? []).filter((x) => Number(x.tick) >= w.tick);
  if (unwarned.length)
    return refuse('a warning given this round needs a round to be heard');
  const src = check.source;
  if (!workPay(c, j, WARMING.attempt))
    throw new Error('Energy changed before the attempt.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  const lot = portionLot(f);
  if (!lot) throw new Error('Missing tinder.');
  // The portion leaves its lot; the source's flame drives its water down to 0.35 and lights it.
  lot.quantity = round(lot.quantity - WARMING.portion);
  const air = smallFireWeather(w, src.spatial).temperature,
    heat = warmingTransferHeat(WARMING.portion, lot, air);
  src.data.availableHeat = round(
    Number(src.data.availableHeat ?? 0) - heat.joules / 1e6,
  );
  const portion = {
    ...lot,
    quantity: WARMING.portion,
    unitWater: round(heat.kept / WARMING.portion),
    joinedAt: w.tick,
  };
  portion.energy = warmingLotEnergy(w, portion);
  f.lots = [portion, ...f.lots.filter((l) => l.quantity > 1e-8)];
  f.ledger.vapour = round(f.ledger.vapour + heat.driven);
  r.transferHeat = round(r.transferHeat + heat.joules);
  r.transferWater = round(r.transferWater + heat.driven);
  // The lit portion's first flame, as a first flame burns in ex21.
  const flame = smallFireConsume(f, WARMING.portion * portion.energy, true);
  r.oxygen = round(
    r.oxygen +
      flame.consumed.reduce((n, x) => n + Number(x.solids ?? 0), 0) *
        WARMING.oxygen,
  );
  f.heat.released = round(f.heat.released + flame.joules);
  f.heat.vapour = round(f.heat.vapour + flame.vapourHeat);
  f.heat.environment = round(
    f.heat.environment + flame.joules - flame.vapourHeat,
  );
  const failure = weatherFailure(w, o);
  j.attemptsMade = (j.attemptsMade ?? 0) + 1;
  j.lastAttempt = w.tick;
  const record: V7Data = {
    tick: w.tick,
    actor: a.id,
    source: src.id,
    sourceState: check.state,
    allocatedTinder: j.allocated ?? 0,
    portion: WARMING.portion,
    heatDrawnJ: heat.joules,
    waterDrivenKg: heat.driven,
    firstFlame: v7Json(flame.consumed),
    outcome: failure ? 'failed' : 'lit',
    reason: failure?.reason ?? null,
  };
  r.attempts = [...r.attempts, record].slice(-6);
  if (failure) {
    f.failures += 1;
    r.failure = {
      condition: failure.condition,
      reason: failure.reason,
      tick: w.tick,
    };
  } else {
    f.lit = true;
    f.embers = BURN.embers;
    f.litAt = w.tick;
    f.flameOutAt = null;
    f.verifiedCold = null;
    f.ignitions += 1;
    r.failure = null;
  }
  const finished = !failure || (j.attemptsMade ?? 0) >= WARMING.attempts;
  j.status = finished ? 'completed' : 'paused';
  j.stopReason = failure ? failure.reason : null;
  if (finished) r.planned = null;
  // The draw stays off the source's offered heat: its next round books it as drawn heat and cools
  // the bed by it, as a probe heat trial is booked.
  if (isWarmingFire(src)) warmingRefresh(w, src);
  warmingRefresh(w, o);
  sync(w, a, j);
  warmingEvent(
    w,
    a.id,
    failure ? EVENTS.failed : EVENTS.ignited,
    failure
      ? `Attempt ${String(j.attemptsMade)} failed: ${failure.reason}. The carried flame went out; what is left of the portion stays in the bed; 1 energy spent, nothing refunded; ${o.id} is unlit. ${finished ? 'This order has no attempt left.' : 'A second attempt needs a fresh inspection, a new allocation and a changed condition.'}`
      : `${o.id} caught: flame carried from ${src.id} lit the tinder (1 energy). It burns on its present fuel until fuel or air runs out, rain douses it or it is smothered, whoever is present.`,
    { ...summary(w, j), attempt: record },
    o.id,
    a.position,
  );
  return { complete: true, writes: [j.id, o.id, src.id] };
}

function resume(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const j = workFind(c) as Job | undefined;
  if (!j || j.status !== 'paused')
    throw nothing('No paused work order of yours to resume.');
  if (j.mode === 'ignite') return attempt(c, j);
  const why = prepareBlocked(w, a, j);
  if (!why) return prepareStep(c, j);
  j.stopReason = why;
  sync(w, a, j);
  warmingEvent(
    w,
    a.id,
    EVENTS.refused,
    `Resume refused after fresh checks: ${why}. Nothing moved and no energy was spent; the order stays paused.`,
    { ...summary(w, j), cause: 'check' },
    j.id,
    a.position,
  );
  return { complete: true, writes: [j.id] };
}

function tend(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const why = incapable(a);
  if (why) throw nothing(`No tending: ${why}.`);
  const o = ownBed(c),
    f = smallFireOf(o);
  if (!f.lit || f.covered)
    throw nothing(
      `${o.id} is ${warmingStage(o, w.tick)}: tending feeds a burning fire, and fuel never relights one that went out.`,
    );
  const quantity = v7Number(action.args.quantity ?? 1, 'quantity', 0.1, 1);
  const item = text(action.args.item);
  if (!item) throw nothing('Name your own fuel (item).');
  const allocation = workAllocations(c, [{ itemId: item, quantity }]),
    stack = allocation[0]?.stack;
  if (!stack) throw nothing('The named fuel is not yours.');
  const bad = unsuitable(w, stack, 'fuel');
  if (bad) throw nothing(`Not usable as fuel: ${bad}.`);
  const unit = smallFireComposition(w, stack),
    added = quantity * unit.unitMass,
    present = smallFireFuelMass(f);
  if (present + added > SMALL_FIRE.capacity + 1e-9)
    throw nothing(
      `The 0.2 m bed holds ${String(SMALL_FIRE.capacity)} kg of fuel; it has ${shown(present)} kg and this adds ${shown(added)} kg.`,
    );
  const poor = unaffordable(a, WARMING.handle);
  if (poor) throw nothing(`No tending: ${poor}.`);
  v7Spend(a, WARMING.handle);
  const lot = smallFireLot(
    w,
    {
      item: stack.id,
      resource: stack.resource,
      origin: stack.origin,
      role: 'fuel',
    },
    quantity,
    unit,
  );
  lot.energy = warmingLotEnergy(w, lot);
  f.lots.push(lot);
  f.ledger.laid = round(f.ledger.laid + smallFireLotMass(lot));
  foodSetQuantity(stack, foodTenths(stack.quantity) - foodTenths(quantity));
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  warmingRefresh(w, o);
  const estimate = warmingBurnEstimate(f);
  warmingEvent(
    w,
    a.id,
    EVENTS.tended,
    `Added ${String(quantity)} ${stack.resource} to ${o.id} (1 energy); it burns only as the fire reaches it. Present fuel lasts about ${String(estimate.rounds)} rounds at the current rate.`,
    {
      operation: ID,
      fire: o.id,
      added: {
        item: stack.id,
        resource: stack.resource,
        origin: stack.origin,
        quantity,
        massKg: round(smallFireLotMass(lot)),
        waterShare: round(smallFireLotWater(lot)),
      },
      remainingFuelKg: round(smallFireFuelMass(f)),
      estimate,
      energy: WARMING.handle,
    },
    o.id,
    a.position,
  );
  return { complete: true, writes: [o.id, stack.id] };
}

function extinguish(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const why = incapable(a);
  if (why) throw nothing(`No extinguishing: ${why}.`);
  const id = text(action.args.target);
  const o = w.objects.find((x) => x.id === id && isWarmingFire(x));
  if (!o) throw nothing('Name a bed of this operation (target).');
  if (!v7Reach(a, o.spatial))
    throw nothing(`${o.id} is out of reach: come within arm's length.`);
  const f = smallFireOf(o),
    r = warmingOf(o);
  if (f.covered) throw nothing(`${o.id} is already smothered under its cover.`);
  if (!f.lit && f.bed <= f.air + SMALL_FIRE.cooled)
    throw nothing(`Nothing is burning or hot in ${o.id}.`);
  const named = text(action.args.item);
  const pool: V7Stack[] = named
    ? workAllocations(c, [
        {
          itemId: named,
          quantity: v7Number(action.args.quantity ?? 1, 'quantity', 0.1, 1),
        },
      ]).map((x) => x.stack)
    : warmingStaged(w, o);
  for (const s of pool) {
    const bad = unsuitable(w, s, 'cover');
    if (bad) throw nothing(`Not usable as cover: ${bad}.`);
  }
  if (!pool.length)
    throw nothing(
      `No covering material: none is set aside at ${o.id}; name your own sand or clay (item).`,
    );
  const laid = r.pending.reduce((n, x) => n + x.mass, 0);
  let room: number = WARMING.perRound;
  if (named)
    room = Math.min(
      room,
      foodTenths(v7Number(action.args.quantity ?? 1, 'quantity', 0.1, 1)),
    );
  const covers: SmallFireCover[] = [];
  const plan: { s: V7Stack; n: number }[] = [];
  let need = SMALL_FIRE_COVER_MASS - laid;
  for (const s of pool) {
    if (room <= 0 || need <= 1e-9) break;
    const unit = smallFireComposition(w, s).unitMass;
    const n = Math.min(
      room,
      foodTenths(s.quantity),
      Math.max(1, Math.ceil((need / Math.max(1e-9, unit)) * 10 - 1e-9)),
    );
    if (n <= 0) continue;
    plan.push({ s, n });
    room -= n;
    need -= (n / 10) * unit;
  }
  if (!plan.length) throw nothing('No covering material could be handled.');
  const poor = unaffordable(a, WARMING.handle);
  if (poor) throw nothing(`No extinguishing: ${poor}.`);
  v7Spend(a, WARMING.handle);
  for (const { s, n } of plan) {
    const unit = smallFireComposition(w, s);
    covers.push({
      item: s.id,
      resource: s.resource,
      origin: s.origin,
      quantity: n / 10,
      mass: round((n / 10) * unit.unitMass),
      water: round((n / 10) * unit.unitWater),
    });
    foodSetQuantity(s, foodTenths(s.quantity) - n);
  }
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  r.pending = [...r.pending, ...covers];
  const total = r.pending.reduce((n, x) => n + x.mass, 0);
  const writes = [o.id, ...plan.map((x) => x.s.id)];
  if (total + 1e-9 < SMALL_FIRE_COVER_MASS) {
    warmingRefresh(w, o);
    warmingEvent(
      w,
      a.id,
      EVENTS.covering,
      `Laid ${shown(covers.reduce((n, x) => n + x.mass, 0))} kg of ${covers.map((x) => x.resource).join(' and ')} on ${o.id} (1 energy): ${shown(total)} of ${SMALL_FIRE_COVER_MASS.toFixed(2)} kg. The bed is not closed to air yet${f.lit ? ' and still burns' : ''}.`,
      {
        operation: ID,
        fire: o.id,
        laid: v7Json(covers),
        laidKg: round(total),
        neededKg: SMALL_FIRE_COVER_MASS,
        energy: WARMING.handle,
      },
      o.id,
      a.position,
    );
    return { complete: true, writes };
  }
  const burning = f.lit,
    all = r.pending;
  smallFireCover(f, all);
  f.coveredAt = w.tick;
  f.flameOutAt = w.tick;
  r.pending = [];
  smallFireOffer(o);
  warmingRefresh(w, o);
  warmingEvent(
    w,
    a.id,
    EVENTS.smothered,
    `${o.id} is covered with ${shown(total)} kg of ${[...new Set(all.map((x) => x.resource))].join(' and ')} (1 energy): closed to air, no flame. Bed reading ${f.bed.toFixed(1)} C (air ${shown(f.air)} C)${f.bed > f.air + SMALL_FIRE.cooled ? '; still hot under the cover, not yet verified cold' : ''}. Unburned fuel stays under it.`,
    {
      operation: ID,
      fire: o.id,
      wasBurning: burning,
      residualTemperature: f.bed,
      air: f.air,
      hot: f.bed > f.air + SMALL_FIRE.cooled,
      cover: v7Json(all),
      energy: WARMING.handle,
    },
    o.id,
    a.position,
  );
  return { complete: true, writes };
}

function measure(c: V7ActionContext): V7HandlerResult {
  const { actor: a } = c;
  if (a.vitals.energy + 1e-8 < WARMING.observe)
    throw nothing(
      `A measurement takes 0.2 energy; you have ${shown(a.vitals.energy)}.`,
    );
  v7Spend(a, WARMING.observe);
  a.extensionState[WARMING_MEASURE] = {
    tick: c.world.tick,
    energy: WARMING.observe,
  };
  return { complete: true, writes: [] };
}

/** Ends an open order once: set-aside material is released once; placed material, beds and any
 * fire stay. */
function settle(w: V7World, a: V7Actor, j: Job, reason: string, cause: string) {
  j.x = a.position.x;
  j.y = a.position.y;
  const released = tenthsOf(escrowOf(w, j));
  workStop(w, a, j, reason, cause === 'death');
  j.stopReason = reason;
  const o = w.objects.find((x) => x.id === j.fire && isWarmingFire(x));
  if (o && warmingOf(o).planned === j.id) {
    warmingOf(o).planned = null;
    warmingRefresh(w, o);
  }
  sync(w, a, j);
  warmingEvent(
    w,
    a.id,
    EVENTS.interrupted,
    `Work order ended: ${reason}. ${String(released / 10)} of set-aside material is released once${cause === 'death' ? ' where you were' : ' to you'}; placed material and any fire stay. Nothing is refunded.`,
    { ...summary(w, j), cause, released: released / 10 },
    j.id,
    a.position,
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'inspect') return inspect(c);
  if (mode === 'prepare') return prepare(c);
  if (mode === 'ignite') return ignite(c);
  if (mode === 'tend') return tend(c);
  if (mode === 'measure') return measure(c);
  if (mode === 'extinguish') return extinguish(c);
  if (mode === 'resume') return resume(c);
  if (mode !== 'cancel') throw nothing(`mode is one of ${MODES.join(', ')}.`);
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j)) throw nothing('No open work order of yours to cancel.');
  settle(c.world, c.actor, j, 'cancelled by you', 'cancel');
  return { complete: true, writes: [j.id] };
}

export const LONG_EX27_FIRE: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Establish and tend a small warming fire: inspect sites, material and burning sources; prepare an outdoor bed with owned tinder, fuel and set-aside sand or clay; light it only by carrying flame from an existing burning bed; tend, measure against the same round without its heat, and smother it. It burns by the reused small-combustion physics whoever is present.',
  reuse: {
    experiment:
      'small-combustion-source@1 (bed record, open-air burning, rain, spread, bed heat and cooling, smothering with sand or clay, the 2 m heat law with its near-field limit, burns on the bed, ignition limits and the readiness minimums); local-fire@1 and hearth-food-preparation@1 values through it (BURN, HEAT, DRILL); probe (0.2 observation effort; destructive sample trials stay probe actions, and a burning bed offers its stored heat to probe heat trials); place-thermal-insulation@1 and controlled-exertion@1 (work record, collapse line and same-round measurement pattern)',
    source:
      'long-ex21-small-combustion-physics.ts (smallFireRound, smallFireExposure, smallFireBurn, smallFireConsume, smallFireCover, smallFireOffer, smallFireExposed, smallFireLot, smallFireComposition, smallFireTinder, smallFireCombustible, smallFireWeather, SMALL_FIRE, SMALL_FIRE_COVERS, SMALL_FIRE_COVER_MASS); long-thermal-physics.ts (BURN, HEAT, DRILL); long-ex19-material-contact.ts (ex19MaterialGround); collective-work.ts (workAllocations, workReserve, workCreate, workFind, workPay, workStop, collectiveJobs); material-lots.ts (materialPortion); forest-food-accounting.ts (foodTenths, foodSetQuantity); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); open-physical.ts (openConditions); continuous-geometry.ts (v7Reach, v7Distance, v7Inside, v7Obstacles, v7SegmentClear, v7ShapeDistance, v7Visible); forest-environment.ts physiology (heat and burns, gated by this revision)',
    description:
      'Implementation reuse only; every existing package is unchanged and no fire, fuel, tool or mastery is granted. New: the supported-material table and energy bound, flame transfer with drying by the source, the outdoor-only site rule, warnings, the heat and smoke zone, the extinguishing arrangement and the measurement.',
  },
  abilities: [
    {
      id: ID,
      name: 'Establish and tend a small warming fire',
      function:
        'Inspect, prepare, light by carrying flame from an existing burning bed, tend, measure and smother a small outdoor warming fire of your own material.',
      equivalence: 'heat:small-warming-fire:flame-transfer:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          x: { type: 'number' },
          y: { type: 'number' },
          target: { type: 'string' },
          source: { type: 'string' },
          item: { type: 'string' },
          use: { type: 'string', enum: [...WARMING_USES] },
          quantity: { type: 'number', minimum: 0.1 },
          distance: { type: 'number', minimum: 0, maximum: 2 },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {
        target: 'optional-exact-visible',
        source: 'optional-exact-visible',
        item: 'optional-owned',
      },
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds. Each mode 1 round; paid steps keep 10 energy. inspect 0.2: what you see and own; x,y a site in reach (outdoor, firm, 0.45 m clear, nobody on it); target your bed to read it; distance an approach point. prepare (use tinder, fuel or cover; owned item; quantity in tenths): x,y a site inspected within 10 rounds (1 energy to arrange) or target your unlit bed; then up to 1 unit a round, 1 energy a unit. ignite: target your bed (0.5+ tinder and fuel, 2.01 kg sand or clay set aside), quantity tinder (0.5+), source a burning bed in reach; free plan, warnings within 5 m; resume attempts (1 energy) after checks; two attempts an order, the second after a new inspect and quantity. tend: item fuel into your burning bed, 1 unit, 1 energy. extinguish: anyone in reach, set-aside cover or your item, 1 unit a round, 1 energy. measure 0.2. cancel free. Refused before cost: collapsed, unowned or unsupported material, no verified burning source, enclosed site, people within 2 m, no clear retreat, no cover, low energy, an unchanged failure.',
      effects:
        'No friction or sparks: without a flame or a 300 C+ bed in reach ignition is unavailable. An attempt draws source heat to dry 0.1 tinder to water share 0.35 and heat it to 300 C, then lays it burning; rain over 0.15 or wind over 0.65 fail it. Lit beds burn as small-combustion-source@1: up to 1 fuel unit a round times (1 - water), a unit at most its dry mass x 14-17 MJ/kg; 10% ash, 90% exhaust; rain over 0.6 douses; loose combustibles within 0.45 m catch; embers die 3 rounds after fuel ends. Heat within 2 m on a clear line: +0.6 x burn x (1 - d/2) x (1 - 0.5 wind) degrees a round, shared from a tenth of the heat released; standing on the bed burns 5 x burn health; smoke within 2 m is reported, its health effect not modelled. 2.01 kg cover closes it; a reading within 5 C of air verifies it out. It burns on after pause or death. measure: body before, same round without fire heat, heat per bed and distance, smoke, burns. No reward or refund.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The ignition event never carries a qualified flag: lighting earns no milestone.
      practiceEvidence: EVENTS.ignited,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'prepare and ignite open a work order; each resume does the next bounded step after fresh safety and energy checks. The record keeps site, bed, inputs, attempts, warnings and paid energy; completion, cancel or death settles it once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment(w) {
    for (const o of warmingFires(w)) warmingFireRound(w, o);
    for (const j of jobs(w).filter(open)) {
      const a = w.actors.find((x) => x.id === j.owner);
      if (a) sync(w, a, j);
    }
  },
  onDeath(w, a) {
    for (const j of jobs(w).filter((j) => j.owner === a.id && open(j)))
      settle(w, a, j, 'ended by death', 'death');
  },
};

/** Checks this operation runs, exported unchanged for percussion-fire-start@1 (ex27), which
 * reuses them for its beds and test sites. This package and its behaviour are unchanged. */
export {
  massOf as warmingMassOf,
  peopleWithin as warmingPeopleWithin,
  retreat as warmingRetreat,
  siteProblems as warmingSiteProblems,
  units as warmingUnits,
  unsuitable as warmingUnsuitable,
  weatherFailure as warmingWeatherFailure,
};
