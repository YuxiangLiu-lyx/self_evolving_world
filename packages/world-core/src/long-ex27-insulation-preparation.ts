import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Resource,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7Json, v7RoundNumber } from './continuous-data.js';
import { v7Distance, v7Reach, v7Visible } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openRemember } from './open-foundation.js';
import { smallFireComposition } from './long-ex21-small-combustion-physics.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import { LOCAL_SCAN } from './long-ex27-local-scan.js';
import { handExaminationPreview } from './long-ex27-hand-examination.js';
import {
  LAYER,
  layerBand,
  layerUnsuitable,
} from './long-ex27-insulation-physics.js';

/** ex27: inspect and prepare loose insulating material by hand. inspect looks closely at one
 * reachable source or item; sample is a bounded hand contact test that may extract at most
 * 0.1 kg (in whole represented tenths) from a live source under gather's checks or split it
 * from an owned item; separate is one bounded bare-hand loosening, stripping or teasing step on
 * an owned lot. The world represents, per material, only mass per unit, water share, hardness,
 * flexibility, toxicity and (for dry grass and moss, through place-thermal-insulation@1) a loose
 * bulk density. It represents no fibre content, fibre length, bond strength or separation
 * resistance for vines, bark or branches, so separation of those is a charged trial that reports
 * failure and the remaining unknowns; nothing is relabelled into fibre. Never moves the person,
 * never dries, heats or rewards. */

const ID = 'prepare-insulating-material';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
/** The person's record of the current or last job. */
const STATE = `long:work:${ID}`;
const MODES = ['inspect', 'sample', 'separate', 'resume', 'cancel'] as const;
/** World Agent specification. Energy, kg and rounds. */
export const PREPARE = {
  inspect: COLD_RESPONSE.observe,
  inspectReserve: COLD_RESPONSE.reserve,
  step: 0.5,
  keep: 11,
  collapse: COLD_RESPONSE.collapse,
  cold: COLD_RESPONSE.cold,
  stepKg: 0.1,
  maxKg: 1,
  maxRounds: 10,
  maxEnergy: 5,
  light: LOCAL_SCAN.light,
  /** Bare-hand mechanics on the represented 0-10 scales: rigid above hardness 1 or below the
   * flexibility 5 that place-thermal-insulation@1 requires of pliable material. */
  hardness: 1,
  flexibility: 5,
} as const;
const EVENTS = {
  inspected: 'insulating-material-inspected',
  contact: 'insulating-material-contact',
  separation: 'insulating-material-separation',
  progress: 'insulating-material-progress',
  failure: 'insulating-material-failure',
  completion: 'insulating-material-completion',
  cancelled: 'insulating-material-cancelled',
  stopped: 'insulating-material-stopped',
} as const;
const UNKNOWN = [
  'fibre content, fibre length and bond strength are not represented for this material',
  'surface wetting by current rain is not represented on material; the water share is the represented material share',
  'no insulating effect is tested by preparation: only a placed layer and its measurement report one',
];

type Status = 'paused' | 'completed' | 'failed' | 'cancelled' | 'stopped';
type Kind = 'object' | 'owned' | 'ground';
type Mechanics = 'loose' | 'pliable' | 'rigid' | 'unresolved';
interface Job extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: 'sample' | 'separate';
  status: Status;
  purpose: string;
  target: string;
  targetKind: Kind;
  targetRevision: string | null;
  resource: string;
  requestedTenths: number;
  doneTenths: number;
  tenthKg: number;
  maxEnergy: number;
  maxRounds: number;
  steps: number;
  paidEnergy: number;
  output: string | null;
  reserved: string[];
  measured: V7Data;
  startTick: number;
  lastTick: number;
  position: { x: number; y: number };
  stopReason: string | null;
}
interface Src {
  id: string;
  kind: Kind;
  object: V7Object | null;
  stack: V7Stack | null;
  resource: V7Resource | null;
  name: string;
  revision: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const refuse = (why: string) => new Error(`${why}. Nothing was spent.`);
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const open = (j: Job | null): j is Job => !!j && j.status === 'paused';

function job(a: V7Actor): Job | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as Job) : null;
}
const save = (a: V7Actor, j: Job) => {
  a.extensionState[STATE] = v7Json(j);
};

/** What the world represents at this id. Refusals cost nothing. */
function resolve(c: V7ActionContext, id: string): Src {
  const w = c.world,
    o = w.objects.find((x) => x.id === id) ?? null,
    s = o ? null : (w.stacks.find((x) => x.id === id) ?? null);
  if (!o && !s) throw refuse(`${id} is not available`);
  const name = s ? s.resource : text(o?.data.resource);
  if (s && s.owner !== null && s.owner !== c.actor.id)
    throw refuse(`${id} is another person's item`);
  return {
    id,
    kind: o ? 'object' : s?.owner === c.actor.id ? 'owned' : 'ground',
    object: o,
    stack: s,
    resource: w.resources.find((r) => r.id === name) ?? null,
    name,
    revision: o ? o.revision : null,
  };
}

