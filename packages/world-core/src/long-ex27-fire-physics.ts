import type {
  V7Actor,
  V7Data,
  V7Event,
  V7Object,
  V7World,
} from './continuous-types.js';
import { v7Clone, v7Json, v7RoundNumber } from './continuous-data.js';
import { v7Distance } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { BURN, DRILL, HEAT } from './long-thermal-physics.js';
import {
  SMALL_FIRE,
  SMALL_FIRE_KIND,
  SMALL_FIRE_REVISION,
  isSmallFire,
  smallFireBurn,
  smallFireConsume,
  smallFireExposure,
  smallFireFuelMass,
  smallFireOf,
  smallFireRound,
} from './long-ex21-small-combustion-physics.js';
import type {
  SmallFire,
  SmallFireCover,
  SmallFireLot,
} from './long-ex21-small-combustion-physics.js';

/** ex27 tend-small-warming-fire@1: the record, the material model, the ongoing round and the
 * body hooks of a small warming fire. Combustion, the bed and its cooling, rain, spread,
 * smothering, the heat law and contact burns are the ex21 small-combustion-source@1 physics,
 * called unchanged on this operation's beds; they hold the same bed record under their own kind
 * and revision. Every hook returns its input unchanged unless this revision is installed. */
export const WARMING_ID = 'tend-small-warming-fire';
export const WARMING_REVISION = `${WARMING_ID}@1`;
export const WARMING_KIND = 'small-warming-fire';
/** The person's own record of the current or last work order. */
export const WARMING_STATE = `long:work:${WARMING_ID}`;
/** The person's request for a measurement in this round's body update. */
export const WARMING_MEASURE = `long:${WARMING_ID}:measure`;

/** Declared version-1 values of this operation. Costs are the World Agent specification's. */
export const WARMING = {
  version: 1,
  /** probe's observation effort; hand handling 1 a unit; site arrangement 1; an attempt 1. */
  observe: 0.2,
  handle: 1,
  arrange: 1,
  attempt: 1,
  /** Every paid step must leave this much energy. */
  reserve: 10,
  /** At most one unit (ten tenths) handled a round; at most two attempts a work order. */
  perRound: 10,
  attempts: 2,
  /** Below this health a body has collapsed and cannot do hand work (the ex25 unsafe-effort
   * line, as place-thermal-insulation@1 uses it). */
  collapse: 20,
  /** An inspection of a bed stays fresh this many rounds. */
  inspected: 10,
  /** The heat and smoke zone: the 2 m range of the reused heat law. */
  hazard: SMALL_FIRE.warmthRange,
  /** A clear path this long away from the bed must exist behind the person who lights it. */
  retreat: 1,
  /** Tinder carried to the source and lit there: the ex17 tinder burned by a first flame. */
  portion: DRILL.tinderBurn,
  /** Oxygen drawn from the open air per kg of dry matter burned (cellulose-like biomass,
   * about 1.2 kg/kg); it leaves with the exhaust gases. */
  oxygen: 1.2,
  /** A temperature difference smaller than this is reported as no resolved difference. */
  resolution: 0.0005,
} as const;
export type WarmingUse = 'tinder' | 'fuel' | 'cover';
export const WARMING_USES: WarmingUse[] = ['tinder', 'fuel', 'cover'];
/** Supported combustible materials: whether each can serve as tinder, and the heat of combustion
 * of its dry matter (MJ/kg), the low end of published ranges for grasses and straw (15-18), bark
 * (17-22), mosses (14-18), reeds (15-18) and wood (17-20). Nothing else burns as laid fuel here. */
export const WARMING_MATERIALS: Record<
  string,
  { tinder: boolean; heat: number }
