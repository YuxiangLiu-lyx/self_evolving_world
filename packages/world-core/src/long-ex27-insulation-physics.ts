import type {
  V7Actor,
  V7Data,
  V7Object,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7Id, v7RoundNumber } from './continuous-data.js';
import { v7Distance, v7Interior } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { shelterTemperature } from './forest-thermal.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openConditions } from './open-physical.js';
import { HEAT } from './long-thermal-physics.js';
import { smallFireComposition } from './long-ex21-small-combustion-physics.js';
import {
  SHELTER_RAIN_KG,
  shelterDrying,
} from './long-ex24-weather-shelter-physics.js';
import { LEAN_TO } from './long-ex27-lean-to-physics.js';

/** ex27: loose thermal layers. The material-to-resistance adapter, the body-path model, the
 * ongoing physics of placed layers and the physiology hook. The hook replaces the ordinary
 * exchange call of forestPhysiology and returns exactly shelterTemperature of the same arguments
 * unless this revision is installed and a placed layer lies on the person (or the person asked
 * for a measurement this round). */
export const LAYER_ID = 'place-thermal-insulation';
export const LAYER_REVISION = `${LAYER_ID}@1`;
export const LAYER_KIND = 'loose-thermal-layer';
/** The person's own record of the current or last placement. */
export const LAYER_STATE = `long:work:${LAYER_ID}`;
/** The person's request for a measurement in this round's body update. */
export const LAYER_MEASURE = `long:${LAYER_ID}:measure`;
export type LayerPlacement = 'pad' | 'cover';
export const LAYER_PLACEMENTS: LayerPlacement[] = ['pad', 'cover'];

/** Declared version-1 model. Lengths in m, mass in kg (world mass units read as kg, as the
 * ex16 and ex27 material packages do), resistance in m2 K/W. */
export const LAYER = {
  /** The existing exchange (forestPhysiology, shelterTemperature) moves the body 3.5% of the
   * air-body gap a round, divided by 1 + insulation. The 1 is read as the bare skin path: the
   * still-air coefficient of an exposed face, 10 W/m2 K (ex17 HEAT.airContact), so 0.1 m2 K/W.
   * Existing insulation (a cave's 2) is extra resistance in the same units. */
  bare: 1 / HEAT.airContact,
  /** Shares of the body's exchange by skin area of a reference adult (1.8 m2): ground contact of
   * a lying body (0.36 m2, the pad's path), the upper body a loose cover can reach (1.26 m2) and
   * the head and face (0.1), which are never covered, for breathing. */
  share: { pad: 0.2, cover: 0.7 },
  area: { pad: 0.36, cover: 1.26 },
  /** Loose hand-laid fibre: dry-matter bulk density (kg/m3; settled loose hay is about 40-90,
   * the dense end taken) and conductivity when air-dry (W/m K; loose hay and straw about
   * 0.045-0.08, the high end taken). Conservative: thinner and more conductive. */
  density: { 'dry-grass': 60, moss: 40 } as Record<string, number>,
  conductivity: 0.07,
  /** Below 1 cm of loose depth fibre lies in patches: coverage is volume / (area x 1 cm). */
  continuous: 0.01,
  /** A lying body (about 2 kPa) presses a loose pad to 35% of its loose depth. */
  compressed: 0.35,
  /** Deepest supported loose layer: a pad pile, and a cover that keeps an exit and air free. */
  depth: { pad: 0.3, cover: 0.15 },
  /** Water share bands: placed only at most 0.5 (air-dry grass is 0.4); resistance falls
   * linearly to 0 at 0.8, the wet band of ex24 material examination. */
  dry: 0.5,
  wet: 0.8,
  /** Loose fibre holds water up to its own dry mass (the ex24 cover rule, LEAN_TO.hold). */
  hold: LEAN_TO.hold,
  /** Standing water wets a layer on the ground above this waterlogging (the lean-to floor rule). */
  waterlogging: LEAN_TO.waterlogging,
  /** Share of an unsecured loose layer outdoors that wind moves off a round at wind index 1. */
  drift: 0.1,
  /** A cover slides off when its body moves more than this (m). */
  shift: 0.1,
  /** Below this health a body has collapsed and cannot do hand work (ex25 unsafe-effort line). */
  collapse: 20,
  /** probe's observation effort; placing and removing cost 1 energy a unit, at most 1 a round. */
  observe: 0.2,
  perUnit: 1,
  perRound: 10,
  /** A temperature difference smaller than this is reported as no resolved difference. */
  resolution: 0.0005,
} as const;
export const LAYER_EVENTS = {
  inspected: `${LAYER_ID}-inspected`,
  refused: `${LAYER_ID}-refused`,
  transferred: `${LAYER_ID}-transferred`,
  progress: `${LAYER_ID}-progress`,
  completed: `${LAYER_ID}-completed`,
  measured: `${LAYER_ID}-measured`,
  displaced: `${LAYER_ID}-displaced`,
  wet: `${LAYER_ID}-wet`,
  removed: `${LAYER_ID}-removed`,
  interrupted: `${LAYER_ID}-interrupted`,
} as const;
export const LAYER_UNIT =
  "body temperature in degrees of this world's scale (comfortable about 22; damage below 7 or above 34)";

