import type {
  V7Actor,
  V7Data,
  V7Spatial,
  V7World,
} from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7Inside,
  v7Obstacles,
  v7ShapesOverlap,
} from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { LEAN_TO_KIND } from './long-ex27-lean-to-physics.js';
import {
  EXERTION,
  EXERTION_REVISION,
  EXERTION_UNIT,
} from './long-ex27-exertion-physics.js';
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
import { STATIONARY_REVISION } from './long-ex27-stationary-exertion-physics.js';
import {
  THERMO_REVISION,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: capacity-checked stationary exertion. The work-capacity rule that
 * bounded-stationary-exertion@1 found missing, for one higher-output workload: vigorous stepping
 * intervals in place. Its quantities are resolved against the world (the climate day sets the
 * round's duration, navigate's unloaded round sets the energy of a round of moderate walking)
 * and against cited physiology (relative effort of walking, standing and vigorous stepping), with
 * a persistent bounded fatigue state and a recovery rule. The permitted debit of a round is
 * derived from that rule only, never from the reserve, a load cost or a heat target. Two hooks
 * act in the ordinary body update and return at once unless this revision is installed and the
 * person has their own record: the heat of this round's committed debit (the only conversion of
 * that debit) and the settling of a committed round with the fatigue recovery. */
export const CAPACITY_ID = 'capacity-checked-stationary-exertion';
export const CAPACITY_REVISION = `${CAPACITY_ID}@1`;
export const CAPACITY_STATE = `long:work:${CAPACITY_ID}`;
/** The one implemented movement: stepping in place in timed bouts with standing pauses. */
export const CAPACITY_MOVEMENT = 'vigorous-stepping-intervals';
export const CAPACITY = {
  /** probe's observation effort (open-foundation.ts), the assessment's whole cost. */
  observe: BOUNDED_EXERTION.observe,
  /** Energy kept after any debit (bounded-measured-exertion@1's reserve) and the health line. */
  reserve: BOUNDED_EXERTION.reserve,
  health: BOUNDED_EXERTION.health,
  maxFloor: 40,
  step: BOUNDED_EXERTION.step,
  resolution: EXERTION.resolution,
  /** The smallest debit of this workload: above moderate stepping's 1.6, which is never relabelled. */
  minimum: 1.61,
  /** bounded-metabolic-rewarming@1's run ceilings, stop reserve and cycle count. */
  maxEnergyCeiling: REWARMING.maxEnergyCeiling,
  maxRoundCeiling: REWARMING.maxRoundCeiling,
  defaultRoundCeiling: REWARMING.defaultRoundCeiling,
  stopReserve: REWARMING.reserve,
  cycles: REWARMING.cycles,
  keepSteps: 12,
  keepEarlier: 3,
} as const;
/** The capacity rule's quantities. Each external value is a cited modelling assumption. */
export const CAPACITY_MODEL = {
  secondsPerDay: 86400,
  /** MET values (1 MET = resting expenditure). */
  restMet: 1,
  walkMet: 3.5,
  standMet: 1.3,
  vigorousMet: 6,
  /** Steps a minute: the moderate and vigorous walking thresholds; the work bouts' maximum. */
  moderateCadence: 100,
  maxCadence: 130,
  /** Within-round schedule: bouts of 120 s stepping then 60 s standing still. */
  boutSeconds: 180,
  workSeconds: 120,
  /** Free room beyond the body disc for knee lift to hip height and arm swing (m). */
  clearance: 0.5,
  /** Fatigue: seconds of vigorous bouts held, its limit and the recovery of a round without them. */
  fatigueLimit: 1800,
  recoveryPerRound: 360,
} as const;
export const CAPACITY_BASIS = {
  walking:
    'Ainsworth et al. 2011, Compendium of Physical Activities (Med Sci Sports Exerc 43:1575-81), code 17190: walking 2.8-3.2 mph, level, moderate pace, 3.5 MET',
  standing: 'same Compendium, code 07040: standing quietly, 1.3 MET',
  cadence:
    'Tudor-Locke et al. 2018 (Br J Sports Med 52:776-88): walking cadence of about 100 steps/min marks moderate (3 MET) and about 130 steps/min vigorous (6 MET) intensity in adults',
  limit:
    'Garber et al. 2011, ACSM position stand (Med Sci Sports Exerc 43:1334-59): at least 20 min a day of vigorous exercise for adults; frames the 30 min limit, which is not a measured limit of this body',
  assumptions: [
    "navigate's unloaded round (1.6 energy) is a round of moderate walking at 3.5 MET; its 0.8 displacement is the map's scale, not a walking speed",
    "a waiting round costs no energy (basal turnover is the hunger term), so this world's energy is expenditure above rest: walking is 2.5 MET above rest",
    'one round lasts one 80th of the climate day, 1080 s (the same value ex17 declared for its heat integration)',
    'stepping in place at 130 steps/min with knee lift costs what walking at that cadence costs: 6 MET, the vigorous threshold, held only inside work bouts',
    'bouts of 120 s stepping and 60 s standing (2:1); the rest of the round is standing still',
    'fatigue counts seconds of vigorous bouts held, limit 1800 s; a round without them recovers 360 s; stopping changes nothing; no exhaustion injury is represented',
    'clearance 0.5 m beyond the body disc for knee lift and arm swing (stepping alone needs 0.3 m)',
  ],
} as const;
export const CAPACITY_EVENTS = {
  assessed: 'capacity-exertion-assessed',
  started: 'capacity-effort-started',
  measured: 'capacity-effort-measured',
  recovered: 'capacity-rest-recovered',
  paused: 'capacity-exertion-paused',
  evaluated: 'capacity-cycle-evaluated',
  stopped: 'capacity-exertion-stopped',
  interrupted: 'capacity-exertion-interrupted',
  refused: 'capacity-exertion-refused',
} as const;
/** The source revisions every record and event names. */
export const CAPACITY_SOURCES = {
  conversion: EXERTION_REVISION,
  moderateStepping: BOUNDED_EXERTION_REVISION,
  cycles: REWARMING_REVISION,
  priorFindings: STATIONARY_REVISION,
  rest: `${REST_REFERENCE.handler} (${REST_REFERENCE.revision})`,
  bodyUpdate: BODY_REFERENCE.revision,
  reserveHeat: THERMO_REVISION,
} as const;

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
/** Rounded down to the 0.01 energy step, so a debit never exceeds its bound. */
export const capacityDown = (x: number): number =>
  x <= 0 ? 0 : round(Math.floor(round(x / CAPACITY.step)) * CAPACITY.step);