/** Mass of one represented unit (kg) from material data, or 0 when not represented. */
function unitKg(w: V7World, src: Src): number {
  if (!src.resource?.properties || !(src.resource.mass > 0)) return 0;
  if (src.stack?.componentLots) return 0;
  return src.stack
    ? smallFireComposition(w, src.stack).unitMass
    : src.resource.mass;
}
/** Water per unit (kg): the represented composition or the material water share. */
function unitWater(w: V7World, src: Src): number {
  const r = src.resource;
  if (src.stack) return smallFireComposition(w, src.stack).unitWater;
  return round(
    (r?.mass ?? 0) * Math.max(0, Math.min(1, r?.properties?.moisture ?? 0)),
  );
}
function mechanics(src: Src): { kind: Mechanics; why: string } {
  const r = src.resource,
    p = r?.properties;
  if (!r || !p || !(r.mass > 0) || src.stack?.componentLots)
    return {
      kind: 'unresolved',
      why: 'no represented mass or mechanical properties for this material',
    };
  if (LAYER.density[r.id] !== undefined)
    return {
      kind: 'loose',
      why: `${r.id} is already loose plant fibre with a represented bulk density`,
    };
  if (p.hardness > PREPARE.hardness || p.flexibility < PREPARE.flexibility)
    return {
      kind: 'rigid',
      why: `represented hardness ${String(p.hardness)} and flexibility ${String(p.flexibility)}: rigid; its resistance is beyond bare-hand loosening, stripping or teasing`,
    };
  return {
    kind: 'pliable',
    why: `soft and pliable (hardness ${String(p.hardness)}, flexibility ${String(p.flexibility)}), but no fibre structure is represented in ${r.id}`,
  };
}
/** Whole tenths a step may take: at most 0.1 kg of represented mass. */
const stepTenths = (tenthKg: number) =>
  tenthKg > 0 ? Math.floor(PREPARE.stepKg / tenthKg + 1e-9) : 0;
function available(src: Src): number {
  if (src.object)
    return Math.floor(Number(src.object.data.stock ?? 0) * 10 + 1e-9);
  return src.stack ? foodTenths(src.stack.quantity) : 0;
}

/** Measured properties of the material: what a look (inspect) or the hands (contact) report. */
function properties(w: V7World, src: Src, touch: boolean): V7Data {
  const r = src.resource,
    p = r?.properties,
    mass = unitKg(w, src),
    water = mass > 0 ? unitWater(w, src) : 0,
    share = mass > 0 ? round(water / mass) : null,
    m = mechanics(src),
    sample: V7Stack | null = src.stack ?? (r ? plainLot(src, r) : null);
  return {
    material: src.name || null,
    unitMassKg: mass > 0 ? round(mass) : 'not represented',
    tenthKg: mass > 0 ? round(mass / 10) : 'not represented',
    stepTenths: mass > 0 ? stepTenths(mass / 10) : 0,
    conversion:
      mass > 0
        ? stepTenths(mass / 10) > 0
          ? `one represented tenth is ${String(round(mass / 10))} kg: at most ${String(stepTenths(mass / 10))} tenths a step`
          : `one represented tenth is ${String(round(mass / 10))} kg, above the 0.1 kg step bound: no extraction is possible`
        : 'unresolved: no represented mass',
    waterShare: share,
    moistureBand: share === null ? 'unresolved' : layerBand(share),
    moistureEvidence:
      'represented material water share; rain wetting of the surface is not represented',
    drySolidsPerUnitKg: mass > 0 ? round(mass - water) : null,
    ...(touch && p
      ? {
          hardness: p.hardness,
          flexibility: p.flexibility,
          feel:
            m.kind === 'rigid'
              ? 'rigid under the hands; it does not bend or come apart'
              : m.kind === 'loose'
                ? 'loose, soft strands'
                : 'soft and pliable; it bends without coming apart',
        }
      : {}),
    handSeparation: m.kind,
    handSeparationBasis: m.why,
    placeThermalInsulation: sample
      ? (layerUnsuitable(w, sample) ?? 'its existing checks pass')
      : 'unresolved',
    insulatingEffect: 'unresolved: not tested',
  };
}
/** A discarded plain unit of a source's material, only for the unchanged acceptance check. */
const plainLot = (src: Src, r: V7Resource): V7Stack => ({
  id: `${src.id}:unit`,
  resource: r.id,
  quantity: 1,
  owner: null,
  position: { x: 0, y: 0 },
  origin: src.id,
});
function weather(w: V7World, a: V7Actor): V7Data {
  const k = forestClimate(w, a.position);
  return {
    air: round(k.temperature),
    rain: round(k.rain ?? 0),
    wind: round(k.wind ?? 0),
    indoor: k.indoor,
  };
}
const lightAt = (w: V7World, p: { x: number; y: number }) => {
  const k = forestClimate(w, p);
  return round(k.indoor ? k.light : k.daylight);
};
function where(src: Src, a: V7Actor) {
  return src.object
    ? { x: src.object.spatial.x, y: src.object.spatial.y }
    : src.stack && src.kind === 'ground'
      ? { ...src.stack.position }
      : { ...a.position };
}

