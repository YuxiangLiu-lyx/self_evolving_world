import type {
  V7Data,
  V7Object,
  V7Point,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestEvent } from './forest-climate.js';
import { BURN, DRILL, HEAT } from './long-thermal-physics.js';
import { SMALL_FIRE } from './long-ex21-small-combustion-physics.js';
import { EXERTION } from './long-ex27-exertion-physics.js';
import { WARMING, WARMING_MATERIALS } from './long-ex27-fire-physics.js';
import { percussionUnit } from './long-ex27-percussion-physics.js';

/** ex27 bounded-friction-ignition@1: the contact, heat, wear, moisture and ember model of
 * bounded friction ignition. Every value is a declared modelling value with its source; none is a
 * discovered material property, and no other rule changes. */
export const FRICTION_ID = 'bounded-friction-ignition';
export const FRICTION_REVISION = `${FRICTION_ID}@1`;
/** The person's own record of trials and the deduplicated evidence keys. */
export const FRICTION_STATE = `long:work:${FRICTION_ID}`;
export const FRICTION_KIND = `${FRICTION_ID}-residue`;

export const FRICTION = {
  version: 1,
  /** probe's observation effort (inspect/quote and measure); each paid step keeps 15 energy. */
  observe: 0.2,
  effortMin: 0.1,
  effortMax: 1,
  reserve: 15,
  collapse: WARMING.collapse,
  cold: EXERTION.cold,
  hot: EXERTION.hot,
  hazard: WARMING.hazard,
  retreat: WARMING.retreat,
  rain: BURN.rain,
  wind: BURN.wind,
  /** small-combustion-source@1: one energy is at most 21.6 kJ of hand work (20 W over 1080 s). */
  workPerEnergy: SMALL_FIRE.workPerEnergy,
  handPower: DRILL.power,
  roundSeconds: HEAT.roundSeconds,
  substeps: HEAT.substeps,
  /** Declared: share of hand work dissipated at the sliding contact; the rest is lost in stroke
   * reversal, limb motion, grip and sound to the surroundings. */
  contactShare: 0.75,
  /** Declared two-handed pressing force (N) and dry wood-on-wood kinetic friction coefficient;
   * they only convert contact work into sliding distance; no heat depends on them. */
  normalForce: 40,
  friction: 0.35,
  /** Declared plough stroke (m), track width as a share of the rubbing piece diameter, and the
   * heated surface layer depth (m) of the track. */
  stroke: 0.15,
  trackShare: 0.5,
  layerDepth: 0.001,
  woodDensity: SMALL_FIRE.woodDensity,
  /** ex17 heat values (J/kg/K, J/kg, C) and still-air surface coefficient (W/m2/K). */
  solidHeat: HEAT.solidHeat,
  waterHeat: HEAT.waterHeat,
  latent: HEAT.latent,
  boil: HEAT.boil,
  airContact: HEAT.airContact,
  windLoss: DRILL.windLoss,
  /** Declared wood conductivity across the grain (W/m/K) and conduction depth (m) into a piece. */
  conductivity: 0.15,
  conductionDepth: 0.02,
  /** Contact work per kg worn (J/kg): ex17's 0.002 kg of hand-drill wear per 21.6 kJ round; base
   * and rubbing piece share it 3:1 (ex17 board 0.0015, spindle 0.0005 kg). A piece harder by the
   * world contact margin 0.5 does not wear. */
  wearEnergy:
    (DRILL.power * HEAT.roundSeconds) / (DRILL.boardWear + DRILL.spindleWear),
  baseWearShare: DRILL.boardWear / (DRILL.boardWear + DRILL.spindleWear),
  hardnessMargin: 0.5,
  /** ex17 drill: smoke from dust at 200 C, an ember needs 350 C and 0.002 kg of dust; local-fire
   * ignition moisture limit 0.35 (water share). */
  smoke: DRILL.smoke,
  ember: DRILL.ember,
  dust: DRILL.dust,
  emberMoisture: BURN.moisture,
  /** Declared margin (K) under the ember temperature for a trial that must not make an ember. */
  margin: 50,
  /** Exposure of an ember carried into a bed (s) and the verified-out margin (C). */
  transferSeconds: 30,
  cooled: SMALL_FIRE.cooled,
  /** small-combustion-source@1: dry matter burned leaves as 10% ash and 90% exhaust. */
  ash: 0.1,
  exhaust: 0.9,
  /** Piece geometry rules of small-combustion-source@1 (m, flexibility). */
  gripMin: SMALL_FIRE.gripMin,
  gripMax: SMALL_FIRE.gripMax,
  baseMin: SMALL_FIRE.baseMin,
  lengthMin: SMALL_FIRE.lengthMin,
  rigid: SMALL_FIRE.rigid,
  slenderness: SMALL_FIRE.slenderness,
} as const;
const F = FRICTION;

