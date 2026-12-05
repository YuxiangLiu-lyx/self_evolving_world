import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Number, v7RoundNumber, v7String } from './continuous-data.js';
import { v7Interior } from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { FOREST_BASE } from './forest-foundation.js';
import { room } from './long-ex27-exertion.js';
import { EXERTION } from './long-ex27-exertion-physics.js';
import { BOUNDED_EXERTION_REVISION } from './long-ex27-bounded-exertion-physics.js';
import {
  rewarmingPreview,
  rewarmingPreviewData,
} from './long-ex27-metabolic-rewarming.js';
import type { RewarmingPreview } from './long-ex27-metabolic-rewarming.js';
import {
  REST_REFERENCE,
  rewarmingVitals,
} from './long-ex27-metabolic-rewarming-physics.js';
import {
  STATIONARY_MISSING,
  STATIONARY_REVISION,
} from './long-ex27-stationary-exertion-physics.js';
import {
  CAPACITY as P,
  CAPACITY_EVENTS as EVENTS,
  CAPACITY_ID as ID,
  CAPACITY_MODEL as M,
  CAPACITY_MOVEMENT as MOVEMENT,
  CAPACITY_REVISION as REVISION,
  CAPACITY_STATE as STATE,
  capacityClose,
  capacityDown,
  capacityEvaluation,
  capacityEvent,
  capacityFatigueOf,
  capacityLimit,
  capacityOpen,
  capacityRecord,
  capacityRoom,
  capacityWorkFor,
} from './long-ex27-capacity-exertion-physics.js';
import type {
  CapacityRecord,
  CapacityRun,
} from './long-ex27-capacity-exertion-physics.js';

/** ex27: capacity-checked stationary exertion. A general operation for the actor's own body with
 * assess, trial, continue, recover, evaluate and stop modes, run as bounded-metabolic-rewarming@1
 * runs its workloads: one checked round per command, ceilings of at most 8 energy and 1-8 paid
 * rounds, its stop rules, step layout and observed-cycle evaluation. Its one workload, vigorous
 * stepping intervals in place, is bounded by the capacity and fatigue rule in
 * long-ex27-capacity-exertion-physics.ts; the debit's heat (controlled-exertion@1's conversion,
 * applied once by this revision's own hook) and the settling of each round act in the body
 * update. A recovery round is exactly one call of forest.rest. Moderate stepping stays
 * bounded-measured-exertion@1's and is never relabelled or raised. */

const HANDLER = `long.${ID}`;
const MODES = [
  'assess',
  'trial',
  'continue',
  'recover',
  'evaluate',
  'stop',
] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const idOf = (w: V7World, a: V7Actor) => `${a.id}:${ID}:${String(w.tick)}`;

function refuse(
  c: V7ActionContext,
  mode: string,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  capacityEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before any cost (${mode}): ${failed.join('; ')}. Nothing was spent; no stepping and no heat.`,
    {
      actionId: idOf(c.world, c.actor),
      mode,
      failedChecks: failed,
      reason: failed.join('; '),
      outcome: 'refused',
      completion: 'refused',
      debit: 0,
      exertionHeat: 0,
      paidEnergy: 0,
      ...extra,
    },
    { state: 'refused', reason: failed.join('; ') },
  );
  return { complete: true, writes: [] };
}

/** forest.rest as the world's rest ability uses it; missing pieces fail before cost. */
function restMissing(w: V7World): string[] {
  const rest = w.abilities.find((x) => x.id === REST_REFERENCE.operation);
  return rest?.handler !== REST_REFERENCE.handler ||
    !FOREST_BASE.handlers[REST_REFERENCE.handler]
    ? [`${REST_REFERENCE.handler} of ${REST_REFERENCE.revision} is missing`]
    : [];
}

/** The capacity rule's checks of a debit now: the workload's minimum and the permitted debit,
 * which fatigue lowers. These refuse without closing a run. */
function capacityChecks(
  w: V7World,
  a: V7Actor,
  debit: number,
): { limit: V7Data; permitted: number; failed: string[] } {
  const limit = capacityLimit(w, capacityFatigueOf(a)),
    permitted = Number(limit.permitted),
    fatigue = limit.fatigue as V7Data;
  return {
    limit,
    permitted,
    failed: [
      ...(debit < P.minimum - 1e-9
        ? [
            `a debit of at least 1.61 (asked ${shown(debit)}): up to 1.6 is moderate stepping, ${BOUNDED_EXERTION_REVISION}'s, not relabelled here`,
          ]
        : []),
      ...(permitted < P.minimum
        ? [
            `fatigue capacity: ${shown(Number(fatigue.room))} s of vigorous bouts left of ${String(M.fatigueLimit)} (fatigue ${shown(Number(fatigue.seconds))} s), at least ${shown(Number(limit.leastWorkSeconds))} s needed; it recovers ${String(M.recoveryPerRound)} s a round without bouts`,
          ]
        : debit > permitted + 1e-9
          ? [
              `the permitted debit now: at most ${shown(permitted)} (asked ${shown(debit)})`,
            ]
          : []),
    ],
  };
}