/** Access for a close look (in reach, in clear sight and in light) or for the hands (in reach
 * with a clear path; gather needs no light). */
function access(c: V7ActionContext, src: Src, look: boolean): string | null {
  const { world: w, actor: a } = c;
  const span = a.radius + w.config.interaction;
  if (src.object && !v7Reach(a, src.object.spatial))
    return `${src.id} is ${two(v7Distance(a.position, src.object.spatial))} m away, beyond arm's reach: a sighting from afar is only a dated lead; travel with navigate first (this never moves you)`;
  if (
    src.kind === 'ground' &&
    src.stack &&
    v7Distance(a.position, src.stack.position) > span + 1e-9
  )
    return `${src.id} is beyond arm's reach; travel with navigate first (this never moves you)`;
  const at = where(src, a);
  if (src.kind !== 'owned' && !v7Visible(w, a.position, at))
    return `a wall stands between you and ${src.id}: no clear hand path or sight`;
  if (look && lightAt(w, at) <= PREPARE.light)
    return `light at ${src.id} is at or below the 0.1 low-light line: it cannot be seen adequately`;
  return null;
}
/** Body and energy checks of a physical step, with the next body update previewed. */
function body(c: V7ActionContext): string | null {
  const { world: w, actor: a } = c,
    v = a.vitals,
    need = round(PREPARE.step + PREPARE.keep);
  if (v.health <= 0) return 'you are not alive';
  if (v.health < PREPARE.collapse)
    return `health ${two(v.health)} is below 20: the body has collapsed`;
  if (v.energy + 1e-8 < need)
    return `energy ${two(v.energy)} is below ${String(need)}: a step costs up to 0.5 and keeps 11`;
  if (v.temperature < PREPARE.cold)
    return `body temperature ${two(v.temperature)} is below 7, where cold damage has begun: hand work is refused`;
  const next = handExaminationPreview(w, a, 'hand-trial');
  if (!next) return 'your body could not be found';
  if (next.temperature < PREPARE.cold)
    return `the next body update would bring your temperature to ${two(next.temperature)}, below 7`;
  if (next.health < PREPARE.collapse)
    return `the next body update would bring your health to ${two(next.health)}, below 20`;
  return null;
}
/** Lawful hand access to a source for sampling: gather's reach and stock checks, or ownership. */
function sampleAccess(
  c: V7ActionContext,
  src: Src,
  j: Job | null,
): string | null {
  if (src.kind === 'ground')
    return `${src.id} is a loose item on the ground: pickup takes it first; sampling needs ownership or a live source`;
  if (src.object) {
    if (
      typeof src.object.data.resource !== 'string' ||
      typeof src.object.data.stock !== 'number'
    )
      return `${src.id} holds no represented loose or ripe stock`;
  }
  if (src.stack?.reservedFor && src.stack.reservedFor !== j?.actionId)
    return `${src.id} is claimed by unfinished work`;
  return access(c, src, false);
}
function ceilings(
  j: Pick<Job, 'paidEnergy' | 'steps' | 'maxEnergy' | 'maxRounds'>,
) {
  if (j.steps + 1 > j.maxRounds)
    return `the time ceiling of ${String(j.maxRounds)} rounds is reached`;
  if (j.paidEnergy + PREPARE.step > j.maxEnergy + 1e-9)
    return `the next step would pass the energy ceiling of ${String(j.maxEnergy)}`;
  return null;
}