/** Sustained-oxidation heat release of hot wear dust (W/kg at the ember temperature), by
 * material. No material has a represented value, so no ember is confirmed in this version. */
export const FRICTION_SMOULDER: Readonly<Record<string, number>> = {};

export const FRICTION_EVENTS = {
  quoted: 'friction-ignition-quoted',
  rubbed: 'friction-ignition-rubbed',
  transferred: 'friction-ignition-transferred',
  measured: 'friction-ignition-measured',
  refused: 'friction-ignition-refused',
  cooled: 'friction-ignition-cooled',
  ended: 'friction-ignition-ended',
} as const;

/** Units, sources and applicability of the model's parameters, as quotes report them. */
export const FRICTION_PARAMETERS: V7Data = {
  effort:
    '0.1-1 energy a round, chosen in advance; hand work at most 21.6 kJ/energy (small-combustion-source@1)',
  handPower: '20 W (ex17 hand drill); rubbing lasts effort x 1080 s',
  contactShare: '0.75 of hand work at the contact (declared)',
  normalForce: '40 N (declared)',
  friction:
    '0.35 (declared; per-material value not represented; sets sliding distance only)',
  stroke:
    '0.15 m plough stroke; track 0.5 x rubbing diameter wide; heated layer 1 mm (declared)',
  geometry:
    'rod at 900 kg/m3, length 25 diameters; rubbing 1.5-5 cm thick, base 3 cm+, both 0.3 m+, flexibility 3 or less (small-combustion-source@1)',
  heat: 'solids 1500, water 4180 J/kg/K, latent 2.26 MJ/kg at 100 C (ex17)',
  losses:
    'air 10 W/m2/K x (1 + 0.5 wind) over the track (ex17); into pieces 0.15 W/m/K over 2 cm (declared)',
  wear: '10.8 MJ of contact work per kg worn, base 3: rubbing 1 (ex17 drill); a piece harder by 0.5 does not wear',
  ember:
    '350 C, 0.002 kg dust, water share 0.35 or less, open air, rain 0.15 and wind 0.65 or less, and sustained oxidation (ex17, local-fire)',
  unresolved:
    'per-material friction coefficient, conductivity and sustained-oxidation heat release of dust: not represented, so an ember is never confirmed; resin and other tinder behaviour with an ember: not represented',
  applicability:
    'rigid wood pieces of the fire rules (not tinder); other materials have no contact model here',
};

/** One contact piece: its represented unit, the declared rod geometry and the piece used. */
export interface FrictionPiece extends V7Data {
  item: string;
  resource: string;
  quantity: number;
  pieceKg: number;
  diameter: number;
  length: number;
  waterShare: number;
  hardness: number;
}

/** The residue record kept on a residue object at its real site. */
export interface FrictionResidue extends V7Data {
  version: number;
  owner: string;
  createdAt: number;
  lastTick: number;
  pieces: string[];
  solidsKg: number;
  waterKg: number;
  /** The dust and heated layer capacity (J/K) and loss conductance (W/K) that cool it. */
  capacity: number;
  conductance: number;
  temperature: number;
  peak: number;
  vapourKg: number;
  heatLost: number;
  ember: V7Data | null;
  inBed: string | null;
  state: string;
}

const round = (x: number) => v7RoundNumber(x);
const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));

/** Whether a material is piece wood of the existing fire rules. */
export const frictionWood = (resource: string): boolean =>
  !!WARMING_MATERIALS[resource] && !WARMING_MATERIALS[resource].tinder;

/** The represented contact piece of a lot: one whole unit, or the partial lot as a section of
 * the same rod (same diameter, proportional length). */
export function frictionPiece(w: V7World, s: V7Stack): FrictionPiece {
  const unit = percussionUnit(w, s),
    r = w.resources.find((x) => x.id === s.resource),
    used = Math.min(1, s.quantity),
    volume = unit.unitMass / F.woodDensity,
    diameter = Math.cbrt((4 * volume) / (Math.PI * F.slenderness));
  return {
    item: s.id,
    resource: s.resource,
    quantity: s.quantity,
    pieceKg: round(unit.unitMass * used),
    diameter: round(diameter),
    length: round(diameter * F.slenderness * used),
    waterShare: round(unit.unitMass > 0 ? unit.unitWater / unit.unitMass : 0),
    hardness: r?.properties?.hardness ?? 0,
  };
}