/** The fresh safety checks of an effort round; on continue any failure closes the run. */
function safety(
  w: V7World,
  a: V7Actor,
  debit: number,
  floor: number,
  p: RewarmingPreview | null,
  run: CapacityRun | null,
): string[] {
  const v = a.vitals,
    lastHealth = run?.steps.at(-1)?.post.health,
    clearance = capacityRoom(w, a);
  return [
    ...restMissing(w),
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(lastHealth !== undefined && v.health < lastHealth - 1e-9
      ? ['no injury since the last round of this run']
      : []),
    ...(v.temperature < EXERTION.cold || v.temperature >= EXERTION.hot
      ? [`body at least 7 and below 34 (now ${shown(v.temperature)})`]
      : []),
    ...(v.satiety <= 0 ? ['satiety above 0 (now 0)'] : []),
    ...(v.energy - debit < floor - 1e-8
      ? [
          `at least ${shown(floor)} energy kept after the ${shown(debit)} debit (now ${shown(v.energy)})`,
        ]
      : []),
    ...(clearance
      ? [`free room of 0.5 m for the stepping envelope: ${clearance}`]
      : []),
    ...(!p
      ? ['a preview of the next ordinary update']
      : p.crossing
        ? [
            `the next ordinary update is predicted below 7 before any heat (to ${shown(p.ordinary)})`,
          ]
        : []),
  ];
}

/** A modelled preview of one effort round at a debit; labelled, never a result. */
function modelled(p: RewarmingPreview | null, debit: number): V7Data {
  if (!p) return { label: 'unavailable' };
  const heat = round(
    Math.max(
      0,
      Math.min(debit * EXERTION.heatPerEnergy, EXERTION.hot - p.ordinary),
    ),
  );
  return {
    label:
      'modelled, not observed: the ordinary update on a discarded copy plus the debit at 0.35/3 a unit',
    debit,
    heat,
    net: round(p.ordinary + heat - p.before),
  };
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const failed = [
    ...(a.vitals.health <= 0 ? ['alive'] : []),
    ...(a.vitals.health < P.health
      ? [`health at least 20 (now ${shown(a.vitals.health)})`]
      : []),
    ...(a.vitals.energy - P.observe < P.reserve - 1e-8
      ? [`at least 15.2 energy (now ${shown(a.vitals.energy)})`]
      : []),
  ];
  if (failed.length) return refuse(c, 'assess', failed);
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    p = rewarmingPreview(w, a),
    cap = capacityChecks(w, a, P.minimum),
    debit = cap.permitted,
    failedNow = [
      ...capacityChecks(w, a, Math.max(debit, P.minimum)).failed,
      ...safety(w, a, debit, P.reserve, p, null),
    ],
    envelope = capacityRoom(w, a) ?? 'clear now',
    open = capacityRecord(a)?.run;
  capacityEvent(
    w,
    a,
    EVENTS.assessed,
    `Assessment without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, energy ${shown(a.vitals.energy)}, satiety ${shown(a.vitals.satiety)}, air ${shown(climate.temperature)}; without effort this round is previewed (modelled) to ${p ? shown(p.ordinary) : 'unknown'}. Capacity: ${debit >= P.minimum ? `at most ${shown(debit)} energy of vigorous stepping intervals this round` : 'none now (fatigue)'}; fatigue ${shown(capacityFatigueOf(a))} of ${String(M.fatigueLimit)} s. Free room of 0.5 m: ${envelope}. ${failedNow.length ? `Not allowed now: ${failedNow.join('; ')}.` : 'Allowed now.'} A dated report, not clearance: every round checks again.`,
    {
      actionId: idOf(w, a),
      mode: 'assess',
      outcome: failedNow.length ? 'not allowed now' : 'allowed now',
      body: a.vitals.temperature,
      health: a.vitals.health,
      energy: a.vitals.energy,
      satiety: a.vitals.satiety,
      air: climate.temperature,
      indoor: climate.indoor,
      enclosure: inside[0]?.id ?? null,
      clearance: {
        envelope: { margin: M.clearance, result: envelope },
        stepping: {
          margin: EXERTION.room.stepping,
          result: room(w, a, 'stepping') ?? 'clear now',
          note: 'the 0.3 m of ordinary stepping; not enough by itself for this envelope',
        },
      },
      capacity: cap.limit,
      permitted: debit,
      preview: rewarmingPreviewData(p),
      modelledRound: modelled(p, debit),
      failedChecks: failedNow,
      allowedNow: failedNow.length === 0,
      priorFindings: {
        source: STATIONARY_REVISION,
        missing: STATIONARY_MISSING,
        now: `implemented here as ${REVISION}: per-round expenditure, envelope, effort duration and fatigue with recovery`,
      },
      openRun: open ? { actionId: open.actionId, status: open.status } : null,
      recovery: {
        ...REST_REFERENCE,
        note: 'its credit is measured when it runs; no rate is assumed',
      },
      completion: 'assessed',
      dated: w.tick,
      paidEnergy: P.observe,
    },
    { state: 'assessed' },
  );
  return { complete: true, writes: [] };
}