/** The persistent fatigue state: seconds of vigorous bouts held, bounded by the limit. */
export interface CapacityFatigue extends V7Data {
  seconds: number;
  limit: number;
  lastEffortTick: number | null;
  recoveredTick: number | null;
  recoveredTotal: number;
}
/** A paid round committed this round, settled once after the body update. */
export interface CapacityPending extends V7Data {
  kind: 'effort' | 'recovery';
  n: number;
  tick: number;
  pre: RewarmingVitals;
  debit: number;
  credit: number;
  workSeconds: number;
  fatigueBefore: number;
  fatigueAfter: number;
  ordinary: number | null;
  heat: number | null;
  capped: boolean;
  heatTick: number | null;
  restData: V7Data | null;
}
export interface CapacityRun extends V7Data {
  actionId: string;
  movement: string;
  energy: number;
  energyCeiling: number;
  roundCeiling: number;
  floor: number;
  goal: number | null;
  status: 'running' | 'paused' | 'stopped' | 'completed';
  startTick: number;
  lastTick: number;
  settledTick: number | null;
  rounds: number;
  energyDebited: number;
  energyCredited: number;
  pending: CapacityPending | null;
  steps: RewarmingStep[];
  stopReason: string | null;
}
export interface CapacityRecord extends V7Data {
  operation: string;
  revision: string;
  actor: string;
  fatigue: CapacityFatigue;
  run: CapacityRun | null;
  earlier: V7Data[];
}

