import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Clone,
  v7Json,
  v7Number,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import { v7Interior } from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { FOREST_BASE } from './forest-foundation.js';
import { openRemember } from './open-foundation.js';
import { LONG_EX27_EXERTION, room } from './long-ex27-exertion.js';
import { EXERTION, exertionJobs } from './long-ex27-exertion-physics.js';
import { LONG_EX27_BOUNDED_EXERTION } from './long-ex27-bounded-exertion.js';
import {
  boundedCapacity,
  boundedClass,
  boundedRecord,
} from './long-ex27-bounded-exertion-physics.js';
import { thermoRecord } from './long-ex27-thermoregulation-physics.js';
import {
  REST_REFERENCE,
  REWARMING as P,
  REWARMING_EVENTS as EVENTS,
  REWARMING_ID as ID,
  REWARMING_MISSING,
  REWARMING_REVISION as REVISION,
  REWARMING_STATE as STATE,
  REWARMING_WORKLOADS as W,
  REWARMING_WORKLOAD_IDS,
  rewarmingClose,
  rewarmingEvaluation,
  rewarmingEvent,
  rewarmingRecord,
  rewarmingVitals,
} from './long-ex27-metabolic-rewarming-physics.js';
import type {
  RewarmingRecord,
  RewarmingWorkload,
} from './long-ex27-metabolic-rewarming-physics.js';

/** ex27: bounded metabolic rewarming. A general controller for the actor's own body with assess,
 * trial, continue, recover and stop modes. It invents no workload and no heat: an effort round is
 * exactly one call of an implemented stationary workload's own handler (controlled-exertion@1 for
 * gentle limbs or stepping, bounded-measured-exertion@1 for moderate stepping), whose own checks,
 * debit and gated heat hook act once; a recovery round is exactly one call of forest.rest. The
 * controller adds fresh checks before any cost (including a preview of the ordinary update on a
 * discarded copy), ceilings, stops and the execution record; the hook in
 * long-ex27-metabolic-rewarming-physics.ts only settles that record after the body update. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'trial', 'continue', 'recover', 'stop'] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
/** Rounded down to the 0.01 energy step, so a debit never exceeds its bound. */
const down = (x: number) =>
  x <= 0 ? 0 : round(Math.floor(round(x / P.step)) * P.step);
const isOpen = (r: RewarmingRecord | null): r is RewarmingRecord =>
  r?.status === 'paused' || r?.status === 'running';

const handlerOf = (k: RewarmingWorkload) =>
  (W[k].operation === LONG_EX27_EXERTION.id
    ? LONG_EX27_EXERTION
    : LONG_EX27_BOUNDED_EXERTION
  ).handlers[W[k].handler];

function workloadOf(raw: unknown): RewarmingWorkload {
  const name = v7String(raw, 'workload');
  const k = REWARMING_WORKLOAD_IDS.find((x) => x === name);
  if (!k)
    throw new Error(
      `workload is ${REWARMING_WORKLOAD_IDS.join(', ')}; no other workload is implemented. Nothing was spent.`,
    );
  return k;
}

/** The largest debit of one round of a workload: its own bound (moderate stepping is further
 * bounded by navigate's unloaded round, boundedCapacity). */
function capacity(w: V7World, k: RewarmingWorkload): number {
  if (k !== 'moderate-stepping') return W[k].max;
  const c = boundedCapacity(w, 'stepping');
  return typeof c.limit === 'number' ? Math.min(W[k].max, c.limit) : 0;
}

/** Referenced operations that this world lacks; any one fails before cost. */
function references(w: V7World, k: RewarmingWorkload | null): string[] {
  const rest = w.abilities.find((x) => x.id === REST_REFERENCE.operation);
  return [
    ...(k && (!w.revisions.includes(W[k].revision) || !handlerOf(k))
      ? [`${W[k].revision} (${W[k].handler}) is not installed here`]
      : []),
    ...(rest?.handler !== REST_REFERENCE.handler ||
    !FOREST_BASE.handlers[REST_REFERENCE.handler]
      ? [`${REST_REFERENCE.handler} of ${REST_REFERENCE.revision} is missing`]
      : []),
  ];
}

interface Preview {
  before: number;
  ordinary: number;
  change: number;
  crossing: boolean;
}
/** This round's ordinary body update without any workload, on a discarded copy: the body after
 * it and before any reserve heat, and whether cold damage is predicted. */
