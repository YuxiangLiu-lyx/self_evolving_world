import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { EXERTION, EXERTION_UNIT } from './long-ex27-exertion-physics.js';
import {
  BOUNDED_EXERTION,
  BOUNDED_EXERTION_REVISION,
  boundedCapacity,
  boundedClass,
} from './long-ex27-bounded-exertion-physics.js';
import {
  BODY_REFERENCE,
  REST_REFERENCE,
  REWARMING,
  REWARMING_REVISION,
  rewarmingEvaluation,
  rewarmingVitals,
} from './long-ex27-metabolic-rewarming-physics.js';
import type {
  RewarmingRecord,
  RewarmingStep,
  RewarmingVitals,
} from './long-ex27-metabolic-rewarming-physics.js';
import {
  THERMO_REVISION,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: bounded stationary exertion. The constants, the capacity inspection, the person's record,
 * the cycle evaluation and the single physiology hook of an operation whose higher-output effort
 * round stays unavailable: the world represents no per-round muscular capacity for unloaded
 * movement in place above navigate's 1.6-energy round (see stationaryCapacity). Its recovery round
 * is one call of forest.rest; the hook adds nothing to any vital and only settles that round's
 * record after the whole body update, returning at once unless this revision is installed and the
 * person committed a round of it this round. */
export const STATIONARY_ID = 'bounded-stationary-exertion';
export const STATIONARY_REVISION = `${STATIONARY_ID}@1`;
export const STATIONARY_STATE = `long:work:${STATIONARY_ID}`;
/** The one candidate workload this operation names; it is not implemented (no capacity rule). */
export const STATIONARY_WORKLOAD = 'higher-output-in-place';
export const STATIONARY = {
  /** probe's observation effort (open-foundation.ts), the assessment's whole cost. */
  observe: BOUNDED_EXERTION.observe,
  /** Energy kept after any debit (bounded-measured-exertion@1's reserve). */
  reserve: BOUNDED_EXERTION.reserve,
  health: BOUNDED_EXERTION.health,
  /** The reviewed ceiling of one trial round; 3.5 is never offered. */
  maxDebit: 3,
  /** The largest retained-energy floor (the energy cap). */
  maxFloor: 40,
  step: BOUNDED_EXERTION.step,
  resolution: EXERTION.resolution,
  /** Observed complete effort-and-rest cycles a candidate needs (bounded-metabolic-rewarming@1). */
  cycles: REWARMING.cycles,
  /** Recorded rounds kept per record and earlier records summarised. */
  keepSteps: 12,
  keepEarlier: 3,
} as const;
export const STATIONARY_EVENTS = {
  assessed: 'stationary-workload-assessed',
  effort: 'stationary-effort-unavailable',
  rest: 'stationary-rest-round',
  measured: 'stationary-rest-measured',
  evaluated: 'stationary-cycle-evaluated',
  stopped: 'stationary-exertion-stopped',
  refused: 'stationary-exertion-refused',
} as const;
/** The source revisions every record and event names. */
export const STATIONARY_SOURCES = {
  conversion: 'controlled-exertion@1',
  measurement: BOUNDED_EXERTION_REVISION,
  cycles: REWARMING_REVISION,
  rest: `${REST_REFERENCE.handler} (${REST_REFERENCE.revision})`,
  bodyUpdate: BODY_REFERENCE.revision,
  reserveHeat: THERMO_REVISION,
} as const;
/** The missing mechanism, kept in development. */
export const STATIONARY_MISSING =
  'a represented work-capacity rule for unloaded movement in place above 1.6 energy a round: a maximum per-round muscular expenditure with its movement geometry and clearance, an effort-duration limit and a fatigue and recovery state';

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** The capacity inspection of the higher-output workload, from what this world represents. Every
 * per-round muscular expenditure it has was read: navigate's locomotion round (1.6 energy unloaded
 * on any terrain, already bounded-measured-exertion@1's moderate stepping, which is never relabelled
 * or raised here); navigate's carried-mass factor (a cost of moving actual carried mass with no
 * carrying limit, so no body ceiling, and the request names no load); controlled-exertion@1's 1
 * energy gentle round; the body update (no fatigue, power limit, effort duration or exertion
 * injury) and rest (refills the energy store only). active-warming@1's fixed 3-energy round exists
 * only in source: it has no scope, is not installed here and carries no geometry, capacity or
 * fatigue rule. Nothing grounds a capacity above 1.6, so the trial stays unavailable; the
 * available reserve alone never sets one. */