function event(
  c: V7ActionContext,
  type: string,
  description: string,
  data: V7Data,
  target: string,
): string {
  const { world: w, actor: a } = c;
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
  return e?.id ?? '';
}
function summary(c: V7ActionContext, j: Job): V7Data {
  return {
    operation: ID,
    revision: REVISION,
    actionId: j.actionId,
    actor: j.actor,
    mode: j.mode,
    status: j.status,
    purpose: j.purpose,
    target: j.target,
    targetKind: j.targetKind,
    targetRevision: j.targetRevision,
    position: { ...c.actor.position },
    material: j.resource,
    requestedKg: round(j.requestedTenths * j.tenthKg),
    sampledKg: j.mode === 'sample' ? round(j.doneTenths * j.tenthKg) : 0,
    processedKg: j.mode === 'separate' ? round(j.doneTenths * j.tenthKg) : 0,
    remainingKg: round(
      Math.max(0, j.requestedTenths - j.doneTenths) * j.tenthKg,
    ),
    steps: j.steps,
    paidEnergy: round(j.paidEnergy),
    ceilings: { energy: j.maxEnergy, rounds: j.maxRounds },
    input: j.target,
    output: j.output,
    reserved: [...j.reserved],
    stopReason: j.stopReason,
    insulatingEffect: 'unresolved: not tested',
    reward: 'none',
    visual: {
      component: ID,
      state: j.status,
      fibreShown: false,
      coverShown: false,
      warmthShown: false,
      annotation: 'suitability unresolved',
    },
  };
}
function release(w: V7World, j: Job) {
  for (const s of w.stacks.filter((s) => s.reservedFor === j.actionId))
    delete s.reservedFor;
  j.reserved = [];
}
function close(c: V7ActionContext, j: Job, status: Status, reason: string) {
  release(c.world, j);
  j.status = status;
  j.stopReason = reason;
  j.lastTick = c.world.tick;
  save(c.actor, j);
}

/** The job's sample lot: one owned plain stack of the job, extended in place. */
function lot(c: V7ActionContext, j: Job, src: Src): V7Stack | null {
  const out = j.output
    ? c.world.stacks.find(
        (s) =>
          s.id === j.output &&
          s.owner === c.actor.id &&
          s.resource === src.name &&
          !s.reservedFor &&
          !s.physical &&
          !Object.keys(s.processing ?? {}).length,
      )
    : undefined;
  return out ?? null;
}

/** One paid contact-and-sample step: atomic extraction of the represented mass. */
function sampleStep(c: V7ActionContext, j: Job, src: Src): V7HandlerResult {
  const { world: w, actor: a } = c,
    before = available(src),
    take = Math.min(
      stepTenths(j.tenthKg),
      j.requestedTenths - j.doneTenths,
      before,
    );
  v7Spend(a, PREPARE.step);
  j.paidEnergy = round(j.paidEnergy + PREPARE.step);
  j.steps += 1;
  j.lastTick = w.tick;
  j.position = { ...a.position };
  const measured = properties(w, src, true);
  j.measured = v7Json(measured) as V7Data;
  let extraction: V7Data | null = null;
  if (take > 0) {
    const water = unitWater(w, src),
      mass = unitKg(w, src);
    let out = lot(c, j, src);
    if (src.object) {
      const o = src.object,
        stock = Number(o.data.stock),
        left = round(stock - take / 10);
      o.data.stock = left;
      if (Math.abs(left + take / 10 - stock) > 1e-9)
        throw new Error('Sampling must conserve the source stock.');
      if (w.config.experience)
        o.data.depletion = Number(o.data.depletion ?? 0) + take / 10;
      o.visual.state =
        left > 0 ? 'ready' : o.data.interval ? 'growing' : 'exhausted';
      if (out) foodSetQuantity(out, foodTenths(out.quantity) + take);
      else {
        out = {
          id: v7Id(w, 'item'),
          resource: src.name,
          quantity: take / 10,
          quantityTenths: take,
          owner: a.id,
          position: { ...a.position },
          origin: o.id,
          harvestedAt: w.tick,
        };
        w.stacks.push(out);
      }
    } else if (src.stack) {
      const s = src.stack;
      if (out) {
        foodSetQuantity(out, foodTenths(out.quantity) + take);
        foodSetQuantity(s, before - take);
      } else {
        out = { ...materialPortion(s, take), id: v7Id(w, 'item') };
        delete out.reservedFor;
        foodSetQuantity(s, before - take);
        w.stacks.push(out);
      }
      // A wholly taken item leaves no empty stack behind.
      if (before === take) w.stacks = w.stacks.filter((x) => x !== s);
    }
    if (!out) throw new Error('No sample lot.');
    if (src.stack && available(src) + take !== before)
      throw new Error('Sampling must conserve the source item.');
    j.output = out.id;
    j.doneTenths += take;
    extraction = {
      from: src.id,
      to: out.id,
      origin: out.origin,
      tenths: take,
      massKg: round((take / 10) * mass),
      waterKg: round((take / 10) * water),
      drySolidsKg: round((take / 10) * (mass - water)),
      sourceBefore: before / 10,
      sourceAfter: (before - take) / 10,
      lotQuantity: out.quantity,
      placeThermalInsulation:
        layerUnsuitable(w, out) ?? 'its existing checks pass',
    };
  }
  const rest = j.requestedTenths - j.doneTenths,
    stop =
      rest > 0
        ? available(src) < 1
          ? 'no live stock is left'
          : ceilings(j)
        : null;
  j.status = rest > 0 && !stop ? 'paused' : 'completed';
  if (j.status === 'completed') {
    release(w, j);
    j.stopReason = rest > 0 ? stop : null;
  }
  save(a, j);
  event(
    c,
    EVENTS.contact,
    extraction
      ? `Hand contact test of ${src.id}: ${text(measured.feel)}; ${String(round((take / 10) * unitKg(w, src)))} kg (${String(take / 10)} unit) taken into ${text(extraction.to)}. Insulating suitability stays unresolved.`
      : `Hand contact test of ${src.id}: ${text(measured.feel)}; nothing was taken. Insulating suitability stays unresolved.`,
    {
      ...summary(c, j),
      measured,
      weather: weather(w, a),
      attemptedWork: 'one bounded bare-hand press, bend and pull',
      extraction,
      unknown: UNKNOWN,
      outcome: extraction ? 'sampled' : 'contact only',
    },
    src.id,
  );
  openRemember(c, {
    key: `${src.id}:${ID}`,
    subject: src.name || src.id,
    property: 'hand contact test for loose insulating material',
    value: v7Json({ ...measured, extraction }),
    method: `own bounded hand contact (${String(PREPARE.step)} energy)`,
    condition: `${src.id} at ${src.revision ?? 'item'}, round ${String(w.tick)}`,
    verified: false,
  });
  if (j.status === 'paused')
    event(
      c,
      EVENTS.progress,
      `Sampling of ${src.id}: ${String(round(j.doneTenths * j.tenthKg))} of ${String(round(j.requestedTenths * j.tenthKg))} kg taken; paused until you resume. Nothing continues meanwhile.`,
      summary(c, j),
      j.actionId,
    );
  else
    event(
      c,
      EVENTS.completion,
      `Sampling of ${src.id} ended: ${String(round(j.doneTenths * j.tenthKg))} kg taken${j.stopReason ? ` (${j.stopReason})` : ''}. Nothing is refunded; no fibre, cover or warmth is implied.`,
      summary(c, j),
      j.actionId,
    );
  return { complete: true, writes: [src.id, ...(j.output ? [j.output] : [])] };
}