function preview(w: V7World, a: V7Actor): Preview | null {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  const before = round(me.vitals.temperature);
  forestPhysiology(copy, me);
  const t = thermoRecord(me)?.lastStep,
    ordinary =
      t && t.tick === copy.tick
        ? t.counterfactual.temperature
        : round(me.vitals.temperature),
    cold = copy.events.some(
      (e) =>
        e.type === 'injured' && e.actor === me.id && Number(e.data.thermal) > 0,
    );
  return {
    before,
    ordinary,
    change: round(ordinary - before),
    crossing: ordinary < EXERTION.cold || cold,
  };
}
const previewData = (p: Preview | null): V7Data =>
  p
    ? {
        label:
          "modelled: this round's ordinary update without any workload on a discarded copy, before reserve heat",
        before: p.before,
        ordinary: p.ordinary,
        change: p.change,
        coldDamagePredicted: p.crossing,
      }
    : { label: 'unavailable' };

/** The body, place and run checks of an effort round, fresh; every failed one is listed. */
function effortChecks(
  w: V7World,
  a: V7Actor,
  k: RewarmingWorkload,
  debit: number,
  p: Preview | null,
  last: RewarmingRecord | null,
): string[] {
  const v = a.vitals,
    spec = W[k],
    keep = Math.max(P.reserve, spec.keep),
    clearance = room(w, a, spec.movement),
    lastHealth = last?.steps.at(-1)?.post.health,
    gentle = exertionJobs(w).find(
      (j) =>
        j.owner === a.id && (j.status === 'active' || j.status === 'paused'),
    );
  return [
    ...references(w, k),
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
    ...(v.energy - debit < keep - 1e-8
      ? [
          `at least ${String(keep)} energy kept after the ${shown(debit)} debit (now ${shown(v.energy)})`,
        ]
      : []),
    ...(v.energy < spec.before - 1e-8
      ? [
          `at least ${String(spec.before)} energy before a gentle round (now ${shown(v.energy)})`,
        ]
      : []),
    ...(clearance ? [`clearance: ${clearance}`] : []),
    ...(!p
      ? ['a preview of the next ordinary update']
      : p.crossing
        ? [
            `the next ordinary update is predicted to take the body below 7 before any workload heat (to ${shown(p.ordinary)})`,
          ]
        : []),
    ...(gentle && spec.operation === W['gentle-limbs'].operation
      ? [
          `your own controlled-exertion action ${gentle.id} is still open: continue or stop it first`,
        ]
      : []),
  ];
}
function rangeChecks(
  w: V7World,
  k: RewarmingWorkload,
  debit: number,
): string[] {
  const cap = capacity(w, k);
  return debit < W[k].min - 1e-9 || debit > cap + 1e-9
    ? [
        `this round's energy within ${String(W[k].min)} to ${shown(cap)} for ${k} (asked ${shown(debit)})`,
      ]
    : [];
}

