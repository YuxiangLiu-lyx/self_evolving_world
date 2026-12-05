import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Point,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7Json, v7RoundNumber } from './continuous-data.js';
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
import { BURN } from './long-thermal-physics.js';
import {
  SMALL_FIRE_COVER_MASS,
  smallFireExposed,
  smallFireOf,
} from './long-ex21-small-combustion-physics.js';
import {
  isWarmingFire,
  warmingStage,
  warmingStaged,
} from './long-ex27-fire-physics.js';
import {
  warmingMassOf,
  warmingPeopleWithin,
  warmingRetreat,
  warmingSiteProblems,
  warmingUnits,
  warmingWeatherFailure,
} from './long-ex27-fire.js';
import { percussionUnit } from './long-ex27-percussion-physics.js';
import { rewarmingPreview } from './long-ex27-metabolic-rewarming.js';
import {
  FRICTION as P,
  FRICTION_EVENTS as EVENTS,
  FRICTION_ID as ID,
  FRICTION_KIND as KIND,
  FRICTION_PARAMETERS,
  FRICTION_REVISION as REVISION,
  FRICTION_STATE,
  frictionBound,
  frictionContact,
  frictionCool,
  frictionEmber,
  frictionEvent,
  frictionMoveEmber,
  frictionPiece,
  frictionPieceProblem,
  frictionQuote,
  frictionState,
  frictionVisual,
  frictionWood,
} from './long-ex27-friction-ignition-physics.js';
import type {
  FrictionPiece,
  FrictionResidue,
} from './long-ex27-friction-ignition-physics.js';

/** ex27: bounded friction ignition. A general operation: quote reports exact own wood lots, their
 * reach, geometry and water share, visible leads, the model's parameters and a trial's work, wear
 * and safety limits; rub performs one paid round of plough rubbing of two own confirmed pieces
 * with a contact, wear, heat and moisture ledger and leaves identified dust at the site; transfer
 * moves an existing ember into the person's prepared bed; measure reads the residue; resume
 * repeats a rub with fresh checks; cancel ends the series. No ember is confirmed while the
 * sustained-oxidation heat release of dust is not represented. */

const HANDLER = `long.${ID}`;
const MODES = [
  'quote',
  'rub',
  'transfer',
  'measure',
  'resume',
  'cancel',
] as const;
const NO_WARMTH =
  'no warmth: rubbing, quoting and measuring add no body heat (the debit is booked once, as contact work)';

interface Rec extends V7Data {
  version: number;
  open: boolean;
  last: V7Data | null;
  trials: V7Data[];
  evidence: string[];
  stopReason: string | null;
}
type Job = CollectiveWork & { stopReason?: string | null };

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const jobs = (w: V7World) => collectiveJobs(w, ID) as Job[];
const residueOf = (o: V7Object) => o.data.friction as FrictionResidue;
const isResidue = (o: V7Object) =>
  o.kind === KIND && o.revision === REVISION && !!o.data.friction;
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function record(a: V7Actor): Rec {
  const raw = a.extensionState[FRICTION_STATE];
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Rec)
    : {
        version: 1,
        open: false,
        last: null,
        trials: [],
        evidence: [],
        stopReason: null,
      };
}
const save = (a: V7Actor, r: Rec) => {
  a.extensionState[FRICTION_STATE] = r;
};

const inReach = (w: V7World, a: V7Actor, p: V7Point) =>
  v7Distance(a.position, p) <= a.radius + w.config.interaction + 1e-9;
const weatherAt = (w: V7World, p: V7Point) => {
  const c = forestClimate(w, p);
  return {
    air: round(c.temperature),
    rain: round(c.rain ?? 0),
    wind: round(c.wind ?? 0),
    indoor: c.indoor,
  };
};

/** Body and energy checks of a paid step, fresh; every failed one is listed. */
function bodyChecks(a: V7Actor, cost: number, effort: boolean): string[] {
  const v = a.vitals;
  return [
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.collapse
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(effort && (v.temperature < P.cold || v.temperature >= P.hot)
      ? [`body at least 7 and below 34 (now ${shown(v.temperature)})`]
      : []),
    ...(effort && v.satiety <= 0 ? ['satiety above 0'] : []),
    ...(v.energy - cost < P.reserve - 1e-8
      ? [
          `15 energy kept after the ${shown(cost)} debit (now ${shown(v.energy)})`,
        ]
      : []),
  ];
}

/** A clear 1 m retreat path in any of eight directions from where the person stands. */
function retreatProblem(w: V7World, a: V7Actor): string | null {
  const obstacles = v7Obstacles(w, a);
  for (let i = 0; i < 8; i++) {
    const to = {
      x: a.position.x + Math.cos((i * Math.PI) / 4) * P.retreat,
      y: a.position.y + Math.sin((i * Math.PI) / 4) * P.retreat,
    };
    if (
      v7Inside(w, to, a.radius) &&
      v7SegmentClear(a.position, to, a.radius, obstacles)
    )
      return null;
  }
  return 'a clear 1 m retreat path from where you stand';
}