function args(c: V7ActionContext) {
  const x = c.action.args,
    num = (v: unknown, lo: number, hi: number, name: string, d: number) => {
      if (v === undefined) return d;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi)
        throw refuse(
          `${name} must be a number from ${String(lo)} to ${String(hi)}`,
        );
      return v;
    };
  const quantity = num(
      x.quantity,
      0,
      PREPARE.maxKg,
      'quantity (kg)',
      PREPARE.stepKg,
    ),
    rounds = num(
      x.maxRounds,
      1,
      PREPARE.maxRounds,
      'maxRounds',
      PREPARE.maxRounds,
    );
  if (!Number.isInteger(rounds))
    throw refuse('maxRounds must be a whole number');
  return {
    target: text(x.target),
    purpose: text(x.purpose),
    quantity,
    maxRounds: rounds,
    maxEnergy: num(
      x.maxEnergy,
      0,
      PREPARE.maxEnergy,
      'maxEnergy',
      round(rounds * PREPARE.step),
    ),
  };
}
function newJob(
  c: V7ActionContext,
  mode: 'sample' | 'separate',
  src: Src,
  p: ReturnType<typeof args>,
  tenthKg: number,
  requested: number,
): Job {
  return {
    operation: ID,
    actionId: `${ID}:${c.actor.id}:${String(c.world.tick)}`,
    actor: c.actor.id,
    mode,
    status: 'paused',
    purpose: p.purpose,
    target: src.id,
    targetKind: src.kind,
    targetRevision: src.revision,
    resource: src.name,
    requestedTenths: requested,
    doneTenths: 0,
    tenthKg,
    maxEnergy: p.maxEnergy,
    maxRounds: p.maxRounds,
    steps: 0,
    paidEnergy: 0,
    output: null,
    reserved: [],
    measured: {},
    startTick: c.world.tick,
    lastTick: c.world.tick,
    position: { ...c.actor.position },
    stopReason: null,
  };
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    p = args(c);
  if (!p.target) throw refuse('Name the exact target to inspect');
  const src = resolve(c, p.target),
    v = a.vitals,
    need = round(PREPARE.inspect + PREPARE.inspectReserve);
  if (v.health <= 0) throw refuse('You are not alive');
  if (v.health < PREPARE.collapse)
    throw refuse(`Health ${two(v.health)} is below 20: the body has collapsed`);
  if (v.energy + 1e-8 < need)
    throw refuse(
      `Energy ${two(v.energy)} is below ${String(need)}: inspect costs 0.2 and keeps 10`,
    );
  const blocked = access(c, src, true);
  if (blocked) throw refuse(blocked);
  v7Spend(a, PREPARE.inspect);
  const seen = properties(w, src, false),
    value: V7Data = {
      target: src.id,
      targetKind: src.kind,
      targetRevision: src.revision,
      position: where(src, a),
      stock: src.object ? Number(src.object.data.stock ?? 0) : null,
      quantity: src.stack ? src.stack.quantity : null,
      origin: src.stack?.origin ?? null,
      ...seen,
    };
  // The record first, so the person's outcome is this operation's own description.
  openRemember(c, {
    key: `${src.id}:${ID}:look`,
    subject: src.name || src.id,
    property: 'close look for loose insulating material',
    value: v7Json(value),
    method: `own close look (${String(PREPARE.inspect)} energy)`,
    condition: `${src.id} at ${src.revision ?? 'item'}, round ${String(w.tick)}`,
    verified: false,
  });
  event(
    c,
    EVENTS.inspected,
    `Close look at ${src.id} (${src.name || 'no represented material'}): water share ${typeof seen.waterShare === 'number' ? String(seen.waterShare) : 'unresolved'} (${text(seen.moistureBand)}); hand separation ${text(seen.handSeparation)}. Nothing was touched, taken or reserved; insulating suitability stays unresolved.`,
    {
      operation: ID,
      revision: REVISION,
      actor: a.id,
      mode: 'inspect',
      target: src.id,
      targetRevision: src.revision,
      position: { ...a.position },
      purpose: p.purpose,
      paidEnergy: PREPARE.inspect,
      measured: value,
      weather: weather(w, a),
      unknown: UNKNOWN,
      sampledKg: 0,
      processedKg: 0,
      reserved: [],
      reward: 'none',
      visual: {
        component: ID,
        state: 'inspected',
        fibreShown: false,
        coverShown: false,
        warmthShown: false,
        annotation: 'suitability unresolved',
      },
    },
    src.id,
  );
  return { complete: true, writes: [] };
}