export function stationaryCapacity(w: V7World): V7Data {
  const stepping = boundedCapacity(w, 'stepping'),
    limbs = boundedCapacity(w, 'limbs'),
    unloaded = typeof stepping.limit === 'number' ? stepping.limit : null,
    carrying = w.config.experience?.carryingScale ?? 1;
  return {
    workload: STATIONARY_WORKLOAD,
    available: false,
    validated: false,
    limit: null,
    status: 'unresolved',
    missing: STATIONARY_MISSING,
    represented: {
      unloadedLocomotionRound: unloaded,
      locomotionRule: `navigate: 2 energy per unit distance at ${String(round(w.config.speed * w.config.dt))} a round (rough ground slows the step and raises its cost alike); ${String(unloaded)} energy, the moderate stepping bound of ${BOUNDED_EXERTION_REVISION}, not relabelled or raised here`,
      carriedMass: `navigate multiplies its cost by 1 + 0.15 x ${String(carrying)} per unit of carried mass above 3, with no carrying limit: a cost of moving actual mass, not a body ceiling; no load is assumed and movement in place moves none`,
      gentleRound: `${STATIONARY_SOURCES.conversion}: ${String(EXERTION.effort)} energy a gentle round`,
      limbOnly: typeof limbs.missing === 'string' ? limbs.missing : null,
      bodyUpdate:
        'foundation-forest@1: exchange with air, damage below 7 or above 34, starvation, hunger 0.9 a round; no fatigue, muscular power limit, effort duration or exertion injury',
      recovery:
        'forest.rest: base 4 x its factors, energy capped at 40; it refills the energy store only, there is no fatigue state to recover',
      sourceOnly: `active-warming@1 (a fixed 3-energy stationary round in source): no scope, ${w.revisions.includes('active-warming@1') ? 'installed' : 'not installed here'}, no geometry, capacity or fatigue rule`,
    },
    geometry:
      'not validated: no movement above stepping in place (0.3 m around the body) is defined, so no larger clearance exists',
    effortDuration: 'not validated (a trial would be one round)',
    fatigueAndRecovery: 'not represented',
    debitAt3: 'unresolved',
    debitAt35: 'disabled',
    conditionalHeat: {
      label:
        'conditional calculation at the source rate, not observed and not offered',
      heatPerEnergy: round(EXERTION.heatPerEnergy),
      at3: round(3 * EXERTION.heatPerEnergy),
    },
  };
}

/** A paid round committed this round, settled once after the body update. */
export interface StationaryPending extends V7Data {
  kind: 'recovery';
  n: number;
  tick: number;
  pre: RewarmingVitals;
  credit: number;
  restData: V7Data | null;
}
export interface StationaryRecord extends V7Data {
  operation: string;
  revision: string;
  actionId: string;
  actor: string;
  workload: string;
  status: 'running' | 'paused' | 'stopped';
  startTick: number;
  lastTick: number;
  settledTick: number | null;
  rounds: number;
  energyCredited: number;
  pending: StationaryPending | null;
  /** The observed settled rounds, in bounded-metabolic-rewarming@1's step layout. */
  steps: RewarmingStep[];
  stopReason: string | null;
  earlier: V7Data[];
}

export function stationaryRecord(a: V7Actor): StationaryRecord | null {
  const raw = a.extensionState[STATIONARY_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === STATIONARY_ID
    ? (raw as StationaryRecord)
    : null;
}
export const stationaryOpen = (r: StationaryRecord | null): boolean =>
  r?.status === 'paused' || r?.status === 'running';

/** bounded-metabolic-rewarming@1's cycle evaluation (it reads the observed steps only), with the
 * hunger inside recorded rounds and the satiety gained between them (food eaten elsewhere). */
export function stationaryEvaluation(r: StationaryRecord | null): V7Data {
  const s = r?.steps ?? [],
    base = rewarmingEvaluation({ steps: s } as RewarmingRecord);
  let between = 0;
  for (let i = 1; i < s.length; i += 1) {
    const prev = s[i - 1],
      next = s[i];
    if (prev && next)
      between += Math.max(0, next.pre.satiety - prev.post.satiety);
  }
  return {
    ...base,
    source: STATIONARY_SOURCES.cycles,
    effortAvailable: false,
    hungerInRecordedRounds: round(
      s.reduce((n, x) => n + x.post.satiety - x.pre.satiety, 0),
    ),
    satietyGainedBetweenRounds: round(between),
    food: 'satiety gained between recorded rounds, read from the records; this operation eats nothing',
    sustainability:
      'never claimed: no higher-output effort round can be recorded, and a candidate is dated to its observed rounds only',
  };
}

/** Event metadata keyed by actor, tick, workload and source revisions; confers nothing. */
export function stationaryEvent(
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
      operation: STATIONARY_ID,
      revision: STATIONARY_REVISION,
      actor: a.id,
      tick: w.tick,
      workload: STATIONARY_WORKLOAD,
      sources: { ...STATIONARY_SOURCES },
      validatedCapacity: null,
      unit: EXERTION_UNIT,
      reward: 'none',
      ...data,
      // Effort is unavailable: nothing moves, no heat shows and no cycle badge is earned.
      visual: {
        component: STATIONARY_ID,
        state: type,
        animate: false,
        motion: 'none',
        heatShown: false,
        cycleBadge: false,
        ...visual,
      },
    },
    a.id,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = STATIONARY_ID;
}