const round = (x: number) => v7RoundNumber(x);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));

export function layerEvent(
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
  if (e?.type === type) e.interface = LAYER_ID;
}

/** Water share band of a represented water share. */
export const layerBand = (share: number) =>
  share <= LAYER.dry + 1e-9 ? 'dry' : share < LAYER.wet ? 'damp' : 'wet';

/** Why a stack is not dry, loose, nonhazardous plant fibre this model supports, or null. */
export function layerUnsuitable(w: V7World, s: V7Stack): string | null {
  const r = w.resources.find((x) => x.id === s.resource),
    p = r?.properties,
    density = LAYER.density[s.resource];
  if (!r || !p || density === undefined || r.nutrition > 0)
    return `${s.resource} is not loose plant fibre with a represented bulk (dry-grass or moss)`;
  if (p.hardness > 0 || p.flexibility < 5 || r.toxicity > 0)
    return `${s.resource} is not soft, pliable and harmless`;
  if (
    s.componentLots ||
    s.mantle ||
    s.frictionKit ||
    s.waterCup ||
    s.materialLayer ||
    s.canopyDrying ||
    s.fuelMoisture !== undefined ||
    Object.keys(s.processing ?? {}).length
  )
    return 'worked or treated material; only plain loose units are laid';
  const c = smallFireComposition(w, s),
    share = c.unitMass > 0 ? round(c.unitWater / c.unitMass) : 0;
  if (share > LAYER.dry + 1e-9)
    return `${layerBand(share)}: water share ${String(share)} is above 0.5`;
  return null;
}

/** Represented totals of a set of fibre lots. */
export function layerComposition(w: V7World, lots: V7Stack[]) {
  let tenths = 0,
    mass = 0,
    water = 0,
    solids = 0,
    base = 0,
    volume = 0;
  for (const s of lots) {
    const c = smallFireComposition(w, s),
      r = w.resources.find((x) => x.id === s.resource),
      n = s.quantity;
    tenths += foodTenths(n);
    mass += c.unitMass * n;
    water += c.unitWater * n;
    solids += c.unitSolids * n;
    // Air-dry water: the resource's represented water share of its unit mass.
    base += (r?.mass ?? 0) * clamp(r?.properties?.moisture ?? 0, 0, 1) * n;
    volume += (c.unitSolids * n) / (LAYER.density[s.resource] ?? Infinity);
  }
  return {
    quantity: tenths / 10,
    mass: round(mass),
    water: round(water),
    solids: round(solids),
    base: round(base),
    volume: round(volume),
    waterShare: mass > 0 ? round(water / mass) : 0,
  };
}
export type LayerComposition = ReturnType<typeof layerComposition>;