function refuse(
  c: V7ActionContext,
  mode: string,
  workload: string | null,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  rewarmingEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before any cost (${mode}): ${failed.join('; ')}. Nothing was spent; no workload ran and no warming happened.`,
    {
      actionId: `${c.actor.id}:${ID}:${String(c.world.tick)}`,
      mode,
      workload,
      failedChecks: failed,
      paidEnergy: 0,
      ...extra,
    },
    { state: 'refused' },
  );
  return { complete: true, writes: [] };
}

/** A workload's real limits and fresh checks now, with a labelled preview. */
function workloadReport(
  w: V7World,
  a: V7Actor,
  k: RewarmingWorkload,
  p: Preview | null,
): V7Data {
  const spec = W[k],
    cap = capacity(w, k),
    failed = effortChecks(w, a, k, cap, p, null),
    heat = round(
      Math.max(
        0,
        Math.min(
          cap * EXERTION.heatPerEnergy,
          EXERTION.hot - (p?.ordinary ?? a.vitals.temperature),
        ),
      ),
    ),
    net = p ? round(p.ordinary + heat - a.vitals.temperature) : null;
  return {
    operation: spec.revision,
    handler: spec.handler,
    heatHook: spec.heatHook,
    movement: spec.movement,
    energyPerRound: { min: spec.min, max: cap },
    keeps: Math.max(P.reserve, spec.keep),
    needsBefore: spec.before,
    heatPerEnergy: round(EXERTION.heatPerEnergy),
    heatAtMost: heat,
    clearanceMargin: EXERTION.room[spec.movement],
    clearance: room(w, a, spec.movement) ?? 'clear now',
    previewNet: net,
    previewClass:
      net === null ? null : `preview only: ${boundedClass(net, heat)}`,
    failedChecks: failed,
    allowedNow: failed.length === 0,
  };
}

/** bounded-measured-exertion@1's own reason that moderate limb-only work is unavailable. */
function limbsMissing(w: V7World): string {
  const m = boundedCapacity(w, 'limbs').missing;
  return typeof m === 'string' ? m : 'no moderate limb-only rule';
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const failed = [
    ...(a.vitals.health <= 0 ? ['alive'] : []),
    ...(a.vitals.health < P.health
      ? [`health at least 20 (now ${shown(a.vitals.health)})`]
      : []),
    ...(a.vitals.energy < P.reserve + P.observe - 1e-8
      ? [`at least 10.2 energy (now ${shown(a.vitals.energy)})`]
      : []),
    ...references(w, null),
  ];
  if (failed.length) return refuse(c, 'assess', null, failed);
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    p = preview(w, a),
    workloads: V7Data = {};
  for (const k of REWARMING_WORKLOAD_IDS)
    workloads[k] = workloadReport(w, a, k, p);
  const allowed = REWARMING_WORKLOAD_IDS.filter(
    (k) => (workloads[k] as V7Data).allowedNow === true,
  );
  const findings: V7Data = {
    body: a.vitals.temperature,
    health: a.vitals.health,
    energy: a.vitals.energy,
    satiety: a.vitals.satiety,
    air: climate.temperature,
    indoor: climate.indoor,
    enclosure: inside[0]?.id ?? null,
    preview: previewData(p),
    allowedNow: allowed,
  };
  openRemember(c, {
    key: `${ID}:assessment`,
    subject: ID,
    property: 'rewarming workloads allowed now',
    value: v7Json(findings),
    method: 'own body, air and free room, read without exertion',
    condition: `${climate.indoor ? 'inside' : 'outside'}, air ${shown(climate.temperature)}; no workload performed`,
    verified: false,
  });
  rewarmingEvent(
    w,
    a,
    EVENTS.assessed,
    `Assessment without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, health ${shown(a.vitals.health)}, energy ${shown(a.vitals.energy)}, air ${shown(climate.temperature)}; without a workload this round is previewed to ${p ? shown(p.ordinary) : 'unknown'}. Allowed now: ${allowed.length ? allowed.join(', ') : 'none'}. Higher-output or shivering work is not implemented. A dated report, not a result: every round checks again.`,
    {
      actionId: `${a.id}:${ID}:${String(w.tick)}`,
      mode: 'assess',
      ...findings,
      workloads,
      unavailable: {
        'moderate-limbs': limbsMissing(w),
        higherOutput: REWARMING_MISSING,
      },
      recovery: {
        ...REST_REFERENCE,
        note: 'its credit is measured when it runs; no rate is assumed',
      },
      dated: w.tick,
      paidEnergy: P.observe,
    },
    { state: 'assessed' },
  );
  return { complete: true, writes: [] };
}

/** One effort round: exactly one call of the workload's own handler (its checks, debit and
 * gated heat hook), then the pending execution record. */
function commitEffort(
  c: V7ActionContext,
  r: RewarmingRecord,
  debit: number,
  mode: string,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    k = r.workload,
    spec = W[k],
    h = handlerOf(k);
  if (!h) throw new Error('Missing workload handler. Nothing was spent.');
  if (r.lastTick === w.tick)
    throw new Error('This round already has a committed step.');
  const pre = rewarmingVitals(a);
  const result = h({
    ...c,
    action: {
      interface: spec.operation,
      args:
        k === 'moderate-stepping'
          ? { mode: 'trial', movement: spec.movement, energy: debit }
          : {
              mode: 'trial',
              movement: spec.movement,
              intensity: debit,
              maxRounds: 1,
            },
    },
  });
  const moderate = boundedRecord(a),
    underlying =
      k === 'moderate-stepping'
        ? moderate?.tick === w.tick && moderate.status === 'active'
          ? moderate.actionId
          : null
        : (exertionJobs(w).find(
            (j) =>
              j.owner === a.id &&
              j.status === 'active' &&
              j.effortTick === w.tick,
          )?.id ?? null),
    paid = round(pre.energy - a.vitals.energy);
  if (!underlying) {
    if (paid > 1e-9)
      throw new Error('The workload changed energy without its round.');
    return refuse(c, mode, k, [
      `${spec.revision} refused this round by its own checks (its event gives the reason)`,
    ]);
  }
  if (Math.abs(paid - debit) > 1e-7)
    throw new Error('The workload debit differs from the disclosed cost.');
  r.rounds += 1;
  r.energyDebited = round(r.energyDebited + debit);
  r.status = 'running';
  r.lastTick = w.tick;
  r.pending = {
    kind: 'effort',
    n: r.rounds,
    tick: w.tick,
    operation: spec.operation,
    handler: spec.handler,
    revision: spec.revision,
    underlying,
    pre,
    debit,
    credit: 0,
    restData: null,
  };
  a.extensionState[STATE] = r;
  rewarmingEvent(
    w,
    a,
    EVENTS.effort,
    `Effort round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: ${k} through ${spec.revision}, ${shown(debit)} energy spent once (kept ${shown(a.vitals.energy)}); its own hook adds at most ${shown(debit * EXERTION.heatPerEnergy)} degrees after the ordinary update. Measured after this round.`,
    {
      actionId: r.actionId,
      mode,
      workload: k,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      references: {
        operation: spec.operation,
        handler: spec.handler,
        revision: spec.revision,
        heatHook: spec.heatHook,
        underlying,
      },
      disclosed: {
        debit,
        heatPerEnergy: round(EXERTION.heatPerEnergy),
        heatAtMost: round(debit * EXERTION.heatPerEnergy),
        keeps: Math.max(P.reserve, spec.keep),
      },
      before: pre,
      energyDebited: r.energyDebited,
      energyCeiling: r.energyCeiling,
      paidEnergy: debit,
    },
    {
      state: 'effort',
      animate: true,
      motion:
        spec.movement === 'limbs'
          ? 'limb movement in place'
          : 'stepping in place',
      displacement: 0,
      footprint: round(a.radius + EXERTION.room[spec.movement]),
    },
  );
  return { complete: true, writes: result.writes };
}

/** Closes a run whose committed round was never measured (no body update ran for it). */
function settleStale(w: V7World, a: V7Actor, r: RewarmingRecord): boolean {
  if (r.status !== 'running' || r.lastTick === w.tick) return false;
  rewarmingClose(
    w,
    a,
    r,
    'stopped',
    'its last round was not measured',
    'unmeasured',
  );
  return true;
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    k = workloadOf(args.workload),
    energy =
      args.energy === undefined
        ? capacity(w, k)
        : down(v7Number(args.energy, 'energy', 0, W['moderate-stepping'].max)),
    energyCeiling =
      args.energyCeiling === undefined
        ? energy
        : v7Number(args.energyCeiling, 'energyCeiling', 0, P.maxEnergyCeiling),
    roundCeiling =
      args.roundCeiling === undefined
        ? P.defaultRoundCeiling
        : v7Number(args.roundCeiling, 'roundCeiling', 1, P.maxRoundCeiling),
    goal =
      args.goal === undefined || args.goal === null
        ? null
        : v7Number(args.goal, 'goal', EXERTION.cold, EXERTION.hot - 1);
  if (!Number.isInteger(roundCeiling))
    throw new Error('roundCeiling is a whole number of rounds.');
  const old = rewarmingRecord(a);
  if (old) settleStale(w, a, old);
  const failed = [
    ...(isOpen(old)
      ? [`your run ${old.actionId} is still open: continue, recover or stop it`]
      : []),
    ...rangeChecks(w, k, energy),
    ...(energy > energyCeiling + 1e-9
      ? [
          `this round's ${shown(energy)} energy within the energy ceiling ${shown(energyCeiling)}`,
        ]
      : []),
    ...(goal !== null && goal <= a.vitals.temperature
      ? [`a goal above your body now (${shown(a.vitals.temperature)})`]
      : []),
    ...effortChecks(w, a, k, energy, preview(w, a), null),
  ];
  if (failed.length)
    return refuse(c, 'trial', k, failed, {
      requested: { energy, energyCeiling, roundCeiling, goal },
    });
  const earlier = old
    ? [
        ...old.earlier,
        {
          actionId: old.actionId,
          workload: old.workload,
          status: old.status,
          stopReason: old.stopReason,
          evaluation: rewarmingEvaluation(old),
        },
      ].slice(-3)
    : [];
  const r: RewarmingRecord = {
    operation: ID,
    revision: REVISION,
    actionId: `${a.id}:${ID}:${String(w.tick)}`,
    actor: a.id,
    workload: k,
    energy,
    energyCeiling: round(energyCeiling),
    roundCeiling,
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
    earlier,
  };
  return commitEffort(c, r, energy, 'trial');
}

