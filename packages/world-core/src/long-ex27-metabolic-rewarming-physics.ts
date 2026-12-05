import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import {
  EXERTION,
  EXERTION_ID,
  EXERTION_REVISION,
  EXERTION_UNIT,
  exertionJobs,
} from './long-ex27-exertion-physics.js';
import type { ExertionMovement } from './long-ex27-exertion-physics.js';
import {
  BOUNDED_EXERTION,
  BOUNDED_EXERTION_ID,
  BOUNDED_EXERTION_REVISION,
  boundedClass,
  boundedRecord,
} from './long-ex27-bounded-exertion-physics.js';
import {
  THERMO_REVISION,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: bounded metabolic rewarming. The constants, the person's run record, the cycle
 * evaluation and the single physiology hook of a controller that composes existing operations: one
 * round of an implemented stationary workload (controlled-exertion@1 or bounded-measured-exertion@1,
 * run through its own handler, whose own hook adds its heat) or one round of rest (forest.rest).
 * The hook adds nothing to any vital: it only settles this round's committed step after the whole
 * body update, and returns at once unless this revision is installed and the person committed a
 * step of it this round. */
export const REWARMING_ID = 'bounded-metabolic-rewarming';
export const REWARMING_REVISION = `${REWARMING_ID}@1`;
export const REWARMING_STATE = `long:work:${REWARMING_ID}`;
export const REWARMING = {
  /** probe's observation effort (open-foundation.ts), the assessment's whole cost. */
  observe: 0.2,
  /** Energy kept after every debit of a round (stricter workload reserves apply on top). */
  reserve: 10,
  health: 20,
  /** Code-defined bounds of one run. */
  maxEnergyCeiling: 8,
  maxRoundCeiling: 8,
  defaultRoundCeiling: 2,
  /** A candidate sustainable cycle needs at least this many observed complete cycles. */
  cycles: 2,
  /** Selected debits are rounded down to this step of energy. */
  step: BOUNDED_EXERTION.step,
  resolution: EXERTION.resolution,
} as const;
export const REWARMING_EVENTS = {
  assessed: 'rewarming-assessed',
  effort: 'rewarming-effort-step',
  recovery: 'rewarming-recovery-step',
  measured: 'rewarming-measured',
  paused: 'rewarming-paused',
  stopped: 'rewarming-stopped',
  refused: 'rewarming-refused',
} as const;
export const REST_REFERENCE = {
  operation: 'rest',
  handler: 'forest.rest',
  revision: 'foundation-forest@1',
} as const;
export const BODY_REFERENCE = {
  operation: 'forestPhysiology',
  revision: 'foundation-forest@1',
} as const;

/** The implemented stationary workloads: each is the existing operation's own handler, checks,
 * cost and heat hook. No higher-output or shivering workload exists. */
export const REWARMING_WORKLOADS = {
  'gentle-limbs': {
    operation: EXERTION_ID,
    revision: EXERTION_REVISION,
    handler: `long.${EXERTION_ID}`,
    heatHook: 'exertionHeat',
    movement: 'limbs',
    min: 0.25,
    max: EXERTION.effort,
    keep: EXERTION.reserve,
    /** controlled-exertion@1 needs 11 energy before any of its effort rounds. */
    before: EXERTION.reserve + EXERTION.effort,
  },
  'gentle-stepping': {
    operation: EXERTION_ID,
    revision: EXERTION_REVISION,
    handler: `long.${EXERTION_ID}`,
    heatHook: 'exertionHeat',
    movement: 'stepping',
    min: 0.25,
    max: EXERTION.effort,
    keep: EXERTION.reserve,
    before: EXERTION.reserve + EXERTION.effort,
  },
  'moderate-stepping': {
    operation: BOUNDED_EXERTION_ID,
    revision: BOUNDED_EXERTION_REVISION,
    handler: `long.${BOUNDED_EXERTION_ID}`,
    heatHook: 'boundedExertionHeat',
    movement: 'stepping',
    min: BOUNDED_EXERTION.step,
    /** Further bounded by navigate's unloaded round (boundedCapacity), 1.6 here. */
    max: BOUNDED_EXERTION.maxDebit,
    keep: BOUNDED_EXERTION.reserve,
    before: 0,
  },
} as const satisfies Record<
  string,
  {
    operation: string;
    revision: string;
    handler: string;
    heatHook: string;
    movement: ExertionMovement;
    min: number;
    max: number;
    keep: number;
    before: number;
  }
>;
export type RewarmingWorkload = keyof typeof REWARMING_WORKLOADS;
export const REWARMING_WORKLOAD_IDS = Object.keys(
  REWARMING_WORKLOADS,
) as RewarmingWorkload[];
/** Reported, never offered: there is no implemented envelope or mechanism for it. */
export const REWARMING_MISSING =
  'higher-output or shivering work: not implemented (no validated safe workload envelope or execution mechanism); a development dependency, not proof that rewarming is impossible';

export interface RewarmingVitals extends V7Data {
  body: number;
  health: number;
  energy: number;
  satiety: number;
}
/** A paid step committed this round, settled once after the body update. */
export interface RewarmingPending extends V7Data {
  kind: 'effort' | 'recovery';
  n: number;
  tick: number;
  operation: string;
  handler: string;
  revision: string;
  underlying: string | null;
  pre: RewarmingVitals;
  debit: number;
  credit: number;
  restData: V7Data | null;
}
/** One observed, settled step: the execution record. */
export interface RewarmingStep extends V7Data {
  n: number;
  kind: 'effort' | 'recovery';
  tick: number;
  references: V7Data;
  pre: RewarmingVitals;
  ordinary: number | null;
  post: RewarmingVitals;
  debit: number;
  credit: number;
  heat: number;
  capped: boolean;
  reserveHeat: number;
  reserveDebit: number;
  contributions: V7Data;
  netChange: number;
  versusOrdinary: number | null;
  healthChange: number;
  reserveChange: number;
  classification: string;
  air: number;
  indoor: boolean;
}
export interface RewarmingRecord extends V7Data {
  operation: string;
  revision: string;
  actionId: string;
  actor: string;
  workload: RewarmingWorkload;
  energy: number;
  energyCeiling: number;
  roundCeiling: number;
  goal: number | null;
  status: 'running' | 'paused' | 'stopped' | 'completed';
  startTick: number;
  lastTick: number;
  settledTick: number | null;
  rounds: number;
  energyDebited: number;
  energyCredited: number;
  pending: RewarmingPending | null;
  steps: RewarmingStep[];
  stopReason: string | null;
  /** Evaluations of this person's last closed runs, kept as observations. */
  earlier: V7Data[];
}

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
export const rewarmingVitals = (a: V7Actor): RewarmingVitals => ({
  body: round(a.vitals.temperature),
  health: round(a.vitals.health),
  energy: round(a.vitals.energy),
  satiety: round(a.vitals.satiety),
});

export function rewarmingRecord(a: V7Actor): RewarmingRecord | null {
  const raw = a.extensionState[REWARMING_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === REWARMING_ID
    ? (raw as RewarmingRecord)
    : null;
}

/** Totals, cycles and the cycle verdict, from observed settled steps only. */
export function rewarmingEvaluation(r: RewarmingRecord): V7Data {
  const s = r.steps,
    first = s[0],
    last = s.at(-1);
  if (!first || !last)
    return {
      observedRounds: 0,
      verdict: 'nothing observed yet',
      candidateCycle: false,
    };
  const cycles: RewarmingStep[][] = [];
  let current: RewarmingStep[] = [];
  for (const x of s) {
    if (x.kind === 'effort' && current.some((y) => y.kind === 'recovery')) {
      cycles.push(current);
      current = [];
    }
    current.push(x);
  }
  cycles.push(current);
  const complete = cycles.filter(
    (c) => c[0]?.kind === 'effort' && c.at(-1)?.kind === 'recovery',
  );
  const summary = complete.map((c) => {
    const a = c[0] as RewarmingStep,
      b = c.at(-1) as RewarmingStep;
    return {
      fromTick: a.tick,
      toTick: b.tick,
      rounds: c.length,
      energyChange: round(b.post.energy - a.pre.energy),
      bodyChange: round(b.post.body - a.pre.body),
      lowestBody: Math.min(...c.map((x) => x.post.body)),
      injured: c.some((x) => x.healthChange < 0),
    };
  });
  const problems = [
    ...(complete.length < REWARMING.cycles
      ? [
          `${String(complete.length)} complete effort-and-rest cycle(s) observed; at least ${String(REWARMING.cycles)} are needed`,
        ]
      : []),
    ...(summary.some((c) => c.energyChange < -1e-8)
      ? ['energy fell over a cycle']
      : []),
    ...(summary.some((c) => c.bodyChange < -REWARMING.resolution)
      ? ['the body cooled over a cycle']
      : []),
    ...(s.some(
      (x) =>
        x.healthChange < 0 ||
        x.post.body < EXERTION.cold ||
        x.post.body >= EXERTION.hot,
    )
      ? ['an injury or a body reading outside 7 to 34']
      : []),
  ];
  const airs = s.map((x) => x.air);
  return {
    observedRounds: s.length,
    effortRounds: s.filter((x) => x.kind === 'effort').length,
    recoveryRounds: s.filter((x) => x.kind === 'recovery').length,
    energyDebits: round(s.reduce((n, x) => n + x.debit + x.reserveDebit, 0)),
    energyCredits: round(s.reduce((n, x) => n + x.credit, 0)),
    temperatureChange: round(last.post.body - first.pre.body),
    minimumReserve: Math.min(first.pre.energy, ...s.map((x) => x.post.energy)),
    healthChange: round(last.post.health - first.pre.health),
    air: {
      first: first.air,
      last: last.air,
      lowest: Math.min(...airs),
      highest: Math.max(...airs),
    },
    completeCycles: summary,
    candidateCycle: problems.length === 0,
    verdict: problems.length
      ? `no sustainable cycle established: ${problems.join('; ')}`
      : `a candidate cycle over ${String(complete.length)} observed complete cycles; not a guarantee: every round needs fresh checks`,
    uncertainty:
      'observed rounds only, under the air, enclosure and body of those rounds; values rounded to 1e-8 and classed with a 0.001 resolution; a different place, weather or body can differ',
  };
}

/** Event metadata keyed by actor, action ID, tick, operation and revision; confers nothing. */
export function rewarmingEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  visual: V7Data,
): void {
  forestEvent(
    w,
    type,
    description,
    a.position,
    a.id,
    {
      operation: REWARMING_ID,
      revision: REWARMING_REVISION,
      actor: a.id,
      tick: w.tick,
      unit: EXERTION_UNIT,
      reward: 'none',
      ...data,
      visual: {
        component: REWARMING_ID,
        state: type,
        animate: false,
        warmingShown: false,
        heatAura: false,
        ...visual,
      },
    },
    a.id,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = REWARMING_ID;
}

/** Closes a run once: unstarted steps are discarded at no cost, nothing is refunded. */
export function rewarmingClose(
  w: V7World,
  a: V7Actor,
  r: RewarmingRecord,
  status: 'stopped' | 'completed',
  reason: string,
  cause: string,
  extra: V7Data = {},
): void {
  r.status = status;
  r.stopReason = reason;
  r.pending = null;
  const evaluation = rewarmingEvaluation(r);
  rewarmingEvent(
    w,
    a,
    REWARMING_EVENTS.stopped,
    `Rewarming run ${status === 'completed' ? 'completed' : 'stopped'}: ${reason}. ${String(r.rounds)} paid round(s) stay recorded; nothing is refunded, repeated or resumed. Cycle: ${typeof evaluation.verdict === 'string' ? evaluation.verdict : 'not evaluated'}.`,
    {
      actionId: r.actionId,
      mode: 'stop',
      status,
      cause,
      stopReason: reason,
      workload: r.workload,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      energyDebited: r.energyDebited,
      energyCredited: r.energyCredited,
      paidEnergy: 0,
      evaluation,
      ...extra,
    },
    { state: status },
  );
}

/** After the whole body update of a round with a committed step: the execution record from the
 * underlying operation's own measurement, then a stop, completion or pause. Adds no heat. */
export function rewarmingAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(REWARMING_REVISION)) return;
  const r = rewarmingRecord(a),
    p = r?.pending;
  if (!r || !p || p.tick !== w.tick || r.settledTick === w.tick) return;
  r.settledTick = w.tick;
  r.pending = null;
  let ordinary: number | null = null,
    heat = 0,
    capped = false;
  if (p.kind === 'effort' && p.operation === EXERTION_ID) {
    const m = exertionJobs(w)
      .find((j) => j.id === p.underlying)
      ?.measurements?.find((m) => m.tick === w.tick);
    if (m) {
      ordinary = Number(m.atRest);
      heat = Number(m.heatVersusRest);
      capped = m.capped === true;
    }
  } else if (p.kind === 'effort') {
    const j = boundedRecord(a);
    if (j?.actionId === p.underlying && j.heatTick === w.tick) {
      ordinary = j.atRest;
      heat = j.heat ?? 0;
      capped = j.capped;
    }
  }
  const t = thermoRecord(a)?.lastStep,
    own = t?.tick === w.tick,
    reserveHeat = own ? t.generatedHeat : 0,
    reserveDebit = own ? t.reserveDebit : 0,
    post = rewarmingVitals(a);
  if (p.kind === 'recovery') ordinary = round(post.body - reserveHeat);
  const net = round(post.body - p.pre.body),
    versusOrdinary = ordinary === null ? null : round(post.body - ordinary),
    healthChange = round(post.health - p.pre.health),
    climate = forestClimate(w, a.position),
    classification =
      ordinary === null
        ? 'unresolved: the workload heat was not observed'
        : boundedClass(
            net,
            p.kind === 'effort' ? (versusOrdinary ?? 0) - reserveHeat : 0,
          );
  const step: RewarmingStep = {
    n: p.n,
    kind: p.kind,
    tick: w.tick,
    references: {
      operation: p.operation,
      handler: p.handler,
      revision: p.revision,
      underlying: p.underlying,
      bodyUpdate: BODY_REFERENCE.revision,
      reserveControl: THERMO_REVISION,
      controller: REWARMING_REVISION,
    },
    pre: p.pre,
    ordinary,
    post,
    debit: p.debit,
    credit: p.credit,
    heat,
    capped,
    reserveHeat,
    reserveDebit,
    contributions: {
      ordinaryUpdate: ordinary === null ? null : round(ordinary - p.pre.body),
      workloadHeat: heat,
      reserveHeat,
      hunger: round(post.satiety - p.pre.satiety),
      energy: {
        workloadDebit: p.debit,
        reserveDebit,
        restCredit: p.credit,
      },
      restReading: p.restData,
      residual:
        ordinary === null
          ? null
          : round(post.body - ordinary - heat - reserveHeat),
    },
    netChange: net,
    versusOrdinary,
    healthChange,
    reserveChange: round(post.energy - p.pre.energy),
    classification,
    air: climate.temperature,
    indoor: climate.indoor,
  };
  r.steps = [...r.steps, step];
  const evaluation = rewarmingEvaluation(r);
  const warmed = classification === 'actual warming';
  rewarmingEvent(
    w,
    a,
    REWARMING_EVENTS.measured,
    p.kind === 'effort'
      ? `Measured effort round ${String(p.n)} (${p.operation}): ${String(p.debit)} energy spent. Body ${fixed(p.pre.body)} before; ${ordinary === null ? 'unresolved' : fixed(ordinary)} after the ordinary update without the workload; +${fixed(heat)} workload heat${capped ? ' (limited at 34)' : ''}${reserveHeat ? `, +${fixed(reserveHeat)} reserve heat` : ''}; ${fixed(post.body)} after; net ${signed(net)}: ${classification}. Health ${signed(healthChange)}, energy ${fixed(post.energy)}.`
      : `Measured rest round ${String(p.n)}: +${fixed(p.credit)} energy from rest (to ${fixed(post.energy)}). Body ${fixed(p.pre.body)} to ${fixed(post.body)} (net ${signed(net)}: ${classification}); satiety ${signed(post.satiety - p.pre.satiety)}; health ${signed(healthChange)}.`,
    {
      actionId: r.actionId,
      mode: p.kind === 'effort' ? 'effort' : 'recover',
      workload: p.kind === 'effort' ? r.workload : null,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      step,
      resolution: REWARMING.resolution,
      evaluation,
    },
    {
      state: p.kind === 'effort' ? 'effort-measured' : 'recovery-measured',
      warmingShown: warmed,
      classification,
    },
  );
  const dangers = [
    ...(post.health <= 0 ? ['death'] : []),
    ...(healthChange < 0 ? ['injury'] : []),
    ...(post.body < EXERTION.cold || post.body >= EXERTION.hot
      ? ['body outside 7 to 34']
      : []),
    ...(post.energy < REWARMING.reserve ? ['energy below 10'] : []),
    ...(p.kind === 'effort' && net <= REWARMING.resolution
      ? ['an ineffective effort round (net change not above 0.001)']
      : []),
  ];
  if (dangers.length)
    rewarmingClose(
      w,
      a,
      r,
      'stopped',
      `stopped on ${dangers.join(', ')}`,
      'danger',
      { dangers },
    );
  else if (r.goal !== null && post.body >= r.goal - 1e-9)
    rewarmingClose(
      w,
      a,
      r,
      'completed',
      `the goal of ${String(r.goal)} was reached`,
      'goal',
    );
  else if (r.rounds >= r.roundCeiling)
    rewarmingClose(
      w,
      a,
      r,
      'completed',
      `the round ceiling of ${String(r.roundCeiling)} was reached`,
      'ceiling',
    );
  else {
    r.status = 'paused';
    rewarmingEvent(
      w,
      a,
      REWARMING_EVENTS.paused,
      `Paused after round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: continue (effort) or recover (rest) needs your new command and fresh checks; stop ends it. Nothing runs by itself.`,
      {
        actionId: r.actionId,
        mode: p.kind === 'effort' ? 'effort' : 'recover',
        status: 'paused',
        workload: r.workload,
        progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
        energyDebited: r.energyDebited,
        energyCeiling: r.energyCeiling,
        evaluation,
      },
      { state: 'paused' },
    );
  }
}