/** Site checks where the person stands: outdoor, firm footing, loose combustibles, people. */
function siteChecks(w: V7World, a: V7Actor, envelope: number): string[] {
  const p = a.position,
    out: string[] = [];
  if (forestClimate(w, p).indoor)
    out.push('an outdoor site (you are enclosed)');
  if (ex19MaterialGround(w, p))
    out.push('firm outdoor footing (water, a wet bank or waterlogged ground)');
  const site: V7Object = {
    id: '',
    kind: `${ID}-site`,
    name: '',
    spatial: {
      x: p.x,
      y: p.y,
      angle: 0,
      shape: { kind: 'circle', radius: 0 },
      solid: false,
      interaction: 0,
      entrances: [],
    },
    visual: { component: '', color: '', accent: '', label: '', state: '' },
    data: {},
    createdBy: null,
    createdAt: 0,
    revision: REVISION,
  };
  const loose = smallFireExposed(w, site);
  if (loose.items.length || loose.objects.length)
    out.push(
      `no loose combustible within 0.45 m (${[...loose.items, ...loose.objects].map((x) => x.id).join(', ')})`,
    );
  const near = warmingPeopleWithin(w, a, p, envelope);
  if (near.length)
    out.push(
      `nobody within ${shown(envelope)} m (${near.map((x) => x.name).join(', ')}; they move only by their own choice)`,
    );
  const back = retreatProblem(w, a);
  if (back) out.push(back);
  return out;
}

/** One own wood lot named by a parameter, fresh: identity, ownership, reservation and reach. */
function ownPiece(
  w: V7World,
  a: V7Actor,
  id: string,
  name: string,
): V7Stack | string {
  if (!id) return `name your own ${name} item (${name})`;
  const s = w.stacks.find((x) => x.id === id);
  if (!s || s.owner !== a.id || s.quantity <= 0)
    return `${id} is not one of your items`;
  if (s.reservedFor) return `${s.id} is reserved for unfinished work`;
  if (!inReach(w, a, s.position))
    return `${s.id} lies ${shown(v7Distance(a.position, s.position))} m away, beyond your ${shown(a.radius + w.config.interaction)} m reach (moving and picking up are separate actions)`;
  return s;
}

/** The prepared-bed checks of an ember-capable step (tend-small-warming-fire@1's own checks). */
function bedChecks(w: V7World, a: V7Actor, bed: string): string[] {
  const o = bed
    ? w.objects.find((x) => x.id === bed && isWarmingFire(x))
    : undefined;
  if (!bed) return ['your prepared unlit outdoor bed (target)'];
  if (!o) return [`${bed} is not a bed of tend-small-warming-fire`];
  const f = smallFireOf(o),
    out: string[] = [];
  if (f.builder !== a.id) out.push(`${o.id} was prepared by someone else`);
  if (!v7Reach(a, o.spatial)) out.push(`${o.id} within reach`);
  if (f.lit || f.covered || f.ignitions > 0)
    out.push(`${o.id} unlit (it is ${warmingStage(o, w.tick)})`);
  if (
    warmingUnits(f, true) + 1e-9 < BURN.tinder ||
    warmingUnits(f, false) + 1e-9 < BURN.kindling
  )
    out.push(`0.5 tinder and 0.5 fuel units laid in ${o.id}`);
  const staged = warmingMassOf(w, warmingStaged(w, o));
  if (staged + 1e-9 < SMALL_FIRE_COVER_MASS)
    out.push(
      `${SMALL_FIRE_COVER_MASS.toFixed(2)} kg sand or clay set aside at ${o.id} (${shown(staged)} kg)`,
    );
  out.push(...warmingSiteProblems(w, o.spatial, o.id));
  const zone = warmingPeopleWithin(w, a, o.spatial, P.hazard);
  if (zone.length)
    out.push(
      `nobody within 2 m of ${o.id} (${zone.map((x) => x.name).join(', ')})`,
    );
  const back = warmingRetreat(w, a, o.spatial);
  if (back) out.push(back);
  const weather = warmingWeatherFailure(w, o);
  if (weather) out.push(weather.reason);
  return out;
}

/** The ember-capable weather limits where the person stands. */
function weatherChecks(w: V7World, a: V7Actor): string[] {
  const x = weatherAt(w, a.position);
  return [
    ...(x.rain > P.rain ? [`rain at most 0.15 (now ${shown(x.rain)})`] : []),
    ...(x.wind > P.wind ? [`wind at most 0.65 (now ${shown(x.wind)})`] : []),
  ];
}

function effortOf(v: unknown): number | string {
  if (typeof v !== 'number' || !Number.isFinite(v))
    return 'effort, the energy debit of this round chosen in advance (0.1-1)';
  if (v < P.effortMin - 1e-9 || v > P.effortMax + 1e-9)
    return `effort between 0.1 and 1 (got ${String(v)})`;
  return round(v);
}

