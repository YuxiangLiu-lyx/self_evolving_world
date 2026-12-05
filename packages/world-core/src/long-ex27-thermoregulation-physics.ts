import type { V7Actor, V7Data, V7Vital, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { v7Interior } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import {
  EXERTION,
  EXERTION_REVISION,
  EXERTION_UNIT,
} from './long-ex27-exertion-physics.js';
import { WARMING } from './long-ex27-fire-physics.js';

/** ex27: reserve-powered involuntary thermoregulation. The constants, the person's record and the
 * per-round controller. The controller is an ongoing body process of a person who has learned this
 * ability: forestPhysiology calls it once per advancing round after the ordinary body update and
 * the earlier ex27 hooks. It does nothing unless this revision is installed and the person has
 * learned the ability; it is never a submitted command.
 *
 * The energy-to-heat mapping is EXERTION.heatPerEnergy (0.35 / 3, about 0.1167 degrees per
 * energy). It was verified as general before reuse: controlled-exertion@1 multiplies the energy
 * spent by it with no efficiency factor, because movement in place does no outside work and all
 * spent energy stays in the body as heat; its loss to the surroundings is the ordinary exchange of
 * later rounds, not a second term. The rate is therefore the energy equivalent of one degree of
 * this world's body-temperature scale, the inverse of the body's heat capacity (60/7, about 8.571
 * energy per degree), and nothing in it belongs to movement. Involuntary heat production also does
 * no outside work, so the same relation applies with an efficiency of 1 and no in-round loss. */
export const THERMO_ID = 'reserve-thermoregulation';
export const THERMO_REVISION = `${THERMO_ID}@1`;
/** The person's record: controller state, the last step and the running totals. */
export const THERMO_STATE = `long:work:${THERMO_ID}`;
export const THERMO = {
  /** Verified general mapping (see above): degrees per energy unit released in the body. */
  heatPerEnergy: EXERTION.heatPerEnergy,
  /** The body heat capacity it implies, energy units per degree. */
  bodyHeatCapacity: 1 / EXERTION.heatPerEnergy,
  /** All of the debited energy is released as heat in the body; no outside work is done. */
  efficiency: 1,
  /** World Agent specification: at most 0.5 additional energy a round. */
  maxDebit: 0.5,
  /** The controller's ceiling: forestPhysiology's cold-damage line. */
  ceiling: EXERTION.cold,
  /** Health below 20: the body has collapsed (tend-small-warming-fire@1). */
  collapse: WARMING.collapse,
  /** Reserves kept after every scheduled cost and the step itself. */
  energyFloor: EXERTION.reserve,
  satietyFloor: 10,
  resolution: EXERTION.resolution,
} as const;
const P = THERMO;
export const THERMO_EVENTS = {
  step: 'thermoregulation-step',
  requested: 'thermoregulation-status-requested',
  status: 'thermoregulation-status',
  refused: 'thermoregulation-refused',
} as const;
export type ThermoState =
  'inactive' | 'active' | 'limited' | 'blocked' | 'stopped';

export interface ThermoBody extends V7Data {
  temperature: number;
  energy: number;
  satiety: number;
  health: number;
}
/** One round's evaluation of the controller, committed or not. */
export interface ThermoStep extends V7Data {
  tick: number;
  controller: string;
  eligibility: string;
  mechanism: string;
  state: ThermoState;
  pre: ThermoBody;
  counterfactual: ThermoBody;
  post: ThermoBody;
  restRecovered: number;
  hungerDebit: number;
  reserveDebit: number;
  generatedHeat: number;
  clipped: boolean;
  netChange: number;
  ordinaryChange: number;
  result: string;
  stopReason: string | null;
}
export interface ThermoRecord extends V7Data {
  operation: string;
  actor: string;
  controller: string;
  state: ThermoState;
  lastTick: number;
  lastStep: ThermoStep | null;
  steps: number;
  totalDebit: number;
  totalHeat: number;
  statusTick: number | null;
  statusId: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
const body = (v: V7Vital): ThermoBody => ({
  temperature: round(v.temperature),
  energy: round(v.energy),
  satiety: round(v.satiety),
  health: round(v.health),
});

export function thermoRecord(a: V7Actor): ThermoRecord | null {
  const raw = a.extensionState[THERMO_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === THERMO_ID
    ? (raw as ThermoRecord)
    : null;
}
export function thermoRecordFor(a: V7Actor): ThermoRecord {
  const r = thermoRecord(a) ?? {
    operation: THERMO_ID,
    actor: a.id,
    controller: THERMO_REVISION,
    state: 'inactive',
    lastTick: -1,
    lastStep: null,
    steps: 0,
    totalDebit: 0,
    totalHeat: 0,
    statusTick: null,
    statusId: null,
  };
  a.extensionState[THERMO_STATE] = r;
  return r;
}
/** The controller runs only for a person who has learned it, where this revision is installed. */
export const thermoRuns = (w: V7World, a: V7Actor): boolean =>
  w.revisions.includes(THERMO_REVISION) && a.mastered.includes(THERMO_ID);

/** Energy restored by rest this round (forest.rest's rested event); it never counts toward the
 * reserve check of the same round. */
export function restedThisRound(w: V7World, a: V7Actor): number {
  return round(
    w.events
      .filter((e) => e.actor === a.id && e.type === 'rested')
      .reduce((sum, e) => sum + Math.max(0, Number(e.data.recovered ?? 0)), 0),
  );
}

/** Sources read, with revisions; references only. */
function sources(w: V7World, a: V7Actor): V7Data[] {
  const enclosure = w.objects.find(
    (o) => v7Interior(a.position, o.spatial) && o.data.insulation !== undefined,
  );
  return [
    { id: a.id, kind: 'body', revision: `vitals at round ${String(w.tick)}` },
    {
      id: 'foundation-forest@1',
      kind: 'ordinary body update (air, enclosure, insulation, contact, fire, hunger, injury)',
      revision: 'foundation-forest@1',
    },
    {
      id: EXERTION_REVISION,
      kind: 'energy-to-heat mapping, reused; its effort and refusal below 7 unchanged',
      revision: EXERTION_REVISION,
      heatPerEnergy: round(P.heatPerEnergy),
    },
    ...(enclosure
      ? [
          {
            id: enclosure.id,
            kind: `enclosure now holding your body (${enclosure.kind})`,
            revision: enclosure.revision,
          },
        ]
      : []),
  ];
}

/** Event metadata with the reusable visual description; it confers nothing. */
export function thermoMeta(w: V7World, a: V7Actor, s: ThermoStep): V7Data {
  const contribution = s.generatedHeat > 0;
  return {
    operation: THERMO_ID,
    actor: a.id,
    tick: s.tick,
    controller: s.controller,
    sources: sources(w, a),
    step: s,
    modelled: {
      label:
        "modelled: the controller's contribution from the debit and the mapping",
      reserveDebit: s.reserveDebit,
      thermogenicDelta: s.generatedHeat,
      heatPerEnergy: round(P.heatPerEnergy),
      bodyHeatCapacity: round(P.bodyHeatCapacity),
      efficiency: P.efficiency,
      modelledLoss: 0,
    },
    observed: {
      label: 'observed: your body at the round start and now',
      before: s.pre.temperature,
      after: s.post.temperature,
      netChange: s.netChange,
      result: s.result,
    },
    unit: EXERTION_UNIT,
    reward: 'none',
    visual: {
      component: 'body-thermal-state',
      state: s.state,
      measuredTemperature: s.post.temperature,
      thermogenicDelta: s.generatedHeat,
      reserveDebit: s.reserveDebit,
      contribution: contribution ? 'committed warming contribution' : 'none',
      trend:
        s.netChange > P.resolution
          ? 'net warming'
          : s.netChange < -P.resolution
            ? 'cooling'
            : 'no resolved change',
      animate: false,
    },
  };
}
export function thermoEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
): void {
  forestEvent(w, type, description, a.position, a.id, data, a.id);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = THERMO_ID;
}

const describe = (s: ThermoStep): string => {
  const tail = `Body ${fixed(s.pre.temperature)} at the round start, ${fixed(s.counterfactual.temperature)} after the ordinary update, ${fixed(s.post.temperature)} now: net ${signed(s.netChange)}, ${s.result}.`;
  if (s.state === 'active' || s.state === 'limited')
    return `Involuntary thermoregulation: ${fixed(s.reserveDebit)} energy of your reserve released as ${signed(s.generatedHeat)} body heat (modelled, ${P.heatPerEnergy.toFixed(4)} per energy${s.clipped ? ', limited at 7' : ''}). ${tail} Energy ${fixed(s.counterfactual.energy)} to ${fixed(s.post.energy)}; satiety not debited by it. No movement.`;
  return `Involuntary thermoregulation ${s.state}: ${s.stopReason ?? ''}. No energy debited and no heat added. ${tail}`;
};

const result = (s: { netChange: number; generatedHeat: number }) =>
  s.netChange > P.resolution
    ? s.generatedHeat > 0
      ? 'net warming'
      : 'net warming from the ordinary update alone'
    : s.netChange < -P.resolution
      ? s.generatedHeat > 0
        ? 'reduced cooling, still cooling'
        : 'cooling'
      : 'no resolved change';

/** Settles a pending status request with this round's evaluation; it never changes the step. */
function settleStatus(w: V7World, a: V7Actor, r: ThermoRecord, s: ThermoStep) {
  if (r.statusTick !== w.tick) return;
  const id = r.statusId;
  r.statusTick = null;
  r.statusId = null;
  thermoEvent(
    w,
    a,
    THERMO_EVENTS.status,
    `Status (no energy): controller ${s.state}; eligibility ${s.eligibility}. Debit ${fixed(s.reserveDebit)}, heat ${signed(s.generatedHeat)}. Body ${fixed(s.pre.temperature)} to ${fixed(s.counterfactual.temperature)} by the ordinary update, ${fixed(s.post.temperature)} now (net ${signed(s.netChange)}, ${s.result}).${s.stopReason ? ` Stop reason: ${s.stopReason}.` : ''} The request did not change the controller.`,
    {
      ...thermoMeta(w, a, s),
      statusId: id,
      totals: { steps: r.steps, debit: r.totalDebit, heat: r.totalHeat },
      paid: { energy: 0, rounds: 1 },
    },
  );
}

/** The first reason no step may be committed now, or null. Fresh state, read just before commit;
 * this round's rest recovery is excluded from the energy check. */
export function blocked(
  v: V7Vital,
  rested: number,
  debit: number,
): string | null {
  if (v.health < P.collapse)
    return `health ${fixed(v.health)} is below 20: the body has collapsed`;
  if (round(v.energy - rested - debit) < P.energyFloor)
    return `energy ${fixed(v.energy)}${rested > 0 ? ` (${fixed(rested)} from rest this round not counted)` : ''} would fall below the 10-energy floor`;
  if (v.satiety < P.satietyFloor)
    return `satiety ${fixed(v.satiety)} after this round's hunger is below the 10-satiety floor`;
  return null;
}

/** The per-round controller: one atomic step after the ordinary body update. before is the body
 * at the start of that update. Returns nothing; commits at most once per round. */
export function thermoregulationAfterPhysiology(
  w: V7World,
  a: V7Actor,
  before: V7Vital,
): void {
  if (!thermoRuns(w, a)) return;
  // Death ends it with no heat or refund (onDeath records the stop).
  if (a.vitals.health <= 0) return;
  // The study round itself grants no heat.
  if (
    w.events.some(
      (e) =>
        e.actor === a.id &&
        e.type === 'mastered' &&
        e.data.ability === THERMO_ID,
    )
  )
    return;
  const r = thermoRecordFor(a);
  if (r.lastTick === w.tick) return;
  r.lastTick = w.tick;
  const pre = body(before),
    counterfactual = body(a.vitals),
    rested = restedThisRound(w, a),
    hungerDebit = round(w.config.hunger * w.config.dt),
    t = a.vitals.temperature,
    full = round(P.maxDebit * P.heatPerEnergy),
    room = round(Math.max(0, P.ceiling - t)),
    clipped = full > room,
    heat = round(Math.min(full, room)),
    debit = clipped ? round(heat / P.heatPerEnergy) : P.maxDebit,
    previous = r.state;
  const need = t < P.ceiling;
  const why = need ? blocked(a.vitals, rested, debit) : null;
  const commit = need && !why && heat > 0;
  let state: ThermoState, stopReason: string | null, eligibility: string;
  if (!need) {
    state = ['active', 'limited', 'blocked'].includes(previous)
      ? 'stopped'
      : 'inactive';
    eligibility = 'not needed: body at or above 7 after the ordinary update';
    stopReason =
      state === 'stopped'
        ? 'your body is at or above 7 after the ordinary update'
        : null;
  } else if (!commit) {
    state = 'blocked';
    eligibility = 'below 7, blocked by a safety check';
    stopReason = why ?? 'no heat would be added';
  } else {
    state = clipped || debit < P.maxDebit ? 'limited' : 'active';
    eligibility =
      'eligible: alive, below 7, health 20+, reserves above their floors';
    stopReason = clipped ? 'the controller reached its ceiling of 7' : null;
  }
  if (commit) {
    // One atomic transaction: debit, conversion and heat together, once this round.
    a.vitals.energy = round(a.vitals.energy - debit);
    a.vitals.temperature = round(t + heat);
  }
  const post = body(a.vitals),
    netChange = round(post.temperature - pre.temperature);
  const s: ThermoStep = {
    tick: w.tick,
    controller: THERMO_REVISION,
    eligibility,
    mechanism: 'implemented: reserve energy released as body heat',
    state,
    pre,
    counterfactual,
    post,
    restRecovered: rested,
    hungerDebit,
    reserveDebit: commit ? debit : 0,
    generatedHeat: commit ? heat : 0,
    clipped: commit && clipped,
    netChange,
    ordinaryChange: round(counterfactual.temperature - pre.temperature),
    result: '',
    stopReason,
  };
  s.result = result(s);
  r.state = state === 'stopped' ? 'inactive' : state;
  r.lastStep = s;
  if (commit) {
    r.steps += 1;
    r.totalDebit = round(r.totalDebit + debit);
    r.totalHeat = round(r.totalHeat + heat);
  }
  if (state !== 'inactive')
    thermoEvent(w, a, THERMO_EVENTS.step, describe(s), thermoMeta(w, a, s));
  settleStatus(w, a, r, s);
}

/** Death ends the controller at once: no heat, no refund; committed steps stay. */
export function thermoregulationDeath(w: V7World, a: V7Actor): void {
  if (!a.mastered.includes(THERMO_ID)) return;
  const r = thermoRecordFor(a),
    climate = forestClimate(w, a.position),
    now = body(a.vitals);
  const s: ThermoStep = {
    tick: w.tick,
    controller: THERMO_REVISION,
    eligibility: 'not alive',
    mechanism: 'ended by death',
    state: 'stopped',
    pre: now,
    counterfactual: now,
    post: now,
    restRecovered: 0,
    hungerDebit: 0,
    reserveDebit: 0,
    generatedHeat: 0,
    clipped: false,
    netChange: 0,
    ordinaryChange: 0,
    result: 'no resolved change',
    stopReason: `death (air ${fixed(climate.temperature)})`,
  };
  r.state = 'stopped';
  r.lastTick = w.tick;
  r.lastStep = s;
  r.statusTick = null;
  r.statusId = null;
  thermoEvent(
    w,
    a,
    THERMO_EVENTS.step,
    'Involuntary thermoregulation stopped by death: no heat and no refund; earlier steps stay.',
    thermoMeta(w, a, s),
  );
}