/** The adapter: thickness, coverage and resistance of a layer from its own quantities. */
export function layerThermal(
  placement: LayerPlacement,
  c: Pick<LayerComposition, 'volume' | 'waterShare'>,
  compressed: boolean,
) {
  const area = LAYER.area[placement],
    coverage = round(clamp(c.volume / (area * LAYER.continuous), 0, 1)),
    loose = coverage > 0 ? round(c.volume / (coverage * area)) : 0,
    thickness = round(loose * (compressed ? LAYER.compressed : 1)),
    wetness = round(
      clamp((LAYER.wet - c.waterShare) / (LAYER.wet - LAYER.dry), 0, 1),
    ),
    resistance = round((thickness / LAYER.conductivity) * wetness);
  return {
    placement,
    area,
    share: LAYER.share[placement],
    coverage,
    looseThickness: loose,
    thickness,
    compressed,
    waterShare: c.waterShare,
    condition: layerBand(c.waterShare),
    wetness,
    resistance,
    /** In units of the bare skin path (the 1 of 1 + insulation). */
    relative: round(resistance / LAYER.bare),
  };
}
export type LayerThermal = ReturnType<typeof layerThermal>;

/** Each share of the body path conducts share / (1 + insulation + layer) where the layer covers
 * it and share / (1 + insulation) elsewhere: layers in series with the existing insulation on
 * their own paths, the paths in parallel. The result is the insulation whose 1 / (1 + I) equals
 * the summed conductance; with no layer it is the input. */
export function layerInsulation(
  insulation: number,
  layers: Pick<LayerThermal, 'share' | 'coverage' | 'relative'>[],
): number {
  if (!layers.length) return insulation;
  const base = 1 + insulation;
  let conductance =
    (1 - layers.reduce((n, l) => n + l.share, 0)) / Math.max(1e-9, base);
  for (const l of layers)
    conductance +=
      l.share * (l.coverage / (base + l.relative) + (1 - l.coverage) / base);
  return 1 / conductance - 1;
}

export const layerObjects = (w: V7World): V7Object[] =>
  w.objects.filter(
    (o) => o.kind === LAYER_KIND && o.revision === LAYER_REVISION,
  );
export const layerStacks = (w: V7World, o: V7Object): V7Stack[] =>
  w.stacks.filter((s) => s.reservedFor === o.id && s.quantity > 0);
export const layerPlacement = (o: V7Object): LayerPlacement =>
  o.data.placement === 'cover' ? 'cover' : 'pad';

/** The one living body a layer acts on now, or null: a pad's body resting on its footprint
 * (the nearest to its centre), a placed cover's own person while within 0.1 m of where it lies. */
export function layerOccupant(w: V7World, o: V7Object): V7Actor | null {
  if (text(o.data.status) !== 'placed') return null;
  if (layerPlacement(o) === 'cover') {
    const a = w.actors.find((a) => a.id === o.data.person);
    return a &&
      a.vitals.health > 0 &&
      v7Distance(a.position, o.spatial) <= LAYER.shift + 1e-9
      ? a
      : null;
  }
  const radius = o.spatial.shape.kind === 'circle' ? o.spatial.shape.radius : 0;
  return (
    w.actors
      .filter(
        (a) =>
          a.vitals.health > 0 &&
          v7Distance(a.position, o.spatial) <= radius + 1e-9,
      )
      .sort(
        (a, b) =>
          v7Distance(a.position, o.spatial) -
            v7Distance(b.position, o.spatial) || a.id.localeCompare(b.id),
      )[0] ?? null
  );
}