/** One effort round: the debit once, the fatigue of its bouts, the pending record; the heat and
 * the measurement follow in this round's body update. */
function commitEffort(
  c: V7ActionContext,
  rec: CapacityRecord,
  r: CapacityRun,
  debit: number,
  mode: string,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    pre = rewarmingVitals(a),
    work = capacityWorkFor(w, debit),
    before = rec.fatigue.seconds,
    after = round(Math.min(M.fatigueLimit, before + work));
  v7Spend(a, debit);
  a.vitals.energy = round(a.vitals.energy);
  rec.fatigue.seconds = after;
  rec.fatigue.lastEffortTick = w.tick;
  r.rounds += 1;
  r.energyDebited = round(r.energyDebited + debit);
  r.status = 'running';
  r.lastTick = w.tick;
  r.pending = {
    kind: 'effort',
    n: r.rounds,
    tick: w.tick,
    pre,
    debit,
    credit: 0,
    workSeconds: work,
    fatigueBefore: before,
    fatigueAfter: after,
    ordinary: null,
    heat: null,
    capped: false,
    heatTick: null,
    restData: null,
  };
  rec.run = r;
  a.extensionState[STATE] = rec;
  const bouts = Math.floor(
      Number((capacityLimit(w, 0).schedule as V7Data).bouts),
    ),
    perBout = round(work / Math.max(1, bouts));
  capacityEvent(
    w,
    a,
    EVENTS.started,
    `Effort round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: ${String(bouts)} bouts of ${shown(perBout)} s stepping in place at up to ${String(M.maxCadence)} steps a minute, standing between; ${shown(debit)} energy spent once (kept ${shown(a.vitals.energy)}). Fatigue ${shown(before)} to ${shown(after)} of ${String(M.fatigueLimit)} s. Heat and measurement follow this round's body update.`,
    {
      actionId: r.actionId,
      mode,
      outcome: 'started',
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      disclosed: {
        debit,
        workSeconds: work,
        bouts,
        secondsPerBout: perBout,
        cadenceAtMost: M.maxCadence,
        stepsAtMost: Math.floor((work * M.maxCadence) / 60),
        heatAtMost: round(debit * EXERTION.heatPerEnergy),
        floor: r.floor,
      },
      before: pre,
      fatigue: { before, after, limit: M.fatigueLimit },
      energyDebited: r.energyDebited,
      energyCeiling: r.energyCeiling,
      paidEnergy: debit,
    },
    {
      state: 'effort',
      animate: true,
      motion: 'vigorous stepping in place',
      displacement: 0,
      footprint: round(a.radius + M.clearance),
    },
  );
  return { complete: true, writes: [] };
}