export function capacityRecord(a: V7Actor): CapacityRecord | null {
  const raw = a.extensionState[CAPACITY_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === CAPACITY_ID
    ? (raw as CapacityRecord)
    : null;
}
export const capacityOpen = (r: CapacityRun | null | undefined): boolean =>
  r?.status === 'paused' || r?.status === 'running';
export const capacityFatigueOf = (a: V7Actor): number =>
  capacityRecord(a)?.fatigue.seconds ?? 0;

/** The world's round duration (one 80th of the climate day), navigate's unloaded round and the
 * energy of one MET-second above rest. */
function anchor(w: V7World): { seconds: number; walk: number; k: number } {
  const M = CAPACITY_MODEL,
    seconds = round(M.secondsPerDay / (w.config.forest?.day ?? 80)),
    walk = Number(boundedCapacity(w, 'stepping').limit ?? 0);
  return { seconds, walk, k: walk / (seconds * (M.walkMet - M.restMet)) };
}
/** Energy of a round with this many seconds of vigorous bouts, the rest standing. */
function energyOf(w: V7World, work: number): number {
  const M = CAPACITY_MODEL,
    { seconds, k } = anchor(w);
  return round(
    k *
      (work * (M.vigorousMet - M.restMet) +
        (seconds - work) * (M.standMet - M.restMet)),
  );
}
/** Seconds of vigorous bouts a debit pays for (the inverse of energyOf). */
export function capacityWorkFor(w: V7World, debit: number): number {
  const M = CAPACITY_MODEL,
    { seconds, k } = anchor(w);
  return round(
    Math.max(
      0,
      (debit / k - seconds * (M.standMet - M.restMet)) /
        (M.vigorousMet - M.standMet),
    ),
  );
}

/** The capacity rule now, for a fatigue level: the schedule, cadence, envelope and the permitted
 * debit of one round, derived from the movement, the round's duration and fatigue only. */
export function capacityLimit(w: V7World, fatigue: number): V7Data {
  const M = CAPACITY_MODEL,
    { seconds, walk, k } = anchor(w),
    bouts = Math.floor(seconds / M.boutSeconds),
    schedule = bouts * M.workSeconds,
    room = round(Math.max(0, M.fatigueLimit - fatigue)),
    work = round(Math.min(schedule, room)),
    least = capacityWorkFor(w, CAPACITY.minimum),
    permitted = work + 1e-9 >= least ? capacityDown(energyOf(w, work)) : 0;
  return {
    movement: CAPACITY_MOVEMENT,
    roundSeconds: seconds,
    reference: {
      walkingRound: walk,
      rule: `${BOUNDED_EXERTION_REVISION} reads navigate's unloaded round, ${String(walk)} energy: moderate walking, ${String(M.walkMet)} MET, ${String(M.walkMet - M.restMet)} above rest`,
      energyPerMetMinute: round(k * 60),
    },
    schedule: {
      bouts,
      boutSeconds: M.boutSeconds,
      workSeconds: M.workSeconds,
      standSeconds: M.boutSeconds - M.workSeconds,
      roundWorkSeconds: schedule,
      standingRemainder: seconds - bouts * M.boutSeconds,
    },
    cadence: {
      maximum: M.maxCadence,
      moderate: M.moderateCadence,
      unit: 'steps a minute, inside work bouts only',
      stepsAtMost: Math.floor((work * M.maxCadence) / 60),
    },
    intensity: {
      bouts: M.vigorousMet,
      standing: M.standMet,
      walking: M.walkMet,
      unit: 'MET',
    },
    envelope: {
      clearance: M.clearance,
      shape:
        'in place, no displacement: the body disc plus 0.5 m, standing height',
    },
    fatigue: {
      seconds: round(fatigue),
      limit: M.fatigueLimit,
      share: round(fatigue / M.fatigueLimit),
      room,
      recoveryPerRound: M.recoveryPerRound,
    },
    workSecondsAllowed: work,
    fullRoundEnergy: energyOf(w, schedule),
    minimum: CAPACITY.minimum,
    leastWorkSeconds: least,
    permitted,
    available: permitted >= CAPACITY.minimum,
    derivation: `debit = ${String(walk)} x (W x ${String(M.vigorousMet - M.restMet)} + (${String(seconds)} - W) x ${String(round(M.standMet - M.restMet))}) / (${String(seconds)} x ${String(M.walkMet - M.restMet)}), W = vigorous seconds, at most ${String(schedule)} and the fatigue room; rounded down to 0.01`,
    basis: { ...CAPACITY_BASIS, assumptions: [...CAPACITY_BASIS.assumptions] },
  };
}

/** Why there is no free room for the implemented envelope here, or null: walls, solids, water,
 * the edge of the land, another living person, or lying in a lean-to (no standing height). */
export function capacityRoom(w: V7World, a: V7Actor): string | null {
  const margin = CAPACITY_MODEL.clearance,
    radius = a.radius + margin;
  if (!v7Inside(w, a.position, radius))
    return `there is not ${String(margin)} m of room around your body at the edge of the land`;
  const disc: V7Spatial = {
    x: a.position.x,
    y: a.position.y,
    angle: 0,
    shape: { kind: 'circle', radius },
    solid: true,
    interaction: 0,
    entrances: [],
  };
  if (v7Obstacles(w).some((o) => v7ShapesOverlap(disc, o)))
    return `a wall, solid object or water lies within ${String(margin)} m of your body`;
  const near = w.actors.find(
    (o) =>
      o.id !== a.id &&
      o.vitals.health > 0 &&
      v7Distance(o.position, a.position) < radius + o.radius - 1e-8,
  );
  if (near) return `${near.name} is within ${String(margin)} m of your body`;
  if (
    w.objects.some(
      (o) =>
        o.kind === LEAN_TO_KIND &&
        Array.isArray(o.data.occupants) &&
        o.data.occupants.includes(a.id),
    )
  )
    return 'you are lying in a lean-to, which has no standing height for stepping';
  return null;
}

/** bounded-metabolic-rewarming@1's cycle evaluation of the observed steps, with hunger inside
 * recorded rounds and satiety gained between them (food eaten elsewhere). */
export function capacityEvaluation(r: CapacityRun | null | undefined): V7Data {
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
    source: CAPACITY_SOURCES.cycles,
    hungerInRecordedRounds: round(
      s.reduce((n, x) => n + x.post.satiety - x.pre.satiety, 0),
    ),
    satietyGainedBetweenRounds: round(between),
    sustainability:
      base.candidateCycle === true
        ? 'evidence under the observed air, place and body of those rounds only; not indefinite and not a guarantee of thermal safety'
        : 'not established',
  };
}