/** The layer's current record from its lots: physical existence, not effect. */
export function layerSummary(w: V7World, o: V7Object): V7Data {
  const lots = layerStacks(w, o),
    c = layerComposition(w, lots),
    occupant = layerOccupant(w, o),
    t = layerThermal(
      layerPlacement(o),
      c,
      occupant !== null && layerPlacement(o) === 'pad',
    ),
    status = text(o.data.status) || 'placed';
  return {
    operation: LAYER_ID,
    layer: o.id,
    status,
    placedBy: o.createdBy,
    person: o.data.person ?? null,
    position: { x: o.spatial.x, y: o.spatial.y },
    items: lots.map((s) => s.id),
    origins: [...new Set(lots.map((s) => s.origin))],
    resources: [...new Set(lots.map((s) => s.resource))],
    quantity: c.quantity,
    massKg: c.mass,
    waterKg: c.water,
    volumeM3: c.volume,
    ...t,
    occupant: occupant?.id ?? null,
    exists: c.quantity > 0,
    effect: 'not shown by placement: only a measurement reports it',
  };
}
export function layerRefresh(w: V7World, o: V7Object): V7Data {
  const s = layerSummary(w, o);
  Object.assign(o.data, s);
  o.visual.state = text(s.status);
  return s;
}

/** Layers acting on this body now, with their thermal values. */
export function layersOn(w: V7World, a: V7Actor) {
  const list: { layer: V7Object; thermal: LayerThermal }[] = [];
  for (const placement of LAYER_PLACEMENTS) {
    const o = layerObjects(w)
      .filter(
        (o) => layerPlacement(o) === placement && layerOccupant(w, o) === a,
      )
      .sort(
        (x, y) =>
          v7Distance(a.position, x.spatial) -
            v7Distance(a.position, y.spatial) || x.id.localeCompare(y.id),
      )[0];
    if (!o) continue;
    const t = layerThermal(
      placement,
      layerComposition(w, layerStacks(w, o)),
      placement === 'pad',
    );
    if (t.coverage > 0) list.push({ layer: o, thermal: t });
  }
  return list;
}

const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** Physiology hook: the ordinary exchange with the layers on this body in series with the
 * existing insulation, and, when asked this round, the measurement against the same round
 * without these layers. No heat is added. */