/** The person's own wood lots, with reach, geometry and water share, for a quote. */
function lots(w: V7World, a: V7Actor): V7Data[] {
  return w.stacks
    .filter(
      (s) =>
        s.owner === a.id &&
        s.quantity > 0 &&
        !s.reservedFor &&
        frictionWood(s.resource),
    )
    .slice(0, 12)
    .map((s) => {
      const p = frictionPiece(w, s);
      return {
        item: s.id,
        resource: s.resource,
        quantity: s.quantity,
        x: round(s.position.x),
        y: round(s.position.y),
        distance: round(v7Distance(a.position, s.position)),
        inReach: inReach(w, a, s.position),
        wholeUnits: s.quantity >= 1,
        pieceKg: p.pieceKg,
        diameterM: p.diameter,
        lengthM: p.length,
        waterShare: p.waterShare,
        rubbing: frictionPieceProblem(w, s, false) ?? 'fits',
        base: frictionPieceProblem(w, s, true) ?? 'fits',
        wear: 'only with confirm and maxWearKg',
      };
    });
}

function visibleLeads(w: V7World, a: V7Actor): V7Data[] {
  return w.objects
    .filter(
      (o) =>
        typeof o.data.resource === 'string' &&
        ['resin', 'bark', 'dry-grass', 'moss', 'reed', 'branch'].includes(
          o.data.resource,
        ) &&
        v7ShapeDistance(a.position, o.spatial) <= w.config.vision &&
        (!!o.spatial.enclosure || v7Visible(w, a.position, o.spatial)),
    )
    .slice(0, 6)
    .map((o) => ({
      object: o.id,
      resource: text(o.data.resource),
      stock: Number(o.data.stock ?? 0),
      distance: round(v7Distance(a.position, o.spatial)),
      status:
        'visible lead: not owned, not verified tinder or fuel; gathering is a separate action',
    }));
}

/** Resolves the two pieces and every condition of a trial; returns failures and the plan. */
function plan(c: V7ActionContext, args: V7Data) {
  const { world: w, actor: a } = c;
  const out: string[] = [],
    effort = effortOf(args.effort),
    rid = text(args.rubbing),
    bid = text(args.base);
  if (typeof effort === 'string') out.push(effort);
  if (rid && rid === bid)
    out.push(
      'two different lots: one lot is one contact piece (dividing it is a separate operation)',
    );
  const rs = ownPiece(w, a, rid, 'rubbing'),
    bs = ownPiece(w, a, bid, 'base');
  if (typeof rs === 'string') out.push(rs);
  if (typeof bs === 'string') out.push(bs);
  // Geometry of an own lot is quoted even when it lies out of reach; using it needs reach.
  const lotOf = (id: string) =>
    w.stacks.find(
      (s) =>
        s.id === id && s.owner === a.id && s.quantity > 0 && !s.reservedFor,
    );
  const piece = (id: string, isBase: boolean): FrictionPiece | null => {
    const s = lotOf(id);
    if (!s) return null;
    const bad = frictionPieceProblem(w, s, isBase);
    if (bad) out.push(bad);
    return bad ? null : frictionPiece(w, s);
  };
  const rubbing = piece(rid, false),
    base = piece(bid, true);
  const x = weatherAt(w, a.position),
    bed = text(args.target),
    emberCapable = !!bed;
  const quote =
    rubbing && base && typeof effort === 'number'
      ? frictionQuote(rubbing, base, effort)
      : null;
  const bound =
    rubbing && typeof effort === 'number'
      ? frictionBound(rubbing, effort, x.air)
      : null;
  const confirmed = strings(args.confirm),
    maxWear = typeof args.maxWearKg === 'number' ? args.maxWearKg : 0;
  for (const s of [rs, bs])
    if (typeof s !== 'string' && !confirmed.includes(s.id))
      out.push(
        `confirm naming ${s.id}${s.quantity >= 1 ? ' (a whole unit)' : ''}: no lot is worn unless you confirm it`,
      );
  if (quote && maxWear + 1e-12 < quote.maxWearTotalKg)
    out.push(
      `maxWearKg at least the quoted ${String(quote.maxWearTotalKg)} kg (given ${String(maxWear)})`,
    );
  out.push(
    ...bodyChecks(a, typeof effort === 'number' ? effort : P.effortMin, true),
  );
  const envelope = emberCapable
    ? P.hazard
    : round(a.radius + (rubbing?.length ?? 1) + 0.22);
  out.push(...siteChecks(w, a, envelope));
  const prior = record(a);
  if (
    prior.open &&
    typeof prior.last?.health === 'number' &&
    a.vitals.health < prior.last.health - 1e-9
  )
    out.push('no injury since your last trial round');
  const preview = rewarmingPreview(w, a);
  if (!preview) out.push('a preview of the next ordinary update');
  else if (preview.crossing)
    out.push(
      `the next ordinary update predicted at 7 or above (modelled ${shown(preview.ordinary)})`,
    );
  const ember: string[] = emberCapable
    ? [...weatherChecks(w, a), ...bedChecks(w, a, bed)]
    : [];
  out.push(...ember);
  if (!emberCapable && bound && !bound.below)
    out.push(
      `a below-ember trial: effort at most ${String(bound.cap)} here (conservative peak ${shown(bound.boundC)} C over the ${String(bound.limitC)} C limit)`,
    );
  return {
    failed: out,
    effort: typeof effort === 'number' ? effort : null,
    rs: typeof rs === 'string' ? null : rs,
    bs: typeof bs === 'string' ? null : bs,
    rubbing,
    base,
    quote,
    bound,
    weather: x,
    preview,
    emberCapable,
    emberMissing: emberCapable
      ? ember
      : [...weatherChecks(w, a), ...bedChecks(w, a, bed)],
  };
}