/** Event metadata keyed by actor, movement, location, round and workload revision; confers
 * nothing. Movement shows only for a committed effort round. */
export function capacityEvent(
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
      operation: CAPACITY_ID,
      revision: CAPACITY_REVISION,
      workloadRevision: CAPACITY_REVISION,
      actor: a.id,
      movement: CAPACITY_MOVEMENT,
      location: { ...a.position },
      round: w.tick,
      tick: w.tick,
      sources: { ...CAPACITY_SOURCES },
      unit: EXERTION_UNIT,
      reward: 'none',
      ...data,
      visual: {
        component: CAPACITY_ID,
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
  if (e?.type === type) e.interface = CAPACITY_ID;
}

/** Closes a run once: unstarted rounds cost nothing; nothing is refunded or undone; fatigue
 * stays as it is. Interruptions (death, injury, failed checks) and stops have their own events. */
export function capacityClose(
  w: V7World,
  a: V7Actor,
  r: CapacityRun,
  status: 'stopped' | 'completed',
  reason: string,
  cause: string,
  extra: V7Data = {},
): void {
  r.status = status;
  r.stopReason = reason;
  r.pending = null;
  const interrupted = !['stop', 'goal', 'ceiling'].includes(cause),
    evaluation = capacityEvaluation(r);
  capacityEvent(
    w,
    a,
    interrupted ? CAPACITY_EVENTS.interrupted : CAPACITY_EVENTS.stopped,
    `Capacity-checked run ${interrupted ? 'interrupted' : status === 'completed' ? 'completed' : 'stopped'}: ${reason}. ${String(r.rounds)} paid round(s) stay recorded; nothing is refunded, repeated or resumed; fatigue ${fixed(capacityFatigueOf(a))} s stays and only recovers by its rule.`,
    {
      actionId: r.actionId,
      mode: 'stop',
      status,
      cause,
      stopReason: reason,
      outcome: interrupted ? 'interrupted' : status,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      energyDebited: r.energyDebited,
      energyCredited: r.energyCredited,
      fatigue: capacityFatigueOf(a),
      paidEnergy: 0,
      evaluation,
      ...extra,
    },
    { state: interrupted ? 'interrupted' : status },
  );
}

function pendingNow(w: V7World, a: V7Actor): CapacityPending | null {
  if (!w.revisions.includes(CAPACITY_REVISION)) return null;
  const p = capacityRecord(a)?.run?.pending;
  return p && p.tick === w.tick ? p : null;
}

/** The heat of this round's committed debit, the debit's only conversion: added after the
 * ordinary update (the input, the same round without the effort) at controlled-exertion@1's
 * 0.35/3 a unit, never above 34. Its input is returned unchanged otherwise. */
export function capacityExertionHeat(
  w: V7World,
  a: V7Actor,
  temperature: number,
): number {
  const p = pendingNow(w, a);
  if (p?.kind !== 'effort' || p.heatTick === w.tick) return temperature;
  const full = round(EXERTION.heatPerEnergy * p.debit),
    heat = round(Math.max(0, Math.min(full, EXERTION.hot - temperature)));
  p.ordinary = round(temperature);
  p.heat = heat;
  p.capped = heat < full - 1e-9;
  p.heatTick = w.tick;
  return round(temperature + heat);
}

/** After the whole body update: applies the fatigue recovery of a round without vigorous bouts,
 * then settles a round committed this round (its step, measurement and the run's stop rules,
 * those of bounded-metabolic-rewarming@1). Adds no heat and changes no vital. */
export function capacityAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(CAPACITY_REVISION)) return;
  const rec = capacityRecord(a);
  if (!rec) return;
  const f = rec.fatigue;
  if (
    f.seconds > 0 &&
    f.lastEffortTick !== w.tick &&
    f.recoveredTick !== w.tick
  ) {
    const recovered = round(
      Math.min(f.seconds, CAPACITY_MODEL.recoveryPerRound),
    );
    f.seconds = round(f.seconds - recovered);
    f.recoveredTotal = round(f.recoveredTotal + recovered);
    f.recoveredTick = w.tick;
  }
  const r = rec.run,
    p = r?.pending;
  if (r && p && p.tick === w.tick && r.settledTick !== w.tick) {
    if (p.kind === 'recovery') p.fatigueAfter = f.seconds;
    settle(w, a, r, p);
  }
}