/** Why a piece cannot serve in its position, or null. */
export function frictionPieceProblem(
  w: V7World,
  s: V7Stack,
  base: boolean,
): string | null {
  const r = w.resources.find((x) => x.id === s.resource);
  if (!r || r.nutrition > 0 || !frictionWood(s.resource))
    return `${s.id} (${s.resource}) is not piece wood of the fire rules: no contact model applies`;
  if (
    s.componentLots ||
    s.frictionKit ||
    s.mantle ||
    s.waterCup ||
    s.materialLayer
  )
    return `${s.id} is equipment or a combined lot`;
  if ((r.properties?.flexibility ?? 10) > F.rigid)
    return `${s.id} bends (flexibility above 3)`;
  const p = frictionPiece(w, s);
  if (p.length + 1e-9 < F.lengthMin)
    return `${s.id} is ${String(p.length)} m long, under 0.3 m`;
  if (base && p.diameter + 1e-9 < F.baseMin)
    return `${s.id} is ${String(p.diameter)} m thick, under the 0.03 m a base needs`;
  if (!base && (p.diameter < F.gripMin || p.diameter > F.gripMax))
    return `${s.id} is ${String(p.diameter)} m thick, outside the 0.015-0.05 m grip`;
  return null;
}

/** The contact track: area (m2), heated layer mass (kg) and loss conductances (W/K). */
export function frictionTrack(rubbing: FrictionPiece, wind: number) {
  const width = rubbing.diameter * F.trackShare,
    area = width * F.stroke + (Math.PI * rubbing.diameter ** 2) / 4,
    air = F.airContact * area * (1 + F.windLoss * clamp(wind, 0, 1)),
    pieces = (F.conductivity * area) / F.conductionDepth;
  return {
    area: round(area),
    layerKg: round(area * F.layerDepth * F.woodDensity),
    air: round(air),
    stillAir: round(F.airContact * area),
    pieces: round(pieces),
  };
}

/** The conservative peak bound of a trial: all contact power into the hot zone, dry material,
 * still air, no conduction into the pieces. A trial that must not make an ember is allowed only
 * when this bound stays 50 K under 350 C; `cap` is the largest such effort. */
export function frictionBound(
  rubbing: FrictionPiece,
  effort: number,
  air: number,
) {
  const g = frictionTrack(rubbing, 0).stillAir,
    power = effort * F.handPower * F.contactShare,
    limit = F.ember - F.margin;
  const cap =
    Math.floor((((limit - air) * g) / (F.handPower * F.contactShare)) * 100) /
    100;
  return {
    boundC: round(air + power / Math.max(1e-9, g)),
    limitC: limit,
    cap: round(clamp(cap, 0, F.effortMax)),
    below: air + power / Math.max(1e-9, g) <= limit + 1e-9,
  };
}

/** The wear of each piece for an amount of contact work (kg of wet worn material). */
export function frictionWear(
  rubbing: FrictionPiece,
  base: FrictionPiece,
  work: number,
) {
  const total = work / F.wearEnergy,
    d = rubbing.hardness - base.hardness;
  const share =
    d >= F.hardnessMargin ? 1 : d <= -F.hardnessMargin ? 0 : F.baseWearShare;
  return { base: round(total * share), rubbing: round(total * (1 - share)) };
}

/** Quote of one trial before any cost: work bound and maximum wear. */
export function frictionQuote(
  rubbing: FrictionPiece,
  base: FrictionPiece,
  effort: number,
) {
  const hand = effort * F.workPerEnergy,
    contact = hand * F.contactShare,
    wear = frictionWear(rubbing, base, contact);
  return {
    effort,
    handWorkJ: round(hand),
    contactWorkJ: round(contact),
    rubSeconds: round(effort * F.roundSeconds),
    maxWearKg: { rubbing: wear.rubbing, base: wear.base },
    maxWearTotalKg: round(wear.rubbing + wear.base),
  };
}

/** One rubbing round of the contact model, integrated over the 1080 s round in 36 steps. The
 * dust and heated layer are one lumped hot zone; worn material joins the dust with its water;
 * heat leaves to the air and into the pieces; water above 100 C leaves as vapour. Rubbing stops
 * after effort x 1080 s; the zone then cools to the end of the round. */