/** Closes a run whose committed round was never measured (no body update ran for it). */
function settleStale(w: V7World, a: V7Actor, r: CapacityRun | null): void {
  if (r?.status === 'running' && r.lastTick !== w.tick)
    capacityClose(
      w,
      a,
      r,
      'stopped',
      'its last round was not measured',
      'unmeasured',
    );
}

function numberArg(
  raw: unknown,
  name: string,
  min: number,
  max: number,
  fallback: number,
): number {
  return raw === undefined ? fallback : v7Number(raw, name, min, max);
}

function movementOk(raw: unknown): void {
  if (raw !== undefined && v7String(raw, 'movement') !== MOVEMENT)
    throw new Error(
      `movement is ${MOVEMENT}; moderate stepping belongs to ${BOUNDED_EXERTION_REVISION}. Nothing was spent.`,
    );
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args;
  movementOk(args.movement);
  const old = capacityRecord(a);
  settleStale(w, a, old?.run ?? null);
  const now = capacityChecks(w, a, P.minimum).permitted,
    energy = capacityDown(
      numberArg(args.energy, 'energy', 0, 3, Math.max(now, P.minimum)),
    ),
    energyCeiling = numberArg(
      args.energyCeiling,
      'energyCeiling',
      0,
      P.maxEnergyCeiling,
      energy,
    ),
    roundCeiling = numberArg(
      args.roundCeiling,
      'roundCeiling',
      1,
      P.maxRoundCeiling,
      P.defaultRoundCeiling,
    ),
    floor = numberArg(args.floor, 'floor', P.reserve, P.maxFloor, P.reserve),
    goal =
      args.goal === undefined || args.goal === null
        ? null
        : v7Number(args.goal, 'goal', EXERTION.cold, EXERTION.hot - 1);
  if (!Number.isInteger(roundCeiling))
    throw new Error('roundCeiling is a whole number of rounds.');
  const failed = [
    ...(capacityOpen(old?.run)
      ? [
          `your run ${old?.run?.actionId ?? ''} is still open: continue, recover or stop it`,
        ]
      : []),
    ...capacityChecks(w, a, energy).failed,
    ...(energy > energyCeiling + 1e-9
      ? [
          `this round's ${shown(energy)} energy within the energy ceiling ${shown(energyCeiling)}`,
        ]
      : []),
    ...(goal !== null && goal <= a.vitals.temperature
      ? [`a goal above your body now (${shown(a.vitals.temperature)})`]
      : []),
    ...safety(w, a, energy, floor, rewarmingPreview(w, a), null),
  ];
  if (failed.length)
    return refuse(c, 'trial', failed, {
      requested: { energy, energyCeiling, roundCeiling, floor, goal },
    });
  const rec: CapacityRecord = old ?? {
      operation: ID,
      revision: REVISION,
      actor: a.id,
      fatigue: {
        seconds: 0,
        limit: M.fatigueLimit,
        lastEffortTick: null,
        recoveredTick: null,
        recoveredTotal: 0,
      },
      run: null,
      earlier: [],
    },
    last = rec.run;
  if (last)
    rec.earlier = [
      ...rec.earlier,
      {
        actionId: last.actionId,
        status: last.status,
        stopReason: last.stopReason,
        evaluation: capacityEvaluation(last),
      },
    ].slice(-P.keepEarlier);
  const r: CapacityRun = {
    actionId: idOf(w, a),
    movement: MOVEMENT,
    energy,
    energyCeiling: round(energyCeiling),
    roundCeiling,
    floor,
    goal,
    status: 'paused',
    startTick: w.tick,
    lastTick: -1,
    settledTick: null,
    rounds: 0,
    energyDebited: 0,
    energyCredited: 0,
    pending: null,
    steps: [],
    stopReason: null,
  };
  return commitEffort(c, rec, r, energy, 'trial');
}