/** The run's limits that refuse a step without changing the run. */
function runLimits(
  c: V7ActionContext,
  mode: string,
): { r: RewarmingRecord | null; failed: string[] } {
  const { world: w, actor: a } = c,
    r = rewarmingRecord(a);
  if (r) settleStale(w, a, r);
  if (r?.status !== 'paused')
    return {
      r: null,
      failed: [
        `a paused run of yours to ${mode} (start one with trial; a stopped or completed run does not resume)`,
      ],
    };
  return {
    r,
    failed:
      r.rounds >= r.roundCeiling
        ? [`a round left under the round ceiling ${String(r.roundCeiling)}`]
        : [],
  };
}

function proceed(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    { r, failed } = runLimits(c, 'continue');
  if (!r) return refuse(c, 'continue', null, failed);
  const k = r.workload,
    energy =
      args.energy === undefined
        ? r.energy
        : down(v7Number(args.energy, 'energy', 0, W['moderate-stepping'].max)),
    limits = [
      ...failed,
      ...(args.workload !== undefined && args.workload !== k
        ? [`the run's own workload ${k}`]
        : []),
      ...rangeChecks(w, k, energy),
      ...(r.energyDebited + energy > r.energyCeiling + 1e-9
        ? [
            `${shown(energy)} energy within the energy ceiling ${shown(r.energyCeiling)} (${shown(r.energyDebited)} used)`,
          ]
        : []),
    ];
  if (limits.length)
    return refuse(c, 'continue', k, limits, {
      actionId: r.actionId,
      status: 'paused',
    });
  const unsafe = effortChecks(w, a, k, energy, preview(w, a), r);
  if (unsafe.length) {
    rewarmingClose(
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
  return commitEffort(c, r, energy, 'continue');
}

/** One recovery round: exactly one call of forest.rest after the live checks. */
function recover(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    { r, failed } = runLimits(c, 'recover');
  if (!r) return refuse(c, 'recover', null, failed);
  const limits = [...failed, ...references(w, null)];
  if (limits.length)
    return refuse(c, 'recover', null, limits, {
      actionId: r.actionId,
      status: 'paused',
    });
  const v = a.vitals,
    lastHealth = r.steps.at(-1)?.post.health,
    unsafe = [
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
  if (unsafe.length) {
    rewarmingClose(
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
  const rest = FOREST_BASE.handlers[REST_REFERENCE.handler];
  if (!rest) throw new Error('Missing rest. Nothing was spent.');
  const pre = rewarmingVitals(a),
    from = w.events.length;
  rest({ ...c, action: { interface: REST_REFERENCE.operation, args: {} } });
  const rested = w.events
      .slice(from)
      .find((e) => e.type === 'rested' && e.actor === a.id)?.data,
    credit = round(a.vitals.energy - pre.energy);
  r.rounds += 1;
  r.energyCredited = round(r.energyCredited + credit);
  r.status = 'running';
  r.lastTick = w.tick;
  r.pending = {
    kind: 'recovery',
    n: r.rounds,
    tick: w.tick,
    operation: REST_REFERENCE.operation,
    handler: REST_REFERENCE.handler,
    revision: REST_REFERENCE.revision,
    underlying: null,
    pre,
    debit: 0,
    credit,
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
  rewarmingEvent(
    w,
    a,
    EVENTS.recovery,
    `Recovery round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: rest ran once (${REST_REFERENCE.handler}) and added ${shown(credit)} energy (to ${shown(a.vitals.energy)}). No workload and no added heat; cooling and hunger are measured after this round.`,
    {
      actionId: r.actionId,
      mode: 'recover',
      workload: null,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      references: { ...REST_REFERENCE },
      before: pre,
      credit,
      paidEnergy: 0,
    },
    { state: 'recovering', motion: 'none' },
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = rewarmingRecord(a),
    last = r?.actionId ?? null;
  if (r) settleStale(w, a, r);
  if (isOpen(r)) {
    rewarmingClose(
      w,
      a,
      r,
      'stopped',
      'stopped by you; unstarted rounds are discarded at no cost',
      'stop',
    );
    return { complete: true, writes: [] };
  }
  rewarmingEvent(
    w,
    a,
    EVENTS.stopped,
    'Nothing to stop: no run of yours is open. No energy; nothing to refund, nothing resumes.',
    {
      actionId: last,
      mode: 'stop',
      status: 'nothing-open',
      cause: 'stop',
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
  if (mode === 'stop') return stop(c);
  throw new Error('mode is assess, trial, continue, recover or stop.');
}

export const LONG_EX27_METABOLIC_REWARMING: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Bounded metabolic rewarming: assess, then single checked rounds of an implemented stationary workload or of rest, each run once through its own code and measured against the same round without it, within energy and round ceilings, with stops and cycle evaluation from observed rounds.',
  reuse: {
    experiment:
      'controlled-exertion@1 (long.controlled-exertion: its trial checks, 1-energy gentle debit and exertionHeat; room); bounded-measured-exertion@1 (long.bounded-measured-exertion: its trial checks, capacity rule, debit, boundedExertionHeat and measurement, boundedClass); reserve-thermoregulation@1 (its record read, never run by this); foundation-forest@1 rest (forest.rest) and body update (forestPhysiology), unchanged; open foundation probe (the 0.2 observation)',
    source:
      'long-ex27-exertion.ts (LONG_EX27_EXERTION handler, room); long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT, exertionJobs); long-ex27-bounded-exertion.ts (LONG_EX27_BOUNDED_EXERTION handler); long-ex27-bounded-exertion-physics.ts (boundedCapacity, boundedRecord, boundedClass, BOUNDED_EXERTION); long-ex27-thermoregulation-physics.ts (thermoRecord); forest-foundation.ts (FOREST_BASE forest.rest); forest-environment.ts (forestPhysiology on discarded copies; one settling hook gated on this revision); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. The workloads and rest run through their own handlers; nothing is copied. New: the run record, fresh checks and preview, ceilings, stops, execution records and the cycle evaluation.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded metabolic rewarming',
      function:
        'Assess, then run single checked rounds of an implemented stationary workload or of rest for your own body, each measured against the same round without it, within ceilings and stops.',
      equivalence: 'body:metabolic-rewarming:bounded-work-rest:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          workload: { type: 'string', enum: [...REWARMING_WORKLOAD_IDS] },
          energy: {
            type: 'number',
            minimum: 0,
            maximum: W['moderate-stepping'].max,
          },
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
        'Study: 2 rounds. Every mode takes one round. assess: 0.2 energy; needs alive, health 20+, energy 10.2+; reports body, air, a preview of the next ordinary update and, per workload, its real limits, free room and failed checks; no effort. trial: workload, energy (the round debit, to 0.01), energyCeiling (total effort debit, at most 8; default one round), roundCeiling (paid rounds 1-8; default 2), goal (optional body temperature); one effort round. continue: one more effort round of your paused run; recover: one round of rest; stop: no energy. Workloads, each run once through its own code: gentle-limbs, gentle-stepping (controlled-exertion@1, 0.25-1 energy, 11 needed before), moderate-stepping (bounded-measured-exertion@1, 0.01-1.6 energy, keeps 15). No higher-output or shivering work is implemented. Before every effort round, fresh: alive, health 20+, body 7 to below 34, satiety above 0, 10 energy kept after the debit, free room of 0.15 m (limbs) or 0.3 m (stepping) with no wall, solid, water or person, the next ordinary update not predicted below 7, both ceilings. A failed check on trial refuses before any cost; on continue or recover it stops the run at no cost.',
      effects:
        "An effort round pays its debit once; the workload's own hook adds 0.1167 degrees per energy after the ordinary update, never above 34; nothing else is added. A rest round adds what rest gives then (base 4 x its factors, cap 40), measured. Each round records before, the ordinary result without the workload, debit or credit, heat, reserve heat, hunger, after, net, health and energy change, classed actual warming, reduced cooling, unchanged or cooling (0.001). The run stops on death, injury, body outside 7-34, energy below 10 or an effort round not above +0.001; completes at the goal or round ceiling; else pauses until you act. Cycle evaluation uses observed rounds only: a candidate needs 2+ complete effort-rest cycles with no fall in energy or body and no injury. No refund, automatic repeat, lasting heat or reward.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The measurement event never carries a qualified flag: rewarming earns no milestone.
      practiceEvidence: EVENTS.measured,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. A run keeps its workload, ceilings, goal, paid rounds and execution records; it pauses between rounds and moves only on your new command with fresh checks. Stop, a stop rule or death closes it once; unstarted rounds cost nothing.',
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
    const r = rewarmingRecord(a);
    if (!isOpen(r)) return;
    rewarmingClose(w, a, r, 'stopped', 'ended by death', 'death');
  },
};

/** Pure added exports for reuse by bounded-stationary-exertion@1; nothing above changed. */
export { preview as rewarmingPreview, previewData as rewarmingPreviewData };
export type { Preview as RewarmingPreview };