export function insulationLayerExchange(
  w: V7World,
  a: V7Actor,
  before: number,
  ambient: number,
  insulation: number,
  sheltered: boolean,
) {
  const without = shelterTemperature(before, ambient, insulation, sheltered);
  if (!w.revisions.includes(LAYER_REVISION)) return without;
  const acting = layersOn(w, a),
    raw = a.extensionState[LAYER_MEASURE],
    request =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null,
    asked = request?.tick === w.tick && request.measuredTick !== w.tick;
  if (!acting.length && !asked) return without;
  const effective = layerInsulation(
      insulation,
      acting.map((x) => x.thermal),
    ),
    result = acting.length
      ? shelterTemperature(before, ambient, effective, sheltered)
      : without;
  if (!asked) return result;
  const enclosure =
      w.objects.find(
        (o) => v7Interior(a.position, o.spatial) && o.data.insulation,
      ) ?? null,
    net = round(result.temperature - before),
    alone = round(without.temperature - before),
    difference = round(result.temperature - without.temperature),
    cooling = ambient < before,
    resolved = (x: number) => Math.abs(x) > LAYER.resolution,
    outcome = !acting.length
      ? 'no layer lies on your body this round'
      : !resolved(difference)
        ? 'no resolved difference'
        : difference > 0
          ? resolved(net) && net > 0
            ? 'net warming, more than without the layers'
            : 'net cooling reduced'
          : resolved(net) && net > 0
            ? 'net warming slowed by the layers'
            : 'net cooling increased';
  const layers = acting.map(({ layer, thermal }) => ({
      layer: layer.id,
      placedBy: layer.createdBy,
      ...thermal,
    })),
    measurement: V7Data = {
      tick: w.tick,
      unit: LAYER_UNIT,
      bodyBefore: before,
      body: result.temperature,
      withoutLayers: without.temperature,
      netChange: net,
      changeWithoutLayers: alone,
      modelledDifference: difference,
      direction: cooling
        ? 'air colder than the body: the exchange cools'
        : 'air not colder than the body: the exchange warms or holds',
      outcome,
      air: ambient,
      enclosure: enclosure
        ? { id: enclosure.id, insulation: Number(enclosure.data.insulation) }
        : null,
      insulation,
      effectiveInsulation: round(effective),
      layers,
      provenance:
        "body is this round's ordinary exchange with these layers; withoutLayers is the same exchange in the same round without them (thermal engine, modelled, not observed). Later heat terms of the round apply to both alike.",
    };
  request.measuredTick = w.tick;
  request.measurement = measurement;
  const question = [
      acting.map((x) => x.thermal.placement).join('+') || 'none',
      [...new Set(acting.map((x) => x.thermal.condition))].join('+') || 'none',
      enclosure ? 'enclosed' : 'open',
      cooling ? 'colder air' : 'warmer air',
    ].join(':'),
    key = `${LAYER_ID}:measured:${question}`,
    knowledge = (a.memory.knowledge ??= {}),
    newInformation = !(key in knowledge);
  layerEvent(
    w,
    a.id,
    LAYER_EVENTS.measured,
    `Measured this round: body ${fixed(before)} to ${fixed(result.temperature)} (${signed(net)}); the same round without these layers gives ${fixed(without.temperature)} (${signed(alone)}). Modelled layer difference ${signed(difference)}: ${outcome}. Air ${fixed(ambient)}${enclosure ? ` inside ${enclosure.id}` : ''}.`,
    {
      operation: LAYER_ID,
      actor: a.id,
      measurement,
      question,
      newInformation,
      reward: 'none: no authorized experience mapping for this operation',
    },
    acting[0]?.layer.id ?? a.id,
    a.position,
  );
  for (const { layer } of acting)
    layer.data.lastMeasured = {
      tick: w.tick,
      person: a.id,
      modelledDifference: difference,
      outcome,
    };
  knowledge[key] = {
    key,
    subject: LAYER_ID,
    property: 'measured effect of loose layers on body temperature',
    value: {
      net,
      withoutLayers: alone,
      difference,
      outcome,
      air: ambient,
      layers: layers.map((l) => ({
        placement: l.placement,
        coverage: l.coverage,
        thickness: l.thickness,
        resistance: l.resistance,
        condition: l.condition,
      })),
    },
    method:
      'same-round exchange with and without the layers on your body (thermal engine)',
    condition: question,
    evidence: w.events.at(-1)?.id ?? '',
    tick: w.tick,
    verified: false,
  };
  return result;
}

/** Moves whole tenths of a layer's lots off it as plain loose fibre on the ground there. */
function shed(w: V7World, o: V7Object, tenths: number): V7Data[] {
  const moved: V7Data[] = [];
  let left = tenths;
  for (const s of layerStacks(w, o)) {
    const take = Math.min(left, foodTenths(s.quantity));
    if (!take) continue;
    const part: V7Stack = {
      ...materialPortion(s, take),
      id: v7Id(w, 'item'),
      owner: null,
      position: { x: o.spatial.x, y: o.spatial.y },
    };
    delete part.reservedFor;
    foodSetQuantity(s, foodTenths(s.quantity) - take);
    w.stacks.push(part);
    moved.push({
      item: part.id,
      from: s.id,
      resource: s.resource,
      origin: s.origin,
      quantity: take / 10,
    });
    left -= take;
    if (!left) break;
  }
  return moved;
}

/** Sets the lots' represented water to `water` kg in total, shared by dry matter. */
function soak(w: V7World, o: V7Object, water: number) {
  const lots = layerStacks(w, o),
    c = layerComposition(w, lots);
  if (c.solids <= 0) return;
  for (const s of lots) {
    const unit = smallFireComposition(w, s),
      r = w.resources.find((x) => x.id === s.resource),
      own = (r?.mass ?? 0) * clamp(r?.properties?.moisture ?? 0, 0, 1),
      unitWater = round(own + ((water - c.base) * unit.unitSolids) / c.solids);
    s.physical = {
      unitMass: round(unit.unitSolids + unitWater),
      unitWater,
      unitSolids: unit.unitSolids,
    };
  }
}

