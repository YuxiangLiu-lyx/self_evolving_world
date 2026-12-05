import type { V7Actor, V7Data, V7Vital, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { EXERTION, EXERTION_UNIT } from './long-ex27-exertion-physics.js';
import {
  THERMO,
  THERMO_ID,
  THERMO_REVISION,
  blocked as thermoBlocked,
  restedThisRound,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: bounded reserve-heat control. Explicit, checked, one-round manual use of the existing
 * reserve conversion of reserve-thermoregulation@1 while the body is still at or above 7. The
 * constants, the activation gate, the shared per-round reserve-heat ledger, the person's record,
 * the finding record and the single gated physiology hook.
 *
 * Activation gate (inspected): the automatic controller's conditions are (1) installed and
 * learned, (2) alive, (3) once a round, (4) the body below 7 after the ordinary update, which is
 * also its ceiling, (5) health 20+, (6) energy 10+ after the debit with this round's rest not
 * counted and (7) satiety 10+ after hunger. (4) is the cold-damage line of forestPhysiology: it
 * says when involuntary heat is needed, not what the conversion needs; the conversion is
 * debit x 0.35/3 with efficiency 1 and has no temperature term. (5)-(7) are the physiological
 * prerequisites; a manual round keeps all of them (the automatic check runs unchanged, with
 * stricter manual floors) and keeps (1)-(3) through the shared ledger. Manual use from 7 up to a
 * goal is therefore supported without bypassing a prerequisite; it is unsupported where the
 * source revision is missing or the person has not learned the mechanism.
 *
 * Ledger: only one reserve-heat producer commits per person per round. The automatic entry is the
 * automatic controller's own record (its last step this round with a debit); the manual entry is
 * this record. forestPhysiology runs the automatic step first and this hook after it, so a manual
 * round never stacks on an automatic step and never suppresses it. */
export const HEAT_CONTROL_ID = 'bounded-reserve-heat-control';
export const HEAT_CONTROL_REVISION = `${HEAT_CONTROL_ID}@1`;
export const HEAT_CONTROL_STATE = `long:work:${HEAT_CONTROL_ID}`;
export const HEAT_CONTROL = {
  /** probe's observation effort (open-foundation.ts). */
  observe: 0.2,
  /** Energy kept after any payment; the selectable floor starts here. */
  reserve: 15,
  health: THERMO.collapse,
  satiety: THERMO.satietyFloor,
  /** The source's per-round output ceiling and conversion, unchanged. */
  maxDebit: THERMO.maxDebit,
  heatPerEnergy: THERMO.heatPerEnergy,
  efficiency: THERMO.efficiency,
  /** The highest goal of this version (the minimal initial trial). */
  maxGoal: 9,
  /** The requested energy is an upper spending bound only. */
  maxRequest: 3,
  cold: EXERTION.cold,
  hot: EXERTION.hot,
  resolution: EXERTION.resolution,
  /** Verified-result award: at most this, once per distinct result. */
  award: 0.04,
  window: 80,
} as const;
const P = HEAT_CONTROL;
export const HEAT_CONTROL_EVENTS = {
  assessment: 'reserve-heat-assessment',
  pending: 'reserve-heat-trial-pending',
  trial: 'reserve-heat-trial',
  refused: 'reserve-heat-refused',
  stop: 'reserve-heat-stop',
  verified: 'reserve-heat-verified',
} as const;
/** The display states of the events. */
export type HeatControlState =
  | 'pending'
  | 'unsupported'
  | 'refused'
  | 'active'
  | 'reduced-cooling'
  | 'warming'
  | 'completed'
  | 'interrupted';
/** The reused source, recorded in every event. */
export const HEAT_CONTROL_SOURCE = {
  id: THERMO_ID,
  revision: THERMO_REVISION,
  handler: `long.${THERMO_ID}`,
  equivalence: 'body:involuntary-thermoregulation:reserve-powered:1',
  conversion:
    'THERMO.heatPerEnergy (0.35/3 per energy, efficiency 1), THERMO.maxDebit 0.5, v7RoundNumber 1e-8, its blocked() check and restedThisRound, unchanged',
} as const;

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** What each automatic condition represents and how a manual round keeps it. */
export const HEAT_CONTROL_GATE: V7Data[] = [
  {
    condition: 'body below 7 after the ordinary update (also the ceiling)',
    represents:
      'when involuntary heat is needed: the cold-damage line, not a term of the conversion',
    manual:
      'replaced by an explicit goal of at most 9; the ordinary body must be 7 or more and below it',
  },
  {
    condition: 'health 20+',
    represents: 'the collapse line',
    manual: 'kept, before and after the ordinary update',
  },
  {
    condition: 'energy 10+ after the debit, rest this round not counted',
    represents: 'the energy reserve',
    manual: 'kept unchanged, plus a floor of at least 15',
  },
  {
    condition: 'satiety 10+ after hunger',
    represents: 'the satiety reserve',
    manual: 'kept',
  },
  {
    condition: 'alive, learned, once a round',
    represents: 'the mechanism exists and runs once',
    manual: 'kept; one producer a round through the shared ledger',
  },
];

export interface ReserveHeatGate extends V7Data {
  supported: boolean;
  unsupported: string | null;
  activation: string;
}
/** The checked manual activation gate for a person. */
export function reserveHeatGate(w: V7World, a: V7Actor): ReserveHeatGate {
  const unsupported = !w.revisions.includes(THERMO_REVISION)
    ? `${THERMO_REVISION} is not installed here`
    : !a.mastered.includes(THERMO_ID)
      ? 'you have not learned reserve-thermoregulation, so your body has no reserve conversion to control'
      : null;
  return {
    source: { ...HEAT_CONTROL_SOURCE },
    supported: unsupported === null,
    unsupported,
    activation: unsupported
      ? 'unavailable'
      : `supported from an ordinary body of 7 up to a goal of at most ${String(P.maxGoal)}`,
    conditions: HEAT_CONTROL_GATE,
    conversion: {
      heatPerEnergy: round(P.heatPerEnergy),
      efficiency: P.efficiency,
      maxDebit: P.maxDebit,
      temperatureTerm: 'none',
      rounding: '1e-8',
    },
  };
}

/** One committed reserve-heat step of a person this round. */
export interface ReserveHeatEntry extends V7Data {
  producer: string;
  tick: number;
  debit: number;
  heat: number;
}
export interface HeatControlRecord extends V7Data {
  operation: string;
  actor: string;
  actionId: string;
  status: 'pending' | 'completed' | 'interrupted';
  tick: number;
  goal: number;
  request: number;
  floor: number;
  pre: { body: number; energy: number; satiety: number; health: number };
  preview: V7Data;
  committedTick: number | null;
  debit: number;
  heat: number;
  stopReason: string | null;
  trials: number;
  totalDebit: number;
  totalHeat: number;
  /** Verified results by key, with the round first recorded. */
  findings: Record<string, number>;
}
export function heatControlRecord(a: V7Actor): HeatControlRecord | null {
  const raw = a.extensionState[HEAT_CONTROL_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === HEAT_CONTROL_ID
    ? (raw as HeatControlRecord)
    : null;
}

/** The shared per-person, per-round reserve-heat ledger: the automatic controller's own record
 * and this record, read for the current round. */
export function reserveHeatLedger(w: V7World, a: V7Actor): ReserveHeatEntry[] {
  const step = thermoRecord(a)?.lastStep,
    manual = heatControlRecord(a);
  return [
    ...(step && step.tick === w.tick && step.reserveDebit > 0
      ? [
          {
            producer: THERMO_REVISION,
            tick: w.tick,
            debit: step.reserveDebit,
            heat: step.generatedHeat,
          },
        ]
      : []),
    ...(manual && manual.committedTick === w.tick
      ? [
          {
            producer: HEAT_CONTROL_REVISION,
            tick: w.tick,
            debit: manual.debit,
            heat: manual.heat,
          },
        ]
      : []),
  ];
}

/** The debit and heat of a manual round from the ordinary body, with the source's precision:
 * bounded by the request, 0.5, the energy above the floor and the goal. */
export function reserveHeatPlan(
  ordinary: number,
  energy: number,
  goal: number,
  request: number,
  floor: number,
): { debit: number; heat: number; bound: string } {
  const bounds: [string, number][] = [
    ['request', request],
    ['output ceiling 0.5', P.maxDebit],
    ['energy floor', energy - floor],
    ['goal', (goal - ordinary) / P.heatPerEnergy],
  ];
  const [bound, raw] = bounds.reduce((m, b) => (b[1] < m[1] ? b : m));
  const debit = round(Math.max(0, raw));
  const heat = round(
    Math.max(
      0,
      Math.min(debit * P.heatPerEnergy, goal - ordinary, P.hot - ordinary),
    ),
  );
  return { debit, heat, bound };
}

/** Event metadata with the reusable visual description. The heat indicator shows only for a
 * committed positive heat step, sized by the actual heat, for that round only. */
export function heatControlEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  state: HeatControlState,
  data: V7Data,
  heat = 0,
): void {
  forestEvent(
    w,
    type,
    description,
    a.position,
    a.id,
    {
      operation: HEAT_CONTROL_ID,
      revision: HEAT_CONTROL_REVISION,
      actor: a.id,
      tick: w.tick,
      source: { ...HEAT_CONTROL_SOURCE },
      unit: EXERTION_UNIT,
      reward: 'none',
      ...data,
      state,
      visual: {
        component: 'body-thermal-state',
        state,
        heatIndicator: heat > 0 ? { heat, rounds: 1 } : null,
        netWarmingShown: state === 'warming',
        persistent: false,
      },
    },
    a.id,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = HEAT_CONTROL_ID;
}

/** Records a completed measurement's result and, only the first time this person establishes it,
 * emits the evidence of the bounded award. Repeats of a recorded result earn nothing. */
export function heatControlFinding(
  w: V7World,
  a: V7Actor,
  r: HeatControlRecord,
  key: string,
  evidence: string | undefined,
): void {
  if (r.findings[key] !== undefined) return;
  r.findings[key] = w.tick;
  heatControlEvent(
    w,
    a,
    HEAT_CONTROL_EVENTS.verified,
    `New verified personal result: ${key}. At most ${String(P.award)} satisfaction, falling 0.002 a round; a repeat of it earns nothing.`,
    'completed',
    { finding: key, evidence: evidence ?? null, newFinding: true },
  );
}

const body = (v: V7Vital) => ({
  body: round(v.temperature),
  energy: round(v.energy),
  satiety: round(v.satiety),
  health: round(v.health),
});

/** The measured class of a committed round, at the 0.001 resolution. */
function classify(net: number, heat: number): HeatControlState {
  return net > P.resolution
    ? 'warming'
    : net < -P.resolution && heat > P.resolution
      ? 'reduced-cooling'
      : 'completed';
}

/** After the ordinary update and the automatic step: recheck, then commit the debit and heat of
 * a pending manual round together once, or end it with nothing spent. Damage already applied this
 * round stays. Nothing unless this revision is installed and a round of it is pending now. */
export function reserveHeatAfterPhysiology(
  w: V7World,
  a: V7Actor,
  before: V7Vital,
): void {
  if (!w.revisions.includes(HEAT_CONTROL_REVISION)) return;
  const r = heatControlRecord(a);
  if (r?.status !== 'pending' || r.tick !== w.tick) return;
  const v = a.vitals,
    auto = reserveHeatLedger(w, a).find((e) => e.producer === THERMO_REVISION),
    step = thermoRecord(a)?.lastStep,
    ordinary =
      step && step.tick === w.tick
        ? step.counterfactual.temperature
        : round(v.temperature),
    rested = restedThisRound(w, a),
    plan = reserveHeatPlan(
      ordinary,
      v.energy - rested,
      r.goal,
      r.request,
      r.floor,
    ),
    automaticCheck = thermoBlocked(v, rested, plan.debit);
  const failed = [
    ...(v.health <= 0 ? ['death'] : []),
    ...(v.health < before.health - 1e-9
      ? [
          `injury this round (health ${fixed(before.health)} to ${fixed(v.health)})`,
        ]
      : []),
    ...(v.health < P.health ? ['health below 20'] : []),
    ...(auto
      ? ['the automatic controller committed reserve heat this round']
      : []),
    ...(ordinary < P.cold ? ['ordinary body below 7'] : []),
    ...(ordinary >= r.goal ? ['ordinary body at or above the goal'] : []),
    ...(v.satiety < P.satiety ? ['satiety below 10 after hunger'] : []),
    ...(plan.debit <= 0 || plan.heat <= 0
      ? [`reserve insufficient: no energy above the ${String(r.floor)} floor`]
      : []),
    ...(automaticCheck ? [`automatic safety check: ${automaticCheck}`] : []),
  ];
  const pre = r.pre;
  if (failed.length) {
    r.status = 'interrupted';
    r.stopReason = failed.join('; ');
    const now = body(v);
    heatControlEvent(
      w,
      a,
      HEAT_CONTROL_EVENTS.trial,
      `Reserve-heat trial interrupted after the ordinary update: ${r.stopReason}. No energy debited and no heat added; nothing to refund.${auto ? ` Automatic reserve heat ${signed(auto.heat)} is the controller's own.` : ''}`,
      'interrupted',
      {
        actionId: r.actionId,
        mode: 'trial',
        goal: r.goal,
        outcome: 'interrupted',
        stopReason: r.stopReason,
        failedChecks: failed,
        states: ['interrupted'],
        measurement: {
          before: pre.body,
          ordinary,
          automaticHeat: auto?.heat ?? 0,
          debit: 0,
          heat: 0,
          after: now.body,
          healthChange: round(now.health - pre.health),
        },
      },
    );
    return;
  }
  // One atomic transaction: the debit and its heat together, once this round.
  v.energy = round(v.energy - plan.debit);
  v.temperature = round(v.temperature + plan.heat);
  r.committedTick = w.tick;
  r.debit = plan.debit;
  r.heat = plan.heat;
  r.trials += 1;
  r.totalDebit = round(r.totalDebit + plan.debit);
  r.totalHeat = round(r.totalHeat + plan.heat);
  const now = body(v),
    net = round(now.body - pre.body),
    state = classify(net, plan.heat),
    stopReason =
      now.body >= r.goal - 1e-8
        ? 'goal reached'
        : plan.bound === 'energy floor'
          ? 'reserve floor reached'
          : 'the one round ended';
  r.status = 'completed';
  r.stopReason = stopReason;
  const climate = forestClimate(w, a.position),
    hunger = round(pre.satiety - now.satiety),
    healthChange = round(now.health - pre.health);
  const measurement: V7Data = {
    label:
      'observed before and after; the ordinary value is model-derived: the same round without the manual heat, not a second observed world',
    before: pre.body,
    ordinary,
    ordinaryChange: round(ordinary - pre.body),
    automaticHeat: 0,
    debit: plan.debit,
    heat: plan.heat,
    heatPerEnergy: round(P.heatPerEnergy),
    bound: plan.bound,
    after: now.body,
    netChange: net,
    versusOrdinary: round(now.body - ordinary),
    hunger,
    energyChange: round(now.energy - pre.energy),
    healthChange,
    post: now,
    air: climate.temperature,
    rounding: 'v7RoundNumber 1e-8, as the automatic step',
  };
  heatControlEvent(
    w,
    a,
    HEAT_CONTROL_EVENTS.trial,
    `Reserve-heat trial: ${fixed(plan.debit)} energy of your reserve released as ${signed(plan.heat)} body heat (0.1167 per energy, bound: ${plan.bound}). Body ${fixed(pre.body)} at the round start, ${fixed(ordinary)} after the ordinary update (model-derived without this heat), ${fixed(now.body)} now: net ${signed(net)}, ${state === 'completed' ? 'no net warming' : state}. Satiety ${signed(-hunger)} by ordinary hunger only; health ${signed(healthChange)}. Stopped: ${stopReason}. Nothing continues; no refund.`,
    state,
    {
      actionId: r.actionId,
      mode: 'trial',
      goal: r.goal,
      outcome: 'completed',
      stopReason,
      states: [
        'active',
        ...(state === 'completed' ? [] : [state]),
        'completed',
      ],
      measurement,
    },
    plan.heat,
  );
  heatControlFinding(
    w,
    a,
    r,
    `trial:${state === 'completed' ? 'no resolved net effect' : state}`,
    w.events.at(-1)?.id,
  );
}