/** Closes a record once: nothing is refunded or undone; recorded rounds persist. */
export function stationaryClose(
  w: V7World,
  a: V7Actor,
  r: StationaryRecord,
  reason: string,
  cause: string,
  extra: V7Data = {},
): void {
  r.status = 'stopped';
  r.stopReason = reason;
  r.pending = null;
  stationaryEvent(
    w,
    a,
    STATIONARY_EVENTS.stopped,
    `Stationary exertion record closed: ${reason}. ${String(r.rounds)} recorded round(s) stay; nothing is refunded, repeated or resumed.`,
    {
      actionId: r.actionId,
      mode: 'stop',
      status: 'stopped',
      cause,
      stopReason: reason,
      completion: 'closed',
      rounds: r.rounds,
      energyCredited: r.energyCredited,
      paidEnergy: 0,
      evaluation: stationaryEvaluation(r),
      ...extra,
    },
    { state: 'stopped' },
  );
}

/** After the whole body update of a round with a committed rest round: its record from the final
 * body, rest's own reading and reserve-thermoregulation@1's own record, then a stop or a pause.
 * Adds no heat and changes no vital. */
export function stationaryAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(STATIONARY_REVISION)) return;
  const r = stationaryRecord(a),
    p = r?.pending;
  if (!r || !p || p.tick !== w.tick || r.settledTick === w.tick) return;
  r.settledTick = w.tick;
  r.pending = null;
  const t = thermoRecord(a)?.lastStep,
    own = t?.tick === w.tick,
    reserveHeat = own ? t.generatedHeat : 0,
    reserveDebit = own ? t.reserveDebit : 0,
    post = rewarmingVitals(a),
    ordinary = round(post.body - reserveHeat),
    net = round(post.body - p.pre.body),
    healthChange = round(post.health - p.pre.health),
    climate = forestClimate(w, a.position),
    classification = boundedClass(net, 0);
  const step: RewarmingStep = {
    n: p.n,
    kind: 'recovery',
    tick: w.tick,
    references: {
      operation: REST_REFERENCE.operation,
      handler: REST_REFERENCE.handler,
      revision: REST_REFERENCE.revision,
      underlying: null,
      bodyUpdate: BODY_REFERENCE.revision,
      reserveControl: THERMO_REVISION,
      controller: STATIONARY_REVISION,
    },
    pre: p.pre,
    ordinary,
    post,
    debit: 0,
    credit: p.credit,
    heat: 0,
    capped: false,
    reserveHeat,
    reserveDebit,
    contributions: {
      ordinaryUpdate: round(ordinary - p.pre.body),
      workloadHeat: 0,
      reserveHeat,
      hunger: round(post.satiety - p.pre.satiety),
      energy: { workloadDebit: 0, reserveDebit, restCredit: p.credit },
      restReading: p.restData,
      residual: 0,
    },
    netChange: net,
    versusOrdinary: round(post.body - ordinary),
    healthChange,
    reserveChange: round(post.energy - p.pre.energy),
    classification,
    air: climate.temperature,
    indoor: climate.indoor,
  };
  r.steps = [...r.steps, step].slice(-STATIONARY.keepSteps);
  const evaluation = stationaryEvaluation(r);
  stationaryEvent(
    w,
    a,
    STATIONARY_EVENTS.measured,
    `Measured rest round ${String(p.n)}: +${fixed(p.credit)} energy from rest (to ${fixed(post.energy)})${reserveHeat ? `, +${fixed(reserveHeat)} reserve heat` : ''}. Body ${fixed(p.pre.body)} to ${fixed(post.body)} (net ${signed(net)}: ${classification}); satiety ${signed(post.satiety - p.pre.satiety)}; health ${signed(healthChange)}. No effort, no exertion heat.`,
    {
      actionId: r.actionId,
      mode: 'recover',
      completion: 'measured',
      rounds: r.rounds,
      step,
      credit: p.credit,
      grossHeat: 0,
      reserveHeat,
      comparator: ordinary,
      netChange: net,
      healthChange,
      classification,
      resolution: STATIONARY.resolution,
      evaluation,
    },
    { state: 'recovery-measured', classification },
  );
  const dangers = [
    ...(post.health <= 0 ? ['death'] : []),
    ...(healthChange < 0 ? ['injury'] : []),
  ];
  if (dangers.length)
    stationaryClose(w, a, r, `stopped on ${dangers.join(', ')}`, 'danger', {
      dangers,
    });
  else r.status = 'paused';
}