/** Ongoing physics of placed layers, once a round after the environment: a cover slides off a
 * body that moved or died; wind moves loose fibre off unsecured layers outdoors; rain and
 * standing water wet them up to their dry mass and the air dries them toward air-dry. Decay is
 * the environment's own rule for each lot. Every change keeps mass, water and origin. */
export function insulationLayerEnvironment(w: V7World): void {
  for (const o of layerObjects(w)) {
    const placement = layerPlacement(o),
      before = layerSummary(w, o),
      climate = forestClimate(w, o.spatial),
      person =
        typeof o.data.person === 'string'
          ? (w.actors.find((a) => a.id === o.data.person) ?? null)
          : null;
    if (
      placement === 'cover' &&
      text(o.data.status) === 'placed' &&
      !layerOccupant(w, o)
    ) {
      o.data.status = 'displaced';
      const why =
        !person || person.vitals.health <= 0
          ? 'the body under it is not alive'
          : 'the body under it moved';
      layerEvent(
        w,
        person?.id ?? null,
        LAYER_EVENTS.displaced,
        `The loose cover ${o.id} slid off: ${why}. Its fibre lies where it was and no longer covers anyone.`,
        {
          ...layerSummary(w, o),
          cause: why,
          displacedQuantity: Number(before.quantity),
        },
        o.id,
        o.spatial,
      );
    }
    const held = placement === 'pad' && layerOccupant(w, o) !== null;
    if (!climate.indoor && !held && (climate.wind ?? 0) > 0) {
      const carried =
        Number(o.data.drifting ?? 0) +
        LAYER.drift * (climate.wind ?? 0) * Number(before.quantity) * 10;
      const whole = Math.min(
        Math.floor(carried + 1e-9),
        foodTenths(Number(before.quantity)),
      );
      o.data.drifting = round(carried - whole);
      if (whole > 0) {
        const moved = shed(w, o, whole);
        layerEvent(
          w,
          person?.id ?? o.createdBy,
          LAYER_EVENTS.displaced,
          `Wind moved ${String(whole / 10)} of loose fibre off ${o.id}; it lies loose on the ground there.`,
          {
            ...layerSummary(w, o),
            cause: 'wind',
            wind: climate.wind ?? 0,
            displacedQuantity: whole / 10,
            moved,
          },
          o.id,
          o.spatial,
        );
      }
    }
    const c = layerComposition(w, layerStacks(w, o));
    if (c.quantity > 0) {
      const t = layerThermal(placement, c, false),
        covered = t.coverage * t.area,
        standing =
          placement === 'pad' || text(o.data.status) === 'displaced'
            ? openConditions(w, o.spatial).waterlogging
            : 0,
        gain =
          (climate.indoor
            ? 0
            : (climate.rain ?? 0) * SHELTER_RAIN_KG * covered) +
          (standing > LAYER.waterlogging
            ? standing * SHELTER_RAIN_KG * covered
            : 0),
        dry = shelterDrying(w, o.spatial, covered),
        water = round(
          clamp(
            c.water + gain - dry,
            Math.min(c.base, c.water),
            Math.max(c.water, c.base + LAYER.hold * c.solids),
          ),
        );
      if (Math.abs(water - c.water) > 1e-9) soak(w, o, water);
    }
    const after = layerRefresh(w, o);
    const rank = { dry: 0, damp: 1, wet: 2 } as const,
      was = rank[layerBand(Number(before.waterShare))],
      now = rank[layerBand(Number(after.waterShare))];
    if (now > was)
      layerEvent(
        w,
        person?.id ?? o.createdBy,
        LAYER_EVENTS.wet,
        `${o.id} is ${text(after.condition)} (water share ${String(Number(after.waterShare))}): its resistance is now ${String(Math.round(Number(after.wetness) * 100))}% of the dry value.`,
        { ...after, cause: 'water' },
        o.id,
        o.spatial,
      );
    if (Number(after.quantity) <= 0)
      w.objects = w.objects.filter((x) => x.id !== o.id);
  }
}