> = {
  'dry-grass': { tinder: true, heat: 15 },
  bark: { tinder: true, heat: 17 },
  moss: { tinder: true, heat: 14 },
  reed: { tinder: true, heat: 15 },
  branch: { tinder: false, heat: 17 },
  birch: { tinder: false, heat: 17 },
  oak: { tinder: false, heat: 17 },
  willow: { tinder: false, heat: 16 },
};
export const WARMING_EVENTS = {
  inspected: `${WARMING_ID}-inspected`,
  refused: `${WARMING_ID}-refused`,
  arranged: `${WARMING_ID}-site-arranged`,
  placed: `${WARMING_ID}-placed`,
  prepared: `${WARMING_ID}-prepared`,
  planned: `${WARMING_ID}-attempt-planned`,
  warned: `${WARMING_ID}-warned`,
  ignited: `${WARMING_ID}-ignited`,
  failed: `${WARMING_ID}-ignition-failed`,
  tended: `${WARMING_ID}-tended`,
  burned: `${WARMING_ID}-burned`,
  spread: `${WARMING_ID}-spread`,
  doused: `${WARMING_ID}-doused`,
  flameOut: `${WARMING_ID}-flame-out`,
  smoke: `${WARMING_ID}-smoke`,
  heat: `${WARMING_ID}-heat-received`,
  scorched: `${WARMING_ID}-actor-burned`,
  measured: `${WARMING_ID}-measured`,
  covering: `${WARMING_ID}-extinguish-progress`,
  smothered: `${WARMING_ID}-smothered`,
  verified: `${WARMING_ID}-verified-extinguished`,
  interrupted: `${WARMING_ID}-interrupted`,
} as const;
/** The reused ex21 event types and the names they take on this operation's beds. */
const RENAMED: Record<string, string> = {
  'small-fire-burned': WARMING_EVENTS.burned,
  'small-fire-spread': WARMING_EVENTS.spread,
  'small-fire-doused': WARMING_EVENTS.doused,
  'small-fire-flame-out': WARMING_EVENTS.flameOut,
  'small-fire-heat-received': WARMING_EVENTS.heat,
  'small-fire-actor-burned': WARMING_EVENTS.scorched,
};
export const WARMING_UNIT =
  "body temperature in degrees of this world's scale (comfortable about 22; damage below 7 or above 34)";

/** This operation's own part of a bed record, beside the reused ex21 record in data.fire. */
export interface WarmingRecord extends V7Data {
  version: number;
  arrangedAt: number;
  site: V7Data;
  attempts: V7Data[];
  failure: V7Data | null;
  planned: string | null;
  plannedAt: number | null;
  inspections: V7Data[];
  /** Covering material laid on the bed that does not yet close it to air. */
  pending: SmallFireCover[];
  /** Heat drawn from sources to dry and light carried tinder (J), and the water driven off (kg). */
  transferHeat: number;
  transferWater: number;
  /** Oxygen drawn from the open air (kg); this round's burned dry matter, exhaust and heat. */
  oxygen: number;
  roundBurned: number;
  roundExhaust: number;
  roundReleased: number;
}

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

export const isWarmingFire = (o: V7Object) =>
  o.kind === WARMING_KIND &&
  o.revision === WARMING_REVISION &&
  !!o.data.fire &&
  typeof o.data.fire === 'object' &&
  !Array.isArray(o.data.fire) &&
  !!o.data.warming &&
  typeof o.data.warming === 'object';
export const warmingOf = (o: V7Object) => o.data.warming as WarmingRecord;
export const warmingFires = (w: V7World) => w.objects.filter(isWarmingFire);
/** A bed of this operation or of small-combustion-source@1: both hold the same record. */
export const warmingBedRecord = (o: V7Object): SmallFire | null =>
  isWarmingFire(o) || isSmallFire(o) ? smallFireOf(o) : null;