function sample(c: V7ActionContext): V7HandlerResult {
  const existing = job(c.actor);
  if (open(existing))
    throw refuse(
      `Your job ${existing.actionId} is paused: resume or cancel it first`,
    );
  const p = args(c);
  if (!p.target) throw refuse('Name the exact source or owned item to sample');
  const src = resolve(c, p.target),
    mass = unitKg(c.world, src);
  if (!(mass > 0))
    throw refuse(
      `Unresolved before extraction: no represented mass or properties convert ${src.id} into kg`,
    );
  const tenthKg = round(mass / 10),
    per = stepTenths(tenthKg),
    requested = Math.floor(p.quantity / tenthKg + 1e-9);
  if (p.quantity > 0 && per < 1)
    throw refuse(
      `Unresolved before extraction: one represented tenth of ${src.name} is ${String(tenthKg)} kg, above the 0.1 kg step bound; quantity 0 runs a contact test only`,
    );
  if (p.quantity > 0 && requested < 1)
    throw refuse(
      `quantity ${String(p.quantity)} kg is below one represented tenth (${String(tenthKg)} kg)`,
    );
  const why = body(c) ?? sampleAccess(c, src, null);
  if (why) throw refuse(why);
  if (requested > 0 && available(src) < 1)
    throw refuse(`${src.id} has no live stock to sample`);
  const j = newJob(c, 'sample', src, p, tenthKg, requested),
    limit = ceilings(j);
  if (limit) throw refuse(limit);
  if (src.stack) {
    src.stack.reservedFor = j.actionId;
    j.reserved = [src.stack.id];
  }
  return sampleStep(c, j, src);
}