export function frictionContact(input: {
  rubbing: FrictionPiece;
  base: FrictionPiece;
  effort: number;
  air: number;
  wind: number;
}) {
  const { rubbing, base, effort, air, wind } = input;
  const q = frictionQuote(rubbing, base, effort),
    track = frictionTrack(rubbing, wind),
    g = track.air + track.pieces,
    rub = q.rubSeconds,
    power = rub > 0 ? q.contactWorkJ / rub : 0,
    dt = F.roundSeconds / F.substeps,
    rate = power / F.wearEnergy,
    split = frictionWear(rubbing, base, F.wearEnergy),
    waterShare =
      (split.rubbing * rubbing.waterShare + split.base * base.waterShare) /
      Math.max(1e-12, split.rubbing + split.base);
  let layerSolids = track.layerKg * (1 - base.waterShare),
    layerWater = track.layerKg * base.waterShare,
    dustSolids = 0,
    dustWater = 0,
    t = air,
    stop = air,
    toAir = 0,
    toPieces = 0,
    evaporation = 0,
    vapourSensible = 0,
    vapour = 0,
    peak = air;
  for (let i = 0; i < F.substeps; i++) {
    const start = i * dt,
      active = Math.max(0, Math.min(dt, rub - start));
    if (active > 0) {
      const worn = rate * active;
      dustSolids += worn * (1 - waterShare);
      dustWater += worn * waterShare;
    }
    const water = layerWater + dustWater,
      capacity = F.solidHeat * (layerSolids + dustSolids) + F.waterHeat * water,
      lossAir = track.air * (t - air) * dt,
      lossPieces = track.pieces * (t - air) * dt;
    toAir += lossAir;
    toPieces += lossPieces;
    t += (power * active - lossAir - lossPieces) / Math.max(1e-9, capacity);
    if (t > F.boil && water > 0) {
      const excess = (t - F.boil) * capacity,
        boiled = Math.min(water, excess / F.latent);
      const fromDust = Math.min(dustWater, boiled);
      dustWater -= fromDust;
      layerWater -= boiled - fromDust;
      vapour += boiled;
      evaporation += boiled * F.latent;
      vapourSensible += boiled * F.waterHeat * (F.boil - air);
      t = F.boil + (excess - boiled * F.latent) / Math.max(1e-9, capacity);
    }
    peak = Math.max(peak, t);
    if (start + dt <= rub + 1e-9) stop = t;
  }
  layerSolids = round(layerSolids);
  const capacity =
      F.solidHeat * (layerSolids + dustSolids) +
      F.waterHeat * (layerWater + dustWater),
    stored = capacity * (t - air),
    surroundings = q.handWorkJ - q.contactWorkJ;
  const dustKg = dustSolids + dustWater;
  return {
    quote: q,
    track,
    conductance: round(g),
    contactPowerW: round(power),
    normalForceN: F.normalForce,
    slidingDistanceM: round(q.contactWorkJ / (F.friction * F.normalForce)),
    strokes: Math.floor(
      q.contactWorkJ / (F.friction * F.normalForce) / F.stroke,
    ),
    wear: frictionWear(rubbing, base, q.contactWorkJ),
    dust: {
      solidsKg: round(dustSolids),
      waterKg: round(dustWater),
      waterShare: round(dustKg > 0 ? dustWater / dustKg : 0),
    },
    layerWaterLostKg: round(track.layerKg * base.waterShare - layerWater),
    vapourKg: round(vapour),
    heat: {
      contactJ: q.contactWorkJ,
      toPiecesJ: round(toPieces),
      toAirJ: round(toAir),
      evaporationJ: round(evaporation),
      vapourSensibleJ: round(vapourSensible),
      residualJ: round(
        q.contactWorkJ -
          toPieces -
          toAir -
          evaporation -
          vapourSensible -
          stored,
      ),
      storedJ: round(stored),
      handLossJ: round(surroundings),
    },
    capacity: round(capacity),
    peakC: round(peak),
    stopC: round(stop),
    endC: round(t),
    piecesWarmingK: round(
      toPieces / Math.max(1e-9, F.solidHeat * (rubbing.pieceKg + base.pieceKg)),
    ),
  };
}
export type FrictionContact = ReturnType<typeof frictionContact>;

/** Whether an ember exists after rubbing stops: every represented condition must hold, including
 * sustained oxidation, which needs a represented heat release; unknown is not held. */