export function warmingEvent(
  w: V7World,
  actor: string | null,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
  position: { x: number; y: number },
): void {
  forestEvent(w, type, description, position, actor, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = WARMING_ID;
}

/** Events the reused ex21 physics appended from index `from`: their ex21 names and interface
 * become this operation's. */
function adopt(w: V7World, from: number): V7Event[] {
  const out: V7Event[] = [];
  for (const e of w.events.slice(from)) {
    const name = RENAMED[e.type];
    if (!name) continue;
    e.type = name;
    e.interface = WARMING_ID;
    out.push(e);
  }
  return out;
}

/** The world as the ex21 hooks read it: this operation's beds under the ex21 kind and revision,
 * sharing their records, so the unchanged law acts on them and on nothing else. */
function asSmallFires(w: V7World, beds: V7Object[]): V7World {
  const ids = new Set(beds.map((o) => o.id));
  return {
    ...w,
    revisions: [SMALL_FIRE_REVISION],
    objects: w.objects
      .filter((o) => !isSmallFire(o))
      .map((o) =>
        ids.has(o.id)
          ? { ...o, kind: SMALL_FIRE_KIND, revision: SMALL_FIRE_REVISION }
          : o,
      ),
  };
}

/** Energy per unit (ex21 fuel units of 2 MJ) a lot may carry: its represented fuel value, never
 * more than its dry matter's supported heat of combustion; 0 for an unsupported material. The
 * reused rule releases energy x 2 MJ for every unit it consumes (water only slows the rate, by
 * 1 - water share), so this cap bounds the release by unit dry mass x heat of combustion. */
export function warmingLotEnergy(w: V7World, lot: SmallFireLot): number {
  const m = WARMING_MATERIALS[lot.resource],
    fuel =
      w.resources.find((r) => r.id === lot.resource)?.properties?.fuel ?? 0;
  if (!m || lot.unitSolids <= 0) return 0;
  return round(
    Math.min(fuel, (lot.unitSolids * m.heat * 1e6) / HEAT.fuelJoules),
  );
}
/** The chemical energy (J) the present lots can still release. */
export const warmingChemical = (f: SmallFire) =>
  f.lots.reduce((n, l) => n + l.quantity * l.energy * HEAT.fuelJoules, 0);

/** Heat (J) a flame gives a carried tinder portion: drive its water down to the 0.35 ignition
 * limit (warming the water to 100 C and boiling it) and bring the rest to 300 C. */
export function warmingTransferHeat(
  quantity: number,
  unit: { unitSolids: number; unitWater: number },
  air: number,
) {
  const solids = quantity * unit.unitSolids,
    water = quantity * unit.unitWater,
    limit = (solids * BURN.moisture) / (1 - BURN.moisture),
    driven = Math.max(0, water - limit),
    kept = water - driven;
  const joules =
    driven * (HEAT.waterHeat * Math.max(0, HEAT.boil - air) + HEAT.latent) +
    kept * HEAT.waterHeat * Math.max(0, HEAT.boil - air) +
    solids * HEAT.solidHeat * Math.max(0, SMALL_FIRE.hotIgnition - air);
  return { joules: round(joules), driven: round(driven), kept: round(kept) };
}

/** A copy of the bed burning `rounds` ordinary rounds of present fuel with no new fuel, drying
 * or weather change: the first round's burn fraction and the rounds until the fuel is used. */
export function warmingBurnEstimate(f: SmallFire, rounds = 40) {
  const copy = v7Clone(f);
  let first = 0,
    lasting = 0;
  for (let i = 0; i < rounds; i++) {
    const burn = smallFireConsume(copy, BURN.perRound, true);
    const fraction = burn.joules / HEAT.fuelJoules;
    if (i === 0) first = fraction;
    if (fraction <= 1e-6) break;
    lasting = i + 1;
  }
  return { burnFraction: round(first), rounds: lasting };
}

/** Staged covering material at a bed (kg): set aside there for extinguishing. */
export const warmingStaged = (w: V7World, o: V7Object) =>
  w.stacks.filter((s) => s.reservedFor === o.id && s.quantity > 0);

export function warmingStage(o: V7Object, tick: number): string {
  const f = smallFireOf(o),
    r = warmingOf(o);
  if (f.covered)
    return f.verifiedCold !== null ? 'verified-extinguished' : 'extinguishing';
  if (f.lit) {
    if (r.pending.length) return 'extinguishing';
    return f.burnFraction > 0 || f.litAt === tick ? 'burning' : 'smoldering';
  }
  if (f.ignitions > 0)
    return f.verifiedCold !== null ? 'verified-extinguished' : 'went-out';
  const last = Number(r.attempts.at(-1)?.tick ?? -1);
  if (r.planned && (r.plannedAt ?? -1) > last) return 'attempting';
  return f.failures > 0 ? 'failed' : 'prepared-unlit';
}
const LOOKS: Record<string, [string, string, string]> = {
  'prepared-unlit': ['#7a6a52', '#a89470', 'Prepared bed, unlit'],
  attempting: ['#7a6a52', '#c8bba0', 'Ignition planned, no flame'],
  failed: ['#6d6455', '#9c8f78', 'Ignition failed, unlit'],
  burning: ['#c4562f', '#e39c3c', 'Small fire burning'],
  smoldering: ['#8c3b22', '#c4562f', 'Smoldering embers'],
  extinguishing: ['#8d7f66', '#b98a5c', 'Being smothered'],
  'went-out': ['#6b5a4a', '#a0876a', 'Out, cooling not verified'],
  'verified-extinguished': ['#a4a49a', '#d4d6bd', 'Out, verified cold'],
};

/** Stage, drawing metadata and the observer-visible stage of a bed, from its actual state. */
export function warmingRefresh(w: V7World, o: V7Object): string {
  const f = smallFireOf(o),
    r = warmingOf(o),
    stage = warmingStage(o, w.tick),
    look = LOOKS[stage] ?? ['#7a6a52', '#a89470', 'Fuel bed'];
  const flame = stage === 'burning' && f.burnFraction > 0;
  const ember =
    stage === 'smoldering' ||
    (!f.lit && !f.covered && f.bed >= SMALL_FIRE.hotIgnition);
  const staged = warmingStaged(w, o);
  o.visual.state = stage;
  o.visual.color = look[0];
  o.visual.accent = look[1];
  o.visual.label = look[2];
  o.data.stage = stage;
  o.data.mode = stage;
  o.data.progress = 0;
  o.data.view = v7Json({
    component: WARMING_KIND,
    fire: o.id,
    x: o.spatial.x,
    y: o.spatial.y,
    footprint: SMALL_FIRE.bedRadius,
    materials: f.lots.map((l) => ({
      item: l.item,
      resource: l.resource,
      use: l.role,
      quantity: round(l.quantity),
    })),
    coverStaged: staged.map((s) => s.id),
    coverLaid: round(r.pending.reduce((n, c) => n + c.mass, 0)),
    stage,
    remainingFuelKg: round(smallFireFuelMass(f)),
    remainingRounds: f.lit ? warmingBurnEstimate(f).rounds : null,
    flame,
    flameIntensity: flame ? f.burnFraction : 0,
    ember,
    smoke: { emitting: r.roundExhaust > 0, exhaustKg: r.roundExhaust },
    heatHazardRadius: flame
      ? WARMING.hazard
      : ember || f.bed > f.air + SMALL_FIRE.cooled
        ? SMALL_FIRE.bedRadius
        : 0,
    lastObservation: r.inspections.at(-1)?.tick ?? null,
    updatedAt: w.tick,
  });
  return stage;
}

/** One ordinary round of a bed: the lots' energy is bounded by their dry matter, then the reused
 * ex21 round burns, wets, spreads and cools it, whoever is present. Oxygen and exhaust are booked
 * from the dry matter burned. */
export function warmingFireRound(w: V7World, o: V7Object): void {
  const f = smallFireOf(o),
    r = warmingOf(o);
  if (f.lastTick === w.tick) return;
  for (const l of f.lots) l.energy = warmingLotEnergy(w, l);
  const burned = f.ledger.burned,
    released = f.heat.released,
    from = w.events.length;
  smallFireRound(w, o);
  adopt(w, from);
  // Material caught from the surroundings joins with its represented value; bound it too.
  for (const l of f.lots) l.energy = warmingLotEnergy(w, l);
  r.roundBurned = round(f.ledger.burned - burned);
  r.roundExhaust = round(r.roundBurned * (1 - BURN.ash));
  r.roundReleased = round(f.heat.released - released);
  r.oxygen = round(r.oxygen + r.roundBurned * WARMING.oxygen);
  warmingRefresh(w, o);
}

const burningNow = (w: V7World, o: V7Object) => {
  const f = smallFireOf(o);
  return f.lastTick === w.tick && f.burnFraction > 0 && !f.covered;
};

function measureRequest(w: V7World, a: V7Actor): V7Data | null {
  const raw = a.extensionState[WARMING_MEASURE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.tick === w.tick &&
    raw.measuredTick !== w.tick
    ? raw
    : null;
}

/** Physiology hook after this round's exchange, shelter, insulation and other fire heat: the
 * reused ex21 heat law gives this person heat from this operation's burning beds within 2 m along
 * a clear line, limited to each bed's near-field share; people in that zone are told of its smoke;
 * a measurement asked this round compares the same round without this heat. */
export function warmingFireExposure(
  w: V7World,
  a: V7Actor,
  before: number,
  temperature: number,
): number {
  if (!w.revisions.includes(WARMING_REVISION)) return temperature;
  const beds = warmingFires(w),
    burning = beds.filter((o) => burningNow(w, o)),
    request = measureRequest(w, a);
  if (!burning.length && !request) return temperature;
  let result = temperature;
  let received: V7Event[] = [];
  if (burning.length) {
    const from = w.events.length,
      view = asSmallFires(w, beds);
    result = smallFireExposure(view, a, temperature);
    w.nextIdentity = view.nextIdentity;
    received = adopt(w, from);
  }
  const climate = forestClimate(w, a.position);
  const smoke = burning
    .map((o) => ({
      fire: o.id,
      distance: round(v7Distance(a.position, o.spatial)),
      exhaustKg: warmingOf(o).roundExhaust,
    }))
    .filter((s) => s.distance < WARMING.hazard);
  for (const s of smoke)
    warmingEvent(
      w,
      a.id,
      WARMING_EVENTS.smoke,
      `Smoke from ${s.fire} reaches you at ${s.distance.toFixed(2)} m (${String(s.exhaustKg)} kg of exhaust this round). Its effect on health is not modelled.`,
      { ...s, wind: climate.wind ?? 0, effect: 'not modelled' },
      s.fire,
      a.position,
    );
  if (!request) return result;
  const heat = round(result - temperature),
    net = round(result - before),
    alone = round(temperature - before),
    resolved = (x: number) => Math.abs(x) > WARMING.resolution;
  const outcome = !resolved(heat)
    ? resolved(alone)
      ? alone < 0
        ? 'cooling continued: no fire heat reached you'
        : 'no fire heat reached you; the exchange alone warmed you'
      : 'no fire heat and no resolved change'
    : resolved(net)
      ? net > 0
        ? 'net warming with fire heat'
        : 'cooling reduced by fire heat, still cooling'
      : 'fire heat held the body steady';
  const nearest =
    beds
      .map((o) => ({
        fire: o.id,
        distance: round(v7Distance(a.position, o.spatial)),
        stage: warmingStage(o, w.tick),
      }))
      .sort((x, y) => x.distance - y.distance)[0] ?? null;
  const measurement: V7Data = {
    tick: w.tick,
    unit: WARMING_UNIT,
    durationRounds: 1,
    bodyBefore: before,
    withoutFire: temperature,
    body: result,
    fireHeat: heat,
    netChange: net,
    changeWithoutFire: alone,
    outcome,
    air: climate.temperature,
    indoor: climate.indoor,
    sources: received.map((e) => ({
      fire: e.target,
      distance: e.data.distance ?? null,
      gain: e.data.gain ?? 0,
      lawValue: e.data.raw ?? 0,
      limitedByNearField: e.data.limited ?? false,
      burnFraction: e.data.burnFraction ?? 0,
      wind: e.data.wind ?? 0,
    })),
    nearest,
    smoke,
    injury: null,
    provenance:
      "withoutFire is this round's ordinary body update (exchange with air, shelter, insulation and any other heat) before this operation's fire heat; body adds the heat received from its burning beds (thermal engine, modelled, not observed). Later effort heat of the round applies to both alike.",
  };
  request.measuredTick = w.tick;
  request.measurement = measurement;
  const question = [
      received.length ? 'fire heat' : 'no fire heat',
      climate.indoor ? 'enclosed' : 'open',
      nearest ? `within ${String(Math.ceil(nearest.distance))} m` : 'none',
    ].join(':'),
    key = `${WARMING_ID}:measured:${question}`,
    knowledge = (a.memory.knowledge ??= {}),
    newInformation = !(key in knowledge);
  warmingEvent(
    w,
    a.id,
    WARMING_EVENTS.measured,
    `Measured this round: body ${fixed(before)} to ${fixed(result)} (${signed(net)}); the same round without this fire heat gives ${fixed(temperature)} (${signed(alone)}). Fire heat ${signed(heat)}: ${outcome}. Air ${fixed(climate.temperature)}.`,
    {
      operation: WARMING_ID,
      actor: a.id,
      measurement,
      question,
      newInformation,
      reward: 'none: no authorized experience mapping for this operation',
    },
    nearest?.fire ?? a.id,
    a.position,
  );
  knowledge[key] = {
    key,
    subject: WARMING_ID,
    property: 'measured fire heat on body temperature',
    value: { net, withoutFire: alone, fireHeat: heat, outcome },
    method:
      'same-round body update with and without the heat of burning beds (thermal engine)',
    condition: question,
    evidence: w.events.at(-1)?.id ?? '',
    tick: w.tick,
    verified: false,
  };
  return result;
}

/** A body standing on a burning bed of this operation is burned by the reused ex21 rule, after
 * the ordinary thermal damage; a measurement of this round records it. */
export function warmingFireBurn(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(WARMING_REVISION) || a.vitals.health <= 0) return;
  const beds = warmingFires(w);
  if (!beds.some((o) => burningNow(w, o))) return;
  const from = w.events.length,
    view = asSmallFires(w, beds);
  smallFireBurn(view, a);
  w.nextIdentity = view.nextIdentity;
  const burns = adopt(w, from);
  const raw = a.extensionState[WARMING_MEASURE];
  if (
    burns.length &&
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.measuredTick === w.tick &&
    raw.measurement &&
    typeof raw.measurement === 'object' &&
    !Array.isArray(raw.measurement)
  )
    raw.measurement.injury = burns.map((e) => ({
      fire: e.target,
      healthLost: e.data.loss ?? 0,
      distance: e.data.distance ?? null,
    }));
}