function separate(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    existing = job(a);
  if (open(existing))
    throw refuse(
      `Your job ${existing.actionId} is paused: resume or cancel it first`,
    );
  const p = args(c);
  if (!p.target) throw refuse('Name the exact owned lot to separate');
  const src = resolve(c, p.target);
  if (src.kind !== 'owned' || !src.stack)
    throw refuse(`${src.id} is not your own item: sample or gather it first`);
  if (src.stack.reservedFor)
    throw refuse(`${src.id} is claimed by unfinished work`);
  const m = mechanics(src);
  if (m.kind === 'unresolved')
    throw refuse(`Unresolved before any work: ${m.why}`);
  if (m.kind === 'loose')
    throw refuse(`Nothing to separate: ${m.why}; it is used as it is`);
  if (m.kind === 'rigid') throw refuse(`No bare-hand separation: ${m.why}`);
  const mass = unitKg(w, src),
    tenthKg = round(mass / 10),
    per = stepTenths(tenthKg),
    requested = Math.min(
      Math.floor(Math.max(p.quantity, tenthKg) / tenthKg + 1e-9),
      foodTenths(src.stack.quantity),
    );
  if (per < 1)
    throw refuse(
      `One represented tenth of ${src.name} is ${String(tenthKg)} kg, above the 0.1 kg step bound`,
    );
  const why = body(c);
  if (why) throw refuse(why);
  const j = newJob(c, 'separate', src, p, tenthKg, requested),
    limit = ceilings(j);
  if (limit) throw refuse(limit);
  const take = Math.min(per, requested),
    water = unitWater(w, src),
    input = {
      massKg: round((take / 10) * mass),
      waterKg: round((take / 10) * water),
      drySolidsKg: round((take / 10) * (mass - water)),
    };
  src.stack.reservedFor = j.actionId;
  j.reserved = [src.stack.id];
  v7Spend(a, PREPARE.step);
  j.paidEnergy = PREPARE.step;
  j.steps = 1;
  j.doneTenths = take;
  j.measured = v7Json(properties(w, src, true)) as V7Data;
  // The represented material holds no separable fibre: everything stays in the intact remainder.
  const balance = {
    input,
    usable: { massKg: 0, waterKg: 0, drySolidsKg: 0 },
    intactRemainder: { ...input, item: src.stack.id },
    fragments: { massKg: 0, waterKg: 0, drySolidsKg: 0 },
    siteLoss: { massKg: 0, waterKg: 0, drySolidsKg: 0 },
    waterReleasedKg: 0,
  };
  const parts = [
    balance.usable,
    balance.intactRemainder,
    balance.fragments,
    balance.siteLoss,
  ];
  const sum = (k: 'massKg' | 'waterKg' | 'drySolidsKg') =>
    round(parts.reduce((n, x) => n + x[k], 0));
  if (
    round(sum('massKg') + balance.waterReleasedKg) !== input.massKg ||
    round(sum('waterKg') + balance.waterReleasedKg) !== input.waterKg ||
    sum('drySolidsKg') !== input.drySolidsKg
  )
    throw new Error('Separation must balance mass and water.');
  close(c, j, 'failed', 'no represented fibre structure separated by hand');
  openRemember(c, {
    key: `${src.id}:${ID}:separation`,
    subject: src.name,
    property: 'bare-hand separation into loose fibre',
    value: v7Json({ outcome: 'failed', basis: m.why, balance }),
    method: `own bounded hand separation (${String(PREPARE.step)} energy)`,
    condition: `${src.id}, round ${String(w.tick)}`,
    verified: false,
  });
  event(
    c,
    EVENTS.separation,
    `Bare-hand loosening, stripping and teasing of ${String(input.massKg)} kg of ${src.id} for one round: no loose fibre separated (${m.why}). The lot stays intact; nothing was relabelled.`,
    {
      ...summary(c, j),
      measured: j.measured,
      weather: weather(w, a),
      attemptedWork: 'one round of bare-hand loosening, stripping and teasing',
      balance,
      unknown: UNKNOWN,
      outcome: 'failed',
    },
    src.stack.id,
  );
  event(
    c,
    EVENTS.failure,
    `Preparation of ${src.id} failed: no usable loose fibre. ${String(PREPARE.step)} energy stays spent; nothing is refunded.`,
    summary(c, j),
    j.actionId,
  );
  return { complete: true, writes: [src.stack.id] };
}

function resume(c: V7ActionContext): V7HandlerResult {
  const j = job(c.actor);
  if (!open(j)) throw refuse('No paused job of yours to resume');
  let src: Src;
  try {
    src = resolve(c, j.target);
  } catch {
    close(c, j, 'stopped', `${j.target} is gone`);
    event(
      c,
      EVENTS.stopped,
      `Stopped: ${j.target} is gone. Taken material stays yours; nothing is refunded.`,
      summary(c, j),
      j.actionId,
    );
    return { complete: true, writes: [] };
  }
  if (
    src.revision !== j.targetRevision ||
    src.name !== j.resource ||
    (j.targetKind === 'owned' && src.kind !== 'owned')
  ) {
    close(c, j, 'stopped', `${j.target} changed or is no longer yours`);
    event(
      c,
      EVENTS.stopped,
      `Stopped: ${j.target} changed or is no longer yours. Nothing is refunded.`,
      summary(c, j),
      j.actionId,
    );
    return { complete: true, writes: [] };
  }
  const why = body(c) ?? sampleAccess(c, src, j) ?? ceilings(j);
  if (why) throw refuse(why);
  if (available(src) < 1) throw refuse(`${src.id} has no live stock left`);
  return sampleStep(c, j, src);
}