export function frictionEmber(input: {
  resource: string;
  stopC: number;
  dustSolidsKg: number;
  dustWaterShare: number;
  outdoor: boolean;
  rain: number;
  wind: number;
  capacity: number;
  conductance: number;
  air: number;
}) {
  const smoulder = FRICTION_SMOULDER[input.resource];
  const checks: V7Data = {
    temperature: input.stopC >= F.ember,
    dust: input.dustSolidsKg + 1e-12 >= F.dust,
    moisture: input.dustWaterShare <= F.emberMoisture,
    oxygen: input.outdoor,
    rain: input.rain <= F.rain,
    wind: input.wind <= F.wind,
    sustainedOxidation:
      smoulder === undefined
        ? 'unresolved'
        : smoulder * input.dustSolidsKg >=
          input.conductance * (F.ember - input.air),
  };
  const formed = Object.values(checks).every((v) => v === true);
  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k, v]) => (v === 'unresolved' ? `${k} (unresolved)` : k));
  return { formed, checks, failed };
}

/** Newtonian cooling of a lumped zone toward the air over `seconds`; returns the heat lost (J). */
export function frictionCool(
  r: FrictionResidue,
  air: number,
  seconds: number,
): number {
  if (!(r.capacity > 0) || !(r.conductance > 0)) return 0;
  const before = r.temperature,
    after =
      air + (before - air) * Math.exp((-r.conductance * seconds) / r.capacity);
  r.temperature = round(after);
  const lost = r.capacity * (before - after);
  r.heatLost = round(r.heatLost + lost);
  if (r.ember) {
    const e = r.ember,
      cap = Number(e.capacity ?? 0),
      g = Number(e.conductance ?? 0),
      t0 = Number(e.temperature ?? air);
    if (cap > 0 && g > 0) {
      const t1 = air + (t0 - air) * Math.exp((-g * seconds) / cap);
      e.temperature = round(t1);
      e.energyJ = round(cap * (t1 - air));
      if (t1 < F.ember) r.ember = null;
    }
  }
  return round(lost);
}

/** Moves an existing ember out of its residue into a bed: its mass, water and heat leave the
 * source and travel with it, never copied or reset; the carry exposes it for 30 s. */
export function frictionMoveEmber(
  src: FrictionResidue,
  tick: number,
  bed: string,
  air: number,
) {
  const e = src.ember;
  if (!e) throw new Error('No ember to move.');
  const beforeJ = Number(e.energyJ ?? 0),
    mass = Number(e.massKg ?? 0),
    water = Number(e.waterKg ?? 0);
  const moved: FrictionResidue = {
    ...src,
    createdAt: tick,
    lastTick: tick,
    solidsKg: mass,
    waterKg: water,
    capacity: Number(e.capacity ?? 0),
    conductance: Number(e.conductance ?? 0),
    temperature: Number(e.temperature ?? air),
    heatLost: 0,
    ember: { ...e },
    inBed: bed,
  };
  src.solidsKg = round(Math.max(0, src.solidsKg - mass));
  src.waterKg = round(Math.max(0, src.waterKg - water));
  src.capacity = round(F.solidHeat * src.solidsKg + F.waterHeat * src.waterKg);
  src.ember = null;
  const lost = frictionCool(moved, air, F.transferSeconds);
  const afterJ = moved.ember ? Number(moved.ember.energyJ ?? 0) : 0;
  return { moved, lost, beforeJ, afterJ, mass, water };
}

/** The displayed state of a residue; hot material is not an ember and smoke is not flame. */
export function frictionState(r: FrictionResidue, air: number): string {
  if (r.ember) return r.inBed ? 'ember-in-bed' : 'ember';
  if (r.temperature >= F.smoke) return 'smoking-dust';
  if (r.temperature - air > F.cooled) return 'hot-contact';
  return 'worn-dust';
}

/** The visual of a residue object: its real state only, no glow unless an ember exists. */
export function frictionVisual(o: V7Object, r: FrictionResidue, air: number) {
  const state = frictionState(r, air);
  const looks: Record<string, [string, string]> = {
    'worn-dust': ['#8d7a5e', 'Worn wood dust'],
    'hot-contact': ['#a0704a', 'Hot contact dust (modelled)'],
    'smoking-dust': ['#6f5a48', 'Smoking dust (modelled), no flame'],
    ember: ['#c8552e', 'Ember'],
    'ember-in-bed': ['#c8552e', 'Ember on bed, not lit'],
  };
  const [color, label] = looks[state] ?? ['#8d7a5e', 'Worn wood dust'];
  r.state = state;
  o.visual = {
    ...o.visual,
    component: FRICTION_KIND,
    color,
    accent: '#d9c9a8',
    label,
    state,
  };
}

/** Records an event of this operation, marked with its interface. */
export function frictionEvent(
  w: V7World,
  actor: string | null,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
  position: V7Point,
): void {
  forestEvent(w, type, description, position, actor, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = FRICTION_ID;
}