function quoteMode(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const why = bodyChecks(a, P.observe, false);
  if (why.length) throw nothing(`No quote: needs ${why.join('; ')}.`);
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const named = !!(text(action.args.rubbing) || text(action.args.base));
  const p = named ? plan(c, { effort: 0.5, ...action.args }) : null;
  const x = weatherAt(w, a.position),
    preview = rewarmingPreview(w, a);
  const findings: V7Data = {
    lots: v7Json(lots(w, a)),
    visibleLeads: v7Json(visibleLeads(w, a)),
    weather: { ...x, label: 'observed now; a forecast is not clearance' },
    body: {
      temperature: a.vitals.temperature,
      health: a.vitals.health,
      energy: a.vitals.energy,
      preview: preview
        ? {
            label: 'modelled same-round update without effort',
            ordinary: preview.ordinary,
            below7: preview.crossing,
          }
        : 'unavailable',
    },
    parameters: FRICTION_PARAMETERS,
    trial: p
      ? {
          quote: p.quote ? v7Json(p.quote) : null,
          bound: p.bound ? v7Json(p.bound) : null,
          emberCapableMissing: p.emberMissing,
          failedNow: p.failed,
        }
      : 'name rubbing and base to quote a trial',
    limits:
      'ember-capable steps need rain 0.15 and wind 0.65 or less, your prepared bed, nobody within 2 m, 0.45 m clear of loose fuel, a 1 m retreat and 2.01 kg sand or clay; tinder and fuel debits are those of tend-small-warming-fire',
  };
  frictionEvent(
    w,
    a.id,
    EVENTS.quoted,
    `Quoted (0.2 energy): ${p ? (p.failed.length ? `a trial is refused now: ${p.failed.join('; ')}` : 'the named trial passes every check now') : 'own wood lots, leads and parameters'}. Nothing was moved, reserved, worn or lit. ${NO_WARMTH}.`,
    {
      operation: ID,
      actor: a.id,
      participants: [],
      tick: w.tick,
      mode: 'quote',
      site: { x: a.position.x, y: a.position.y },
      ...findings,
      workPaid: P.observe,
      outcome: 'quoted',
      reward: 'none',
      visual: { state: 'quoted', rubbing: false, ember: false, flame: false },
    },
    a.id,
    a.position,
  );
  const rec = record(a);
  rec.last = { tick: w.tick, mode: 'quote', failed: p?.failed ?? [] };
  save(a, rec);
  return { complete: true, writes: [] };
}

/** Debits worn wet mass (solids and water) and evaporated water from a reserved piece in place. */
function wearIn(w: V7World, s: V7Stack, solids: number, water: number): number {
  const unit = percussionUnit(w, s),
    q = s.quantity;
  const takeSolids = Math.min(solids, unit.unitSolids * q),
    takeWater = Math.min(water, unit.unitWater * q);
  const us = round(unit.unitSolids - takeSolids / q),
    uw = round(unit.unitWater - takeWater / q);
  s.physical = { unitMass: round(us + uw), unitWater: uw, unitSolids: us };
  return round(takeSolids + takeWater);
}

function newResidue(
  w: V7World,
  a: V7Actor,
  r: FrictionResidue,
  p: V7Point,
): V7Object {
  const o: V7Object = {
    id: v7Id(w, 'friction-dust'),
    kind: KIND,
    name: 'Worn wood dust',
    spatial: {
      x: p.x,
      y: p.y,
      angle: 0,
      shape: { kind: 'circle', radius: 0.03 },
      solid: false,
      interaction: 0,
      entrances: [],
    },
    visual: { component: KIND, color: '', accent: '', label: '', state: '' },
    data: { friction: r },
    createdBy: a.id,
    createdAt: w.tick,
    revision: REVISION,
  };
  frictionVisual(o, r, weatherAt(w, p).air);
  w.objects.push(o);
  return o;
}