function cancel(c: V7ActionContext): V7HandlerResult {
  const j = job(c.actor);
  if (!open(j)) throw refuse('No paused job of yours to cancel');
  close(c, j, 'cancelled', 'cancelled by you');
  event(
    c,
    EVENTS.cancelled,
    `Cancelled ${j.actionId}: unworked material is released; taken material stays yours. Nothing is refunded.`,
    summary(c, j),
    j.actionId,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'inspect') return inspect(c);
  if (mode === 'sample') return sample(c);
  if (mode === 'separate') return separate(c);
  if (mode === 'resume') return resume(c);
  if (mode === 'cancel') return cancel(c);
  throw refuse(`mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_INSULATION_PREPARATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Inspect and prepare loose insulating material by hand: a close look, a bounded contact test that may take at most 0.1 kg under gather checks or from your own item, and a bounded bare-hand separation step. Fibre structure that the world does not represent stays unresolved; nothing is relabelled, dried, warmed or rewarded.',
  reuse: {
    experiment:
      'gather of foundation-forest@1 (reach, resource and live stock checks, the stock debit and depletion, restated); place-thermal-insulation@1 (layerUnsuitable acceptance, layerBand moisture bands, LAYER bulk densities, unchanged); separate-accessible-bark@1 (work-record pattern); examine-material-by-hand@1 (next body update preview); controlled-exertion@1 (temperature-7 line)',
    source:
      'long-ex27-insulation-physics.ts (LAYER, layerBand, layerUnsuitable); long-ex27-hand-examination.ts (handExaminationPreview); long-ex27-cold-response-physics.ts (COLD_RESPONSE); long-ex27-local-scan.ts (LOCAL_SCAN); long-ex21-small-combustion-physics.ts (smallFireComposition); material-lots.ts (materialPortion); forest-food-accounting.ts (foodTenths, foodSetQuantity); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestEvent, forestClimate); continuous-geometry.ts (v7Reach, v7Visible, v7Distance)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the material report, the contact test, the bounded extraction, the separation balance and the job record.',
  },
  abilities: [
    {
      id: ID,
      name: 'Inspect and prepare loose insulating material',
      function:
        'Look closely at one reachable source or item for loose insulating material, test it by hand and take at most 0.1 kg a step, or try one bare-hand separation step on your own lot; resume or cancel a paused job. Never moves you.',
      equivalence: 'material:loose-insulation:hand-preparation:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          target: { type: 'string' },
          quantity: { type: 'number', minimum: 0, maximum: PREPARE.maxKg },
          purpose: { type: 'string' },
          maxEnergy: { type: 'number', minimum: 0, maximum: PREPARE.maxEnergy },
          maxRounds: {
            type: 'integer',
            minimum: 1,
            maximum: PREPARE.maxRounds,
          },
        }),
        required: ['mode'],
      },
      references: { target: 'optional-exact-visible' },
      prerequisites: [],
      learning: 1,
      costs:
        "Study 1 round. Every mode takes 1 round. inspect: 0.2 energy; needs life, health 20+, energy 10.2+, the target in arm's reach, clear sight and light above 0.1; a distant sighting is only a lead. sample and separate steps: 0.5 energy each, keeping 11 energy, health 20+, body 7+ and a next body update at 7+ and health 20+. quantity is kg (sample: total, 0 = contact only; at most 0.1 kg a step, whole represented tenths); maxEnergy and maxRounds cap a job. sample needs your own item or a live source in reach under gather checks. separate needs your own lot. Refusals cost nothing; failed work stays paid.",
      effects:
        'inspect reports represented facts: material, unit mass, kg per tenth, water share and band, dry solids, hand separation class and whether place-thermal-insulation@1 checks pass; unknowns stay unresolved. sample adds touch (hardness, flexibility) and moves the exact taken mass with its origin and water from source to your lot, source debited at once. separate balances input against usable, intact remainder, fragments, site loss and water released. Vines, bark and wood carry no represented fibre structure: separation fails and nothing is relabelled. Dry grass and moss are already loose. No drying, heat, shelter, tested insulation or reward. A paused job waits for resume; cancel and death release reserved items; nothing is refunded.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.completion,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Each step is paid once in its round. A sample job keeps its target, revision, measured properties, taken quantity, paid energy, steps and output and pauses between steps; resume rechecks source, ownership, reach, weather, body and ceilings without charging past work.',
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
    const j = job(a);
    if (!open(j)) return;
    release(w, j);
    j.status = 'stopped';
    j.stopReason = 'ended by death';
    j.lastTick = w.tick;
    save(a, j);
    forestEvent(
      w,
      EVENTS.stopped,
      'Stopped by death: reserved items are released and stay where they are under ordinary item rules. Nothing is refunded.',
      a.position,
      a.id,
      {
        operation: ID,
        actionId: j.actionId,
        actor: a.id,
        status: 'stopped',
        cause: 'death',
        reward: 'none',
      },
      j.actionId,
    );
    const e = w.events.at(-1);
    if (e?.type === EVENTS.stopped) e.interface = ID;
  },
};

export { ID as PREPARE_ID, REVISION as PREPARE_REVISION };