/** The paused run of this person and the limits that refuse a round without closing it. */
function runLimits(
  c: V7ActionContext,
  mode: string,
): { rec: CapacityRecord | null; r: CapacityRun | null; failed: string[] } {
  const { world: w, actor: a } = c,
    rec = capacityRecord(a),
    r = rec?.run ?? null;
  settleStale(w, a, r);
  if (!rec || r?.status !== 'paused')
    return {
      rec,
      r: null,
      failed: [
        `a paused run of yours to ${mode} (start one with trial; a closed run does not resume)`,
      ],
    };
  return {
    rec,
    r,
    failed:
      r.rounds >= r.roundCeiling
        ? [`a round left under the round ceiling ${String(r.roundCeiling)}`]
        : [],
  };
}

function proceed(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args;
  movementOk(args.movement);
  const { rec, r, failed } = runLimits(c, 'continue');
  if (!rec || !r) return refuse(c, 'continue', failed);
  const now = capacityChecks(w, a, P.minimum).permitted,
    energy = capacityDown(
      numberArg(
        args.energy,
        'energy',
        0,
        3,
        now >= P.minimum ? Math.min(r.energy, now) : r.energy,
      ),
    ),
    limits = [
      ...failed,
      ...capacityChecks(w, a, energy).failed,
      ...(r.energyDebited + energy > r.energyCeiling + 1e-9
        ? [
            `${shown(energy)} energy within the energy ceiling ${shown(r.energyCeiling)} (${shown(r.energyDebited)} used)`,
          ]
        : []),
    ];
  if (limits.length)
    return refuse(c, 'continue', limits, {
      actionId: r.actionId,
      status: 'paused',
    });
  const unsafe = safety(w, a, energy, r.floor, rewarmingPreview(w, a), r);
  if (unsafe.length) {
    capacityClose(
      w,
      a,
      r,
      'stopped',
      `fresh check failed: ${unsafe.join('; ')}`,
      'check',
      { failedChecks: unsafe },
    );
    return { complete: true, writes: [] };
  }
  return commitEffort(c, rec, r, energy, 'continue');
}

/** One recovery round: exactly one call of forest.rest after the live checks. */
function recover(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    { r, failed } = runLimits(c, 'recover');
  if (!r) return refuse(c, 'recover', failed);
  if (failed.length)
    return refuse(c, 'recover', failed, {
      actionId: r.actionId,
      status: 'paused',
    });
  const v = a.vitals,
    lastHealth = r.steps.at(-1)?.post.health,
    unsafe = [
      ...restMissing(w),
      ...(v.health <= 0 ? ['alive'] : []),
      ...(!a.mastered.includes(REST_REFERENCE.operation)
        ? ['rest is not one of your abilities']
        : []),
      ...(lastHealth !== undefined && v.health < lastHealth - 1e-9
        ? ['no injury since the last round of this run']
        : []),
      ...(v.temperature < EXERTION.cold || v.temperature >= EXERTION.hot
        ? [`body at least 7 and below 34 (now ${shown(v.temperature)})`]
        : []),
    ];
  const rest = FOREST_BASE.handlers[REST_REFERENCE.handler];
  if (unsafe.length || !rest) {
    capacityClose(
      w,
      a,
      r,
      'stopped',
      `fresh check failed: ${unsafe.join('; ')}`,
      'check',
      { failedChecks: unsafe },
    );
    return { complete: true, writes: [] };
  }
  const pre = rewarmingVitals(a),
    from = w.events.length;
  rest({ ...c, action: { interface: REST_REFERENCE.operation, args: {} } });
  const rested = w.events
      .slice(from)
      .find((e) => e.type === 'rested' && e.actor === a.id)?.data,
    credit = round(a.vitals.energy - pre.energy),
    fatigue = capacityFatigueOf(a);
  r.rounds += 1;
  r.energyCredited = round(r.energyCredited + credit);
  r.status = 'running';
  r.lastTick = w.tick;
  r.pending = {
    kind: 'recovery',
    n: r.rounds,
    tick: w.tick,
    pre,
    debit: 0,
    credit,
    workSeconds: 0,
    fatigueBefore: fatigue,
    fatigueAfter: fatigue,
    ordinary: null,
    heat: null,
    capped: false,
    heatTick: null,
    restData: rested
      ? {
          recovered: round(Number(rested.recovered ?? 0)),
          nominal: typeof rested.nominal === 'number' ? rested.nominal : null,
          factor:
            typeof rested.mentalFactor === 'number'
              ? rested.mentalFactor
              : null,
        }
      : null,
  };
  return { complete: true, writes: [] };
}