function rub(c: V7ActionContext, args: V7Data, mode: string): V7HandlerResult {
  const { world: w, actor: a } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(`Your action ${existing.id} is still open: cancel it first.`);
  const p = plan(c, args);
  if (p.failed.length || !p.rs || !p.bs || !p.rubbing || !p.base || !p.effort)
    throw nothing(
      `No rubbing round: missing ${p.failed.join('; ')}.${p.emberCapable ? ' Ignition-capable rubbing is not renamed as a test.' : ''}`,
    );
  const before = a.vitals.temperature,
    effort = p.effort,
    rubbingLot = p.rs,
    baseLot = p.bs;
  const j = workCreate(c, mode, 1) as Job;
  workReserve(
    c,
    j,
    workAllocations(c, [
      { itemId: rubbingLot.id, quantity: Math.min(1, rubbingLot.quantity) },
      { itemId: baseLot.id, quantity: Math.min(1, baseLot.quantity) },
    ]),
  );
  if (!workPay(c, j, effort))
    throw new Error('Energy changed before the rubbing round.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  const [rp, bp] = j.escrow.map((id) => w.stacks.find((s) => s.id === id));
  if (!rp || !bp) throw new Error('Missing reserved piece.');
  const x = p.weather,
    m = frictionContact({
      rubbing: p.rubbing,
      base: p.base,
      effort,
      air: x.air,
      wind: x.wind,
    });
  const wornTotal = m.wear.rubbing + m.wear.base;
  const split = (kg: number, piece: FrictionPiece) => ({
    solids: kg * (1 - piece.waterShare),
    water: kg * piece.waterShare,
  });
  const rw = split(m.wear.rubbing, p.rubbing),
    bw = split(m.wear.base, p.base);
  const worn = {
    rubbing: wearIn(w, rp, rw.solids, rw.water),
    base: wearIn(w, bp, bw.solids, bw.water),
  };
  // Water boiled from the heated track of the base leaves it as vapour, apart from wear.
  const layerVapour = wearIn(w, bp, 0, m.layerWaterLostKg);
  for (const s of [rp, bp]) {
    delete s.reservedFor;
    s.owner = a.id;
    s.position = { ...a.position };
  }
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  j.status = 'completed';
  j.remainingWork = 0;
  j.stopReason = 'rubbing stops at the round boundary';
  const dustSolids = m.dust.solidsKg,
    dustWater = m.dust.waterKg;
  const air = weatherAt(w, a.position);
  const ember = frictionEmber({
    resource: p.base.resource,
    stopC: m.stopC,
    dustSolidsKg: dustSolids,
    dustWaterShare: m.dust.waterShare,
    outdoor: !air.indoor,
    rain: air.rain,
    wind: air.wind,
    capacity: m.capacity,
    conductance: m.conductance,
    air: air.air,
  });
  const residue: FrictionResidue = {
    version: 1,
    owner: a.id,
    createdAt: w.tick,
    lastTick: w.tick,
    pieces: [rp.id, bp.id],
    solidsKg: dustSolids,
    waterKg: dustWater,
    capacity: round(P.solidHeat * dustSolids + P.waterHeat * dustWater),
    conductance: m.track.air,
    temperature: m.endC,
    peak: m.peakC,
    vapourKg: m.vapourKg,
    heatLost: 0,
    ember:
      ember.formed && p.emberCapable
        ? {
            massKg: dustSolids,
            waterKg: dustWater,
            temperature: m.stopC,
            capacity: round(P.solidHeat * dustSolids + P.waterHeat * dustWater),
            conductance: m.track.air,
            energyJ: round(
              (P.solidHeat * dustSolids + P.waterHeat * dustWater) *
                (m.stopC - air.air),
            ),
            formedAt: w.tick,
          }
        : null,
    inBed: null,
    state: '',
  };
  const o = newResidue(w, a, residue, a.position);
  const outcome = residue.ember
    ? 'ember'
    : `no ember: ${ember.failed.join(', ')}`;
  const key = `${p.rubbing.resource}/${p.base.resource}|effort ${String(effort)}|${air.rain > P.rain ? 'rain' : 'dry'}|peak ${String(Math.floor(m.peakC / 25) * 25)}|${outcome}`;
  const rec = record(a),
    fresh = !rec.evidence.includes(key);
  const trial: V7Data = {
    action: j.id,
    tick: w.tick,
    mode,
    rubbing: {
      item: rp.id,
      from: rubbingLot.id,
      revision: REVISION,
      wornKg: worn.rubbing,
      unitKg: percussionUnit(w, rp).unitMass,
    },
    base: {
      item: bp.id,
      from: baseLot.id,
      revision: REVISION,
      wornKg: worn.base,
      unitKg: percussionUnit(w, bp).unitMass,
    },
    effort,
    health: a.vitals.health,
    emberCapable: p.emberCapable,
    residue: o.id,
    outcome,
  };
  rec.open = true;
  rec.last = trial;
  rec.trials = [...rec.trials, trial].slice(-8);
  if (fresh) rec.evidence = [...rec.evidence, key].slice(-16);
  rec.stopReason = null;
  save(a, rec);
  openRemember(c, {
    key: `${ID}:${p.rubbing.resource}:${p.base.resource}:${air.rain > P.rain ? 'rain' : 'dry'}`,
    subject: ID,
    property: `rubbing ${p.rubbing.resource} on ${p.base.resource}`,
    value: v7Json({
      effort,
      wornKg: round(worn.rubbing + worn.base),
      peakC: m.peakC,
      outcome,
      label: 'temperatures modelled',
    }),
    method: `one paid plough-rubbing round of ${String(effort)} energy`,
    condition: `air ${shown(air.air)}, rain ${shown(air.rain)}, wind ${shown(air.wind)}`,
    verified: false,
  });
  const measured: V7Data = {
    label:
      'worn and residue masses are the ledger; temperatures, vapour and heat shares are modelled, not observed',
    contact: {
      handWorkJ: m.quote.handWorkJ,
      boundJ: round(effort * P.workPerEnergy),
      contactWorkJ: m.quote.contactWorkJ,
      contactPowerW: m.contactPowerW,
      normalForceN: m.normalForceN,
      slidingDistanceM: m.slidingDistanceM,
      strokes: m.strokes,
      rubSeconds: m.quote.rubSeconds,
      trackAreaM2: m.track.area,
    },
    heat: m.heat,
    wear: {
      rubbingKg: worn.rubbing,
      baseKg: worn.base,
      totalKg: round(wornTotal),
    },
    moisture: {
      dustWaterKg: dustWater,
      dustWaterShare: m.dust.waterShare,
      vapourKg: m.vapourKg,
      layerWaterLostKg: layerVapour,
    },
    temperatures: {
      airC: air.air,
      peakC: m.peakC,
      stopC: m.stopC,
      endC: m.endC,
      piecesWarmingK: m.piecesWarmingK,
    },
    ember: { formed: !!residue.ember, checks: ember.checks },
  };
  frictionEvent(
    w,
    a.id,
    EVENTS.rubbed,
    `Rubbed ${rubbingLot.id} on ${baseLot.id} for one round (${String(effort)} energy, ${shown(m.quote.contactWorkJ)} J at the contact). Worn ${shown(wornTotal)} kg left as dust ${o.id} here; vapour ${shown(m.vapourKg)} kg; modelled peak ${shown(m.peakC)} C. ${residue.ember ? 'An ember holds in the dust.' : `No ember (${ember.failed.join(', ')}).`} Rubbing has stopped; the pieces came back worn. ${NO_WARMTH}.`,
    {
      operation: ID,
      actionId: j.id,
      actor: a.id,
      participants: [],
      tick: w.tick,
      mode,
      site: { x: a.position.x, y: a.position.y },
      sources: [rubbingLot.id, baseLot.id],
      returned: [rp.id, bp.id],
      revision: REVISION,
      workPaid: effort,
      ...measured,
      residue: {
        id: o.id,
        solidsKg: dustSolids,
        waterKg: dustWater,
        state: residue.state,
      },
      outcome,
      safety: p.emberCapable
        ? 'ember-capable: every bed and weather check held'
        : `below-ember: effort ${String(effort)} within the cap ${String(p.bound?.cap ?? 0)}`,
      body: {
        before,
        baseline: p.preview ? p.preview.ordinary : null,
        label:
          'baseline modelled: the same round without fire; after is that ordinary update alone',
        externalHeat: 0,
        distance: null,
        netChange: 'no fire heat: the ordinary update only',
      },
      evidence: { key, new: fresh },
      reward: 'none',
      visual: {
        state: residue.state,
        rubbing: true,
        dust: true,
        hot: residue.state !== 'worn-dust',
        ember: !!residue.ember,
        smoke: residue.state === 'smoking-dust',
        flame: false,
        modelled: ['temperatures', 'vapour', 'heat'],
      },
    },
    j.id,
    a.position,
  );
  return { complete: true, writes: [j.id, rubbingLot.id, baseLot.id, o.id] };
}

/** Moves an existing ember, with its mass and heat, into the person's prepared bed. */
function transfer(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const out: string[] = [],
    effort = effortOf(action.args.effort);
  if (typeof effort === 'string') out.push(effort);
  const src = text(action.args.residue),
    o = w.objects.find((x) => x.id === src && isResidue(x));
  const r = o ? residueOf(o) : null;
  if (!src) out.push('name the residue holding your ember (residue)');
  else if (!o || !r) out.push(`${src} is not friction dust`);
  else {
    if (r.owner !== a.id) out.push(`${src} is not your dust`);
    if (!inReach(w, a, o.spatial)) out.push(`${src} within reach`);
    if (!r.ember || r.inBed)
      out.push(`an ember in ${src} (it holds ${r.state})`);
  }
  out.push(
    ...bodyChecks(a, typeof effort === 'number' ? effort : P.effortMin, true),
    ...weatherChecks(w, a),
    ...bedChecks(w, a, text(action.args.target)),
  );
  if (out.length || !o || !r || !r.ember || typeof effort !== 'number')
    throw nothing(`No transfer: missing ${out.join('; ')}.`);
  v7Spend(a, effort);
  a.vitals.energy = round(a.vitals.energy);
  const bed = w.objects.find((x) => x.id === text(action.args.target));
  if (!bed) throw new Error('Missing bed.');
  const air = weatherAt(w, bed.spatial).air,
    { moved, lost, beforeJ, afterJ, mass, water } = frictionMoveEmber(
      r,
      w.tick,
      bed.id,
      air,
    );
  frictionVisual(o, r, air);
  const n = newResidue(w, a, moved, { x: bed.spatial.x, y: bed.spatial.y });
  frictionEvent(
    w,
    a.id,
    EVENTS.transferred,
    `Carried the ember from ${o.id} into ${bed.id} (${String(effort)} energy): ${shown(mass)} kg, ${shown(beforeJ)} J above air before, ${shown(lost)} J lost on the way. ${moved.ember ? 'It lies on the tinder; whether tinder takes an ember is not represented, so the bed is not lit.' : 'It cooled below an ember on the way.'} An attempted transfer is not ignition.`,
    {
      operation: ID,
      actor: a.id,
      participants: [],
      tick: w.tick,
      mode: 'transfer',
      source: o.id,
      target: bed.id,
      moved: n.id,
      massKg: mass,
      waterKg: water,
      energyBeforeJ: beforeJ,
      energyAfterJ: afterJ,
      lostJ: lost,
      workPaid: effort,
      outcome: moved.ember ? 'ember on bed, not lit' : 'cooled in transfer',
      reward: 'none',
      visual: { state: moved.state, ember: !!moved.ember, flame: false },
    },
    n.id,
    a.position,
  );
  return { complete: true, writes: [o.id, n.id] };
}

function measure(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const why = bodyChecks(a, P.observe, false);
  if (why.length) throw nothing(`No measurement: needs ${why.join('; ')}.`);
  const own = w.objects.filter(
    (o) => isResidue(o) && residueOf(o).owner === a.id && v7Reach(a, o.spatial),
  );
  if (!own.length)
    throw nothing(
      'No measurement: none of your friction dust is within reach.',
    );
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const preview = rewarmingPreview(w, a);
  const rows = own.slice(-4).map((o) => {
    const r = residueOf(o),
      air = weatherAt(w, o.spatial).air;
    return {
      residue: o.id,
      solidsKg: r.solidsKg,
      waterKg: r.waterKg,
      temperatureC: r.temperature,
      aboveAirK: round(r.temperature - air),
      peakC: r.peak,
      vapourKg: r.vapourKg,
      state: frictionState(r, air),
      ember: !!r.ember,
      inBed: r.inBed,
      label: 'masses from the ledger; temperatures modelled',
    };
  });
  frictionEvent(
    w,
    a.id,
    EVENTS.measured,
    `Measured (0.2 energy) ${String(rows.length)} dust residue(s): ${rows.map((r) => `${r.residue} ${shown(r.solidsKg + r.waterKg)} kg, ${r.state}`).join('; ')}. ${NO_WARMTH}.`,
    {
      operation: ID,
      actor: a.id,
      participants: [],
      tick: w.tick,
      mode: 'measure',
      residues: v7Json(rows),
      body: {
        before: a.vitals.temperature,
        baseline: preview ? preview.ordinary : null,
        label: 'baseline modelled: the same round without fire',
        externalHeat: 0,
        distance: null,
      },
      workPaid: P.observe,
      outcome: 'measured',
      reward: 'none',
      visual: { state: 'measured', flame: false },
    },
    a.id,
    a.position,
  );
  return { complete: true, writes: [] };
}

function end(w: V7World, a: V7Actor, reason: string, cause: string) {
  for (const j of jobs(w).filter((j) => j.owner === a.id && open(j)))
    workStop(w, a, j, reason, cause === 'death');
  const rec = record(a);
  rec.open = false;
  rec.stopReason = reason;
  save(a, rec);
  frictionEvent(
    w,
    a.id,
    EVENTS.ended,
    `Friction trials ended: ${reason}. Nothing is refunded; hot dust keeps cooling by itself.`,
    { operation: ID, actor: a.id, tick: w.tick, cause, outcome: 'ended' },
    a.id,
    a.position,
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'quote') return quoteMode(c);
  if (mode === 'rub') return rub(c, c.action.args, 'rub');
  if (mode === 'transfer') return transfer(c);
  if (mode === 'measure') return measure(c);
  const rec = record(c.actor);
  if (mode === 'resume') {
    const last = rec.last;
    if (!rec.open || !last || !last.rubbing || !last.base)
      throw nothing('No trial series of yours to resume.');
    const r = last.rubbing as V7Data,
      b = last.base as V7Data;
    return rub(
      c,
      {
        rubbing: text(r.item),
        base: text(b.item),
        effort: last.effort ?? null,
        ...c.action.args,
      },
      'resume',
    );
  }
  if (mode !== 'cancel') throw nothing(`mode is one of ${MODES.join(', ')}.`);
  if (!rec.open) throw nothing('No trial series of yours to cancel.');
  end(c.world, c.actor, 'cancelled by you', 'cancel');
  return { complete: true, writes: [] };
}

/** Ordinary rounds: dust and embers of this operation cool toward the air whoever is present. */
function cooling(w: V7World): void {
  if (!w.revisions.includes(REVISION)) return;
  for (const o of w.objects.filter(isResidue)) {
    const r = residueOf(o);
    if (r.lastTick >= w.tick) continue;
    const air = weatherAt(w, o.spatial).air,
      had = !!r.ember,
      before = r.state;
    frictionCool(r, air, P.roundSeconds);
    r.lastTick = w.tick;
    frictionVisual(o, r, air);
    if (before !== r.state || (had && !r.ember))
      frictionEvent(
        w,
        r.owner,
        EVENTS.cooled,
        `${o.id} cooled to ${r.state} (modelled ${shown(r.temperature)} C).`,
        {
          operation: ID,
          residue: o.id,
          tick: w.tick,
          state: r.state,
          temperatureC: r.temperature,
          emberEnded: had && !r.ember,
          visual: { state: r.state, flame: false },
        },
        o.id,
        { x: o.spatial.x, y: o.spatial.y },
      );
  }
}

export const LONG_EX27_FRICTION_IGNITION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Bounded friction ignition: quote own wood lots and a trial, rub two own confirmed pieces for one paid round with a contact, wear, heat and moisture ledger, move an existing ember into your prepared bed, measure the dust, resume or cancel. No ember is confirmed while sustained oxidation of dust is not represented.',
  reuse: {
    experiment:
      'assess-friction-ignition@1 (its evidence and provenance split: what is represented, unknown or missing); tend-small-warming-fire@1 (bed, cover, site, heat-zone people, retreat and weather checks, called unchanged; preparing, tending, measuring and smothering stay its own learned modes); small-combustion-source@1 (21.6 kJ per energy, rod geometry and piece rules, 0.45 m exposure, 10% ash and 90% exhaust); percussion-fire-start@1 (unit composition); ex17 hand drill (power, wear, smoke and ember temperatures, dust); bounded-metabolic-rewarming@1 (same-round preview); controlled-exertion@1 (body limits); probe (0.2 observation)',
    source:
      'long-ex27-fire.ts (warmingSiteProblems, warmingRetreat, warmingPeopleWithin, warmingWeatherFailure, warmingMassOf, warmingUnits); long-ex27-fire-physics.ts (WARMING, WARMING_MATERIALS, isWarmingFire, warmingStage, warmingStaged); long-ex21-small-combustion-physics.ts (SMALL_FIRE, SMALL_FIRE_COVER_MASS, smallFireExposed, smallFireOf); long-thermal-physics.ts (HEAT, DRILL, BURN); long-ex27-percussion-physics.ts (percussionUnit); long-ex27-metabolic-rewarming.ts (rewarmingPreview); long-ex27-exertion-physics.ts (EXERTION); long-ex19-material-contact.ts (ex19MaterialGround); collective-work.ts; open-foundation.ts (openRemember); forest-climate.ts; continuous-geometry.ts',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability is granted. New: the plough contact model (geometry, normal force, sliding distance, work bound, wear, moisture, lumped heat with losses to air and pieces, evaporation), the conservative below-ember bound, the ember conditions with sustained oxidation left unresolved, identified dust residues that cool every round, and ember transfer that moves mass and heat.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded friction ignition',
      function:
        'Rub two of your own confirmed wood pieces for one bounded round and measure the worn dust, its heat and water; carry an existing ember into your prepared bed.',
      equivalence: 'heat:friction-ignition:plough-contact:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          rubbing: { type: 'string' },
          base: { type: 'string' },
          effort: {
            type: 'number',
            minimum: P.effortMin,
            maximum: P.effortMax,
          },
          confirm: { type: 'array', items: { type: 'string' } },
          maxWearKg: { type: 'number', minimum: 0 },
          target: { type: 'string' },
          residue: { type: 'string' },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {
        rubbing: 'optional-owned',
        base: 'optional-owned',
        target: 'optional-exact-visible',
        residue: 'optional-exact-visible',
      },
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds, no energy. Each mode 1 round; paid steps keep 15 energy and need health 20+. quote 0.2: own wood lots (reach, size, water), visible leads, parameters; with rubbing, base, effort a trial quote (work, wear, limits). rub: effort 0.1-1 energy, debited once; rubbing and base, two own lots within reach, rigid wood 0.3 m+ (rubbing 1.5-5 cm, base 3 cm+); confirm naming both and maxWearKg at least the quoted wear; body 7 to below 34, next update 7+, satiety, outdoors, firm footing, 0.45 m clear of loose fuel, 1 m retreat, nobody in the stroke envelope. Without target: effort under the below-ember cap. With target (ember-capable): rain 0.15 and wind 0.65 or less and your unlit bed of tend-small-warming-fire (0.5 tinder, 0.5 fuel, 2.01 kg sand or clay, nobody within 2 m). transfer: effort, residue holding your ember, same bed and weather. measure 0.2. resume repeats rub with fresh checks; cancel free. Refusals cost nothing.',
      effects:
        'Hand work 21.6 kJ per energy, 75% at the contact; heat goes to the dust and track, the pieces, the air and evaporation; worn mass 10.8 MJ/kg leaves the pieces with its water and stays as dust at the site; water above 100 C leaves as vapour; pieces return worn. An ember needs 350 C, 0.002 kg dust, water share 0.35 or less, open air, rain and wind limits and sustained oxidation, which is not represented: no ember is confirmed. Dust and embers cool each round, also after cancel or death. Transfer moves ember mass and heat; tinder ignition by an ember is not represented. Temperatures are modelled. No warmth, reward or refund.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The rubbed event never carries a qualified flag: trials earn no practice milestone.
      practiceEvidence: EVENTS.rubbed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation; a rub reserves, rubs and returns its pieces in its round and stops at the round boundary. The record keeps each trial, paid work, item revisions, wear and dust; resume repeats with fresh checks; cancel or death ends the series without refund.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment: cooling,
  onDeath(w, a) {
    if (record(a).open) end(w, a, 'ended by death', 'death');
  },
};

export {
  ID as FRICTION_IGNITION_ID,
  REVISION as FRICTION_IGNITION_REVISION,
  EVENTS as FRICTION_IGNITION_EVENTS,
};