function settle(
  w: V7World,
  a: V7Actor,
  r: CapacityRun,
  p: CapacityPending,
): void {
  r.settledTick = w.tick;
  r.pending = null;
  const effort = p.kind === 'effort',
    t = thermoRecord(a)?.lastStep,
    own = t?.tick === w.tick,
    reserveHeat = own ? t.generatedHeat : 0,
    reserveDebit = own ? t.reserveDebit : 0,
    post = rewarmingVitals(a),
    heat = effort ? (p.heat ?? 0) : 0,
    ordinary = effort
      ? (p.ordinary ?? round(post.body - reserveHeat))
      : round(post.body - reserveHeat),
    net = round(post.body - p.pre.body),
    versusOrdinary = round(post.body - ordinary),
    healthChange = round(post.health - p.pre.health),
    climate = forestClimate(w, a.position),
    classification = boundedClass(
      net,
      effort ? versusOrdinary - reserveHeat : 0,
    );
  const step: RewarmingStep = {
    n: p.n,
    kind: p.kind,
    tick: w.tick,
    references: {
      operation: effort ? CAPACITY_ID : REST_REFERENCE.operation,
      handler: effort ? `long.${CAPACITY_ID}` : REST_REFERENCE.handler,
      revision: effort ? CAPACITY_REVISION : REST_REFERENCE.revision,
      underlying: null,
      conversion: CAPACITY_SOURCES.conversion,
      bodyUpdate: BODY_REFERENCE.revision,
      reserveControl: THERMO_REVISION,
      controller: CAPACITY_REVISION,
      cycleRules: REWARMING_REVISION,
    },
    pre: p.pre,
    ordinary,
    post,
    debit: p.debit,
    credit: p.credit,
    heat,
    capped: p.capped,
    reserveHeat,
    reserveDebit,
    contributions: {
      ordinaryUpdate: round(ordinary - p.pre.body),
      workloadHeat: heat,
      reserveHeat,
      hunger: round(post.satiety - p.pre.satiety),
      energy: {
        workloadDebit: p.debit,
        reserveDebit,
        restCredit: p.credit,
      },
      restReading: p.restData,
      residual: round(post.body - ordinary - heat - reserveHeat),
    },
    netChange: net,
    versusOrdinary,
    healthChange,
    reserveChange: round(post.energy - p.pre.energy),
    classification,
    air: climate.temperature,
    indoor: climate.indoor,
    fatigue: {
      before: p.fatigueBefore,
      after: p.fatigueAfter,
      workSeconds: p.workSeconds,
    },
    conditions: {
      place: { ...a.position },
      exposure: climate.indoor ? 'inside' : 'outdoors',
    },
  };
  r.steps = [...r.steps, step].slice(-CAPACITY.keepSteps);
  const evaluation = capacityEvaluation(r),
    warmed = classification === 'actual warming';
  capacityEvent(
    w,
    a,
    effort ? CAPACITY_EVENTS.measured : CAPACITY_EVENTS.recovered,
    effort
      ? `Measured effort round ${String(p.n)}: ${fixed(p.debit)} energy spent once on ${fixed(p.workSeconds)} s of stepping bouts. Body ${fixed(p.pre.body)} before; ${fixed(ordinary)} after the ordinary update without the effort; +${fixed(heat)} exertion heat${p.capped ? ' (limited at 34)' : ''}${reserveHeat ? `, +${fixed(reserveHeat)} reserve heat` : ''}; ${fixed(post.body)} after; net ${signed(net)}: ${classification}. Fatigue ${fixed(p.fatigueAfter)} of ${String(CAPACITY_MODEL.fatigueLimit)} s; health ${signed(healthChange)}.`
      : `Measured rest round ${String(p.n)}: +${fixed(p.credit)} energy from rest (to ${fixed(post.energy)})${reserveHeat ? `, +${fixed(reserveHeat)} reserve heat` : ''}. Body ${fixed(p.pre.body)} to ${fixed(post.body)} (net ${signed(net)}: ${classification}); satiety ${signed(post.satiety - p.pre.satiety)}; health ${signed(healthChange)}. No effort, no exertion heat.`,
    {
      actionId: r.actionId,
      mode: effort ? 'effort' : 'recover',
      completion: 'measured',
      outcome: classification,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      step,
      debit: p.debit,
      credit: p.credit,
      exertionHeat: heat,
      capLimitedHeat: p.capped
        ? round(EXERTION.heatPerEnergy * p.debit - heat)
        : 0,
      reserveHeat,
      ordinaryCounterfactual: ordinary,
      netChange: net,
      healthChange,
      fatigue: p.fatigueAfter,
      classification,
      resolution: CAPACITY.resolution,
      evaluation,
    },
    {
      state: effort ? 'effort-measured' : 'recovered',
      heatShown: heat > 0,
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
    ...(post.energy < CAPACITY.stopReserve ? ['energy below 10'] : []),
    ...(effort && net <= CAPACITY.resolution
      ? ['a non-warming effort round (net change not above 0.001)']
      : []),
  ];
  if (dangers.length)
    capacityClose(
      w,
      a,
      r,
      'stopped',
      `stopped on ${dangers.join(', ')}`,
      'danger',
      { dangers },
    );
  else if (r.goal !== null && post.body >= r.goal - 1e-9)
    capacityClose(
      w,
      a,
      r,
      'completed',
      `the goal of ${String(r.goal)} was reached`,
      'goal',
    );
  else if (r.rounds >= r.roundCeiling)
    capacityClose(
      w,
      a,
      r,
      'completed',
      `the round ceiling of ${String(r.roundCeiling)} was reached`,
      'ceiling',
    );
  else {
    r.status = 'paused';
    capacityEvent(
      w,
      a,
      CAPACITY_EVENTS.paused,
      `Paused after round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: continue (effort) or recover (rest) needs your new command and fresh checks; stop ends it. Nothing runs by itself.`,
      {
        actionId: r.actionId,
        mode: effort ? 'effort' : 'recover',
        status: 'paused',
        outcome: 'paused',
        progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
        energyDebited: r.energyDebited,
        energyCeiling: r.energyCeiling,
        fatigue: p.fatigueAfter,
        evaluation,
      },
      { state: 'paused' },
    );
  }
}