/** The evaluation of the recorded rounds; no energy and no round is added to any record. */
function evaluate(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = capacityRecord(a),
    r = rec?.run ?? null;
  settleStale(w, a, r);
  const evaluation = capacityEvaluation(r);
  capacityEvent(
    w,
    a,
    EVENTS.evaluated,
    `Cycle evaluation from recorded rounds only (no energy): ${typeof evaluation.verdict === 'string' ? evaluation.verdict : 'nothing observed'}. Sustainability: ${typeof evaluation.sustainability === 'string' ? evaluation.sustainability : 'not established'}.`,
    {
      actionId: r?.actionId ?? null,
      mode: 'evaluate',
      status: r?.status ?? 'nothing recorded',
      outcome: evaluation.candidateCycle === true ? 'candidate' : 'none',
      evaluation,
      fatigue: capacityFatigueOf(a),
      earlier: rec?.earlier ?? [],
      completion: 'evaluated',
      paidEnergy: 0,
    },
    { state: 'evaluated' },
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = capacityRecord(a)?.run ?? null;
  settleStale(w, a, r);
  if (r && capacityOpen(r)) {
    capacityClose(
      w,
      a,
      r,
      'stopped',
      'stopped by you; unstarted rounds are discarded at no cost',
      'stop',
    );
    return { complete: true, writes: [] };
  }
  capacityEvent(
    w,
    a,
    EVENTS.stopped,
    'Nothing to stop: no run of yours is open. No energy; nothing to refund, nothing resumes.',
    {
      actionId: r?.actionId ?? null,
      mode: 'stop',
      status: 'nothing-open',
      cause: 'stop',
      outcome: 'nothing open',
      fatigue: capacityFatigueOf(a),
      paidEnergy: 0,
    },
    { state: 'nothing-open' },
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'continue') return proceed(c);
  if (mode === 'recover') return recover(c);
  if (mode === 'evaluate') return evaluate(c);
  if (mode === 'stop') return stop(c);
  throw new Error(
    'mode is assess, trial, continue, recover, evaluate or stop.',
  );
}

export const LONG_EX27_CAPACITY_EXERTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Capacity-checked stationary exertion: vigorous stepping intervals in place within a work-capacity rule (round duration, schedule, cadence, envelope) and a persistent fatigue state with recovery, run in single checked rounds alternated with real rest, measured against the same round without effort and evaluated from observed cycles.',
  reuse: {
    experiment:
      "controlled-exertion@1 (its 0.35/3 energy-to-heat conversion, 7 and 34 lines, 0.001 resolution, unit and the gated placement of heat after the ordinary update; exertionHeat itself is not called, so no debit is converted twice); bounded-measured-exertion@1 (boundedCapacity, read for navigate's 1.6 unloaded round, the anchor and the unchanged moderate bound; boundedClass; its 15 reserve, 20 health line and 0.2 observation); bounded-metabolic-rewarming@1 (assess, trial, continue, recover and stop pattern, ceilings of 8 energy and 1-8 rounds, stop rules, step layout, preview on a discarded copy, rest reference and rewarmingEvaluation); bounded-stationary-exertion@1 (its capacity findings and missing mechanism, read); reserve-thermoregulation@1 (its record read, never run); foundation-forest@1 rest (forest.rest) and body update (forestPhysiology), unchanged",
    source:
      'long-ex27-exertion.ts (room, for the 0.3 m comparison); long-ex27-exertion-physics.ts (EXERTION, EXERTION_REVISION, EXERTION_UNIT); long-ex27-bounded-exertion-physics.ts (BOUNDED_EXERTION, boundedCapacity, boundedClass); long-ex27-metabolic-rewarming.ts (rewarmingPreview, rewarmingPreviewData); long-ex27-metabolic-rewarming-physics.ts (REWARMING, REST_REFERENCE, BODY_REFERENCE, rewarmingVitals, rewarmingEvaluation, RewarmingStep); long-ex27-stationary-exertion-physics.ts (STATIONARY_MISSING); long-ex27-thermoregulation-physics.ts (thermoRecord); long-ex27-lean-to-physics.ts (LEAN_TO_KIND); forest-foundation.ts (FOREST_BASE forest.rest); forest-environment.ts (two hooks gated on this revision); continuous-geometry.ts; continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited or required. Rest runs through its own handler and the cycle verdict through its own function; nothing is copied. New: the capacity and fatigue rule, the 0.5 m envelope check, the run record, the heat and settling hooks of this workload.',
  },
  abilities: [
    {
      id: ID,
      name: 'Capacity-checked stationary exertion',
      function:
        'Checked rounds of vigorous stepping intervals in place for your own body within a work-capacity and fatigue rule, measured against the same round without effort and alternated with rest.',
      equivalence: 'body:stationary-exertion:capacity-checked-intervals:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          movement: { type: 'string', enum: [MOVEMENT] },
          energy: { type: 'number', minimum: 0, maximum: 3 },
          energyCeiling: {
            type: 'number',
            minimum: 0,
            maximum: P.maxEnergyCeiling,
          },
          roundCeiling: {
            type: 'integer',
            minimum: 1,
            maximum: P.maxRoundCeiling,
          },
          floor: { type: 'number', minimum: P.reserve, maximum: P.maxFloor },
          goal: {
            type: 'number',
            minimum: EXERTION.cold,
            maximum: EXERTION.hot - 1,
          },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 2,
      costs:
        "Study: 2 rounds, no energy. Each mode takes one round. assess: 0.2 energy; needs alive, health 20+, energy 15.2+; reports vitals, air, room, a modelled preview, capacity, fatigue and failed checks. trial: energy (round debit, 1.61 to the permitted debit, to 0.01; default that), energyCeiling (total, max 8), roundCeiling (paid rounds 1-8, default 2), floor (kept, 15-40), goal; one effort round. continue: another effort round; recover: one forest.rest round; evaluate, stop: free. Capacity: a round is 1080 s (an 80th of the day): 6 bouts of up to 120 s stepping at up to 130 steps/min (6 MET), standing between (1.3 MET), scaled to navigate's 1.6-energy round as walking (3.5 MET): at most 2.19 energy, less as fatigue fills (seconds of bouts, limit 1800, minus 360 a round without bouts). Moderate stepping (1.6) is unchanged. Before each effort round: alive, health 20+, no injury since the last round, body 7 to below 34, satiety above 0, floor kept, fatigue room, both ceilings, next ordinary update not predicted below 7, 0.5 m free room (no wall, solid, water or person), not lying in a lean-to. A failed check refuses before cost; on continue or recover it closes the run free.",
      effects:
        'An effort round debits once and moves nobody; after the ordinary update it adds 0.35/3 degree per unit of debit, never above 34 (a capped part reported), its only conversion. Fatigue rises by the seconds of bouts and persists; stop never resets it. Rest gives what rest gives then. Each round records before, the ordinary result without it, debit or credit, exertion and reserve heat apart, after, net, satiety, health, fatigue and sources, classed actual warming, reduced cooling, unchanged or cooling (0.001). Death, injury, body outside 7-34, energy below 10 or a non-warming effort round closes the run; goal or round ceiling completes it; else it pauses. evaluate: a candidate needs 2+ observed effort-rest cycles with no fall in body or energy and no injury; evidence for those conditions only. No refund, repeat, food, shelter, health or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The measurement event never carries a qualified flag: this operation earns no milestone.
      practiceEvidence: EVENTS.measured,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation; a run pauses between rounds and moves only on your new command with fresh checks. Fatigue persists across runs. Stop, a stop rule or death closes it once.',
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
    const r = capacityRecord(a)?.run;
    if (!r || !capacityOpen(r)) return;
    capacityClose(w, a, r, 'stopped', 'ended by death', 'death');
  },
};

// Pure added exports for capacity-bounded-sustained-work@1, which runs its rounds in this ledger.
export {
  recover as capacityRecover,
  evaluate as capacityEvaluate,
  stop as capacityStop,
  safety as capacitySafety,
  settleStale as capacitySettleStale,
};
