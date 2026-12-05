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
  STATIONARY as P,
  STATIONARY_EVENTS as EVENTS,
  STATIONARY_ID as ID,
  STATIONARY_MISSING,
  STATIONARY_REVISION as REVISION,
  STATIONARY_STATE as STATE,
  STATIONARY_WORKLOAD as WORKLOAD,
  stationaryCapacity,
  stationaryClose,
  stationaryEvaluation,
  stationaryEvent,
  stationaryOpen,
  stationaryRecord,
} from './long-ex27-stationary-exertion-physics.js';
import type { StationaryRecord } from './long-ex27-stationary-exertion-physics.js';

/** ex27: bounded stationary exertion. One general operation for a higher-output workload in place
 * with assess, trial, recover, evaluate and stop modes. Its capacity inspection
 * (stationaryCapacity) finds no represented per-round muscular capacity above navigate's
 * 1.6-energy round for unloaded movement in place, so the trial is an explicit, free refusal that
 * names the missing mechanism: no debit, no heat, no movement, and moderate stepping is never
 * relabelled. assess reports fresh readings, actual clearance (room), the next ordinary update
 * (bounded-metabolic-rewarming@1's preview on a discarded copy) and every failed check; recover is
 * exactly one call of forest.rest, settled after the body update by the hook in
 * long-ex27-stationary-exertion-physics.ts; evaluate reads recorded rounds only. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'trial', 'recover', 'evaluate', 'stop'] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const idOf = (w: V7World, a: V7Actor) => `${a.id}:${ID}:${String(w.tick)}`;

function refuse(
  c: V7ActionContext,
  mode: string,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  stationaryEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before any cost (${mode}): ${failed.join('; ')}. Nothing was spent; nothing ran.`,
    {
      actionId: idOf(c.world, c.actor),
      mode,
      failedChecks: failed,
      completion: 'refused',
      stopReason: 'failed checks',
      paidEnergy: 0,
      ...extra,
    },
    { state: 'refused' },
  );
  return { complete: true, writes: [] };
}

/** Every failed check of a higher-output effort round now, fresh; the capacity always fails. */
function trialChecks(
  w: V7World,
  a: V7Actor,
  p: RewarmingPreview | null,
  floor: number,
): string[] {
  const v = a.vitals,
    clearance = room(w, a, 'stepping');
  return [
    `a validated capacity rule: unresolved (missing ${STATIONARY_MISSING})`,
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(v.health < 100
      ? [`no existing injury (health ${shown(v.health)})`]
      : []),
    ...(v.temperature < EXERTION.cold || v.temperature >= EXERTION.hot
      ? [`body at least 7 and below 34 (now ${shown(v.temperature)})`]
      : []),
    ...(v.satiety <= 0 ? ['satiety above 0 (now 0)'] : []),
    ...(v.energy - P.step < floor - 1e-8
      ? [`energy above the ${shown(floor)} kept (now ${shown(v.energy)})`]
      : []),
    ...(clearance ? [`clearance of at least 0.3 m: ${clearance}`] : []),
    ...(!p
      ? ['a preview of the next ordinary update']
      : p.crossing
        ? [
            `the next ordinary update is predicted below 7 (to ${shown(p.ordinary)})`,
          ]
        : []),
  ];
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
    capacity = stationaryCapacity(w),
    failedNow = trialChecks(w, a, p, P.reserve),
    stepping = room(w, a, 'stepping') ?? 'clear now',
    clearance: V7Data = {
      stepping: { margin: EXERTION.room.stepping, result: stepping },
      limbs: {
        margin: EXERTION.room.limbs,
        result: room(w, a, 'limbs') ?? 'clear now',
      },
      larger: 'none defined: no larger movement is validated',
    };
  stationaryEvent(
    w,
    a,
    EVENTS.assessed,
    `Workload assessment without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, energy ${shown(a.vitals.energy)}, satiety ${shown(a.vitals.satiety)}, air ${shown(climate.temperature)}; without effort this round is previewed to ${p ? shown(p.ordinary) : 'unknown'}. Higher-output effort in place: unavailable, capacity unresolved (missing ${STATIONARY_MISSING}). A 3-energy round stays unresolved and 3.5 disabled. Stepping clearance: ${stepping}. A dated report: every round checks again.`,
    {
      actionId: idOf(w, a),
      mode: 'assess',
      body: a.vitals.temperature,
      health: a.vitals.health,
      energy: a.vitals.energy,
      satiety: a.vitals.satiety,
      air: climate.temperature,
      indoor: climate.indoor,
      enclosure: inside[0]?.id ?? null,
      clearance,
      capacity,
      preview: rewarmingPreviewData(p),
      trialAvailable: false,
      failedChecks: failedNow,
      recovery: {
        ...REST_REFERENCE,
        note: 'its credit is measured when it runs; no rate is assumed',
      },
      completion: 'assessed',
      dated: w.tick,
      paidEnergy: P.observe,
    },
    { state: 'unavailable' },
  );
  return { complete: true, writes: [] };
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    name = v7String(args.workload ?? WORKLOAD, 'workload');
  if (name !== WORKLOAD)
    throw new Error(
      `workload is ${WORKLOAD}; moderate stepping belongs to bounded-measured-exertion@1 and is not relabelled here. Nothing was spent.`,
    );
  if (args.duration !== undefined && args.duration !== 1)
    throw new Error('duration is exactly one effort round. Nothing was spent.');
  const energy =
      args.energy === undefined
        ? P.maxDebit
        : v7Number(args.energy, 'energy', 0, P.maxDebit),
    floor =
      args.floor === undefined
        ? P.reserve
        : v7Number(args.floor, 'floor', P.reserve, P.maxFloor),
    goal =
      args.goal === undefined || args.goal === null
        ? null
        : v7Number(args.goal, 'goal', EXERTION.cold, EXERTION.hot - 1),
    failed = [
      ...trialChecks(w, a, rewarmingPreview(w, a), floor),
      ...(goal !== null && goal <= a.vitals.temperature
        ? [`a goal above your body now (${shown(a.vitals.temperature)})`]
        : []),
    ];
  stationaryEvent(
    w,
    a,
    EVENTS.effort,
    `Higher-output effort unavailable: ${failed.join('; ')}. No energy was spent, no movement was made and no heat was added; nothing continues.`,
    {
      actionId: idOf(w, a),
      mode: 'trial',
      requested: { energy, floor, goal },
      capacity: stationaryCapacity(w),
      failedChecks: failed,
      debit: 0,
      grossHeat: 0,
      reserveHeat: 0,
      comparator: null,
      netChange: null,
      healthChange: 0,
      completion: 'not started',
      stopReason: 'the capacity is unresolved',
      paidEnergy: 0,
    },
    { state: 'unavailable' },
  );
  return { complete: true, writes: [] };
}

/** Closes a record whose committed round was never settled (no body update ran for it). */
function settleStale(w: V7World, a: V7Actor, r: StationaryRecord | null): void {
  if (r?.status === 'running' && r.lastTick !== w.tick)
    stationaryClose(w, a, r, 'its last round was not measured', 'unmeasured');
}

/** One recovery round: exactly one call of forest.rest after the live checks. */
function recover(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    old = stationaryRecord(a);
  settleStale(w, a, old);
  const ability = w.abilities.find((x) => x.id === REST_REFERENCE.operation),
    rest = FOREST_BASE.handlers[REST_REFERENCE.handler],
    failed = [
      ...(a.vitals.health <= 0 ? ['alive'] : []),
      ...(!a.mastered.includes(REST_REFERENCE.operation)
        ? ['rest is not one of your abilities']
        : []),
      ...(ability?.handler !== REST_REFERENCE.handler || !rest
        ? [`${REST_REFERENCE.handler} of ${REST_REFERENCE.revision} is missing`]
        : []),
      ...(old?.lastTick === w.tick
        ? ['one round of this operation already ran this round']
        : []),
    ];
  if (failed.length || !rest) return refuse(c, 'recover', failed);
  const r: StationaryRecord =
    old && stationaryOpen(old)
      ? old
      : {
          operation: ID,
          revision: REVISION,
          actionId: idOf(w, a),
          actor: a.id,
          workload: WORKLOAD,
          status: 'paused',
          startTick: w.tick,
          lastTick: -1,
          settledTick: null,
          rounds: 0,
          energyCredited: 0,
          pending: null,
          steps: [],
          stopReason: null,
          earlier: old
            ? [
                ...old.earlier,
                {
                  actionId: old.actionId,
                  status: old.status,
                  stopReason: old.stopReason,
                  evaluation: stationaryEvaluation(old),
                },
              ].slice(-P.keepEarlier)
            : [],
        };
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
    pre,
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
  a.extensionState[STATE] = r;
  stationaryEvent(
    w,
    a,
    EVENTS.rest,
    `Rest round ${String(r.rounds)}: rest ran once (${REST_REFERENCE.handler}) and added ${shown(credit)} energy (to ${shown(a.vitals.energy)}). No effort and no added heat; cooling and hunger are measured after this round.`,
    {
      actionId: r.actionId,
      mode: 'recover',
      rounds: r.rounds,
      references: { ...REST_REFERENCE },
      before: pre,
      credit,
      debit: 0,
      grossHeat: 0,
      completion: 'committed',
      paidEnergy: 0,
    },
    { state: 'recovering' },
  );
  return { complete: true, writes: [] };
}

/** The evaluation of the recorded rounds; no energy and no round is added to any record. */
function evaluate(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = stationaryRecord(a);
  settleStale(w, a, r);
  const evaluation = stationaryEvaluation(r),
    candidate = evaluation.candidateCycle === true;
  stationaryEvent(
    w,
    a,
    EVENTS.evaluated,
    `Cycle evaluation from recorded rounds only (no energy): ${typeof evaluation.verdict === 'string' ? evaluation.verdict : 'nothing observed'}. Higher-output effort is unavailable, so no effort-and-rest cycle can be recorded; nothing is called sustainable.`,
    {
      actionId: r?.actionId ?? null,
      mode: 'evaluate',
      status: r?.status ?? 'nothing recorded',
      evaluation,
      earlier: r?.earlier ?? [],
      completion: 'evaluated',
      paidEnergy: 0,
    },
    { state: 'evaluated', cycleBadge: candidate },
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = stationaryRecord(a);
  settleStale(w, a, r);
  if (r && stationaryOpen(r)) {
    stationaryClose(
      w,
      a,
      r,
      'stopped by you; nothing further runs and nothing is refunded',
      'stop',
    );
    return { complete: true, writes: [] };
  }
  stationaryEvent(
    w,
    a,
    EVENTS.stopped,
    'Nothing to stop: no record of yours is open. No energy; nothing to refund, nothing resumes.',
    {
      actionId: r?.actionId ?? null,
      mode: 'stop',
      status: 'nothing-open',
      cause: 'stop',
      completion: 'nothing open',
      stopReason: null,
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
  if (mode === 'recover') return recover(c);
  if (mode === 'evaluate') return evaluate(c);
  if (mode === 'stop') return stop(c);
  throw new Error('mode is assess, trial, recover, evaluate or stop.');
}

export const LONG_EX27_STATIONARY_EXERTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Bounded stationary exertion: a capacity inspection for a higher-output workload in place (unresolved, so its trial is an explicit free refusal), a measured assessment, real rest rounds and a cycle evaluation from recorded rounds.',
  reuse: {
    experiment:
      "controlled-exertion@1 (its 0.35/3 conversion, 7 and 34 lines, 0.3 m and 0.15 m free-room check room, 0.001 resolution and unit; its heat hook exertionHeat is never called because no effort round exists); bounded-measured-exertion@1 (boundedCapacity, read for navigate's 1.6 round and the missing limb rule, and boundedClass); bounded-metabolic-rewarming@1 (its preview of the ordinary update on a discarded copy, rest reference, step layout and rewarmingEvaluation); reserve-thermoregulation@1 (its record read, never run); foundation-forest@1 rest (forest.rest) and body update (forestPhysiology), unchanged; navigate's cost rule, read only; open foundation probe (the 0.2 observation)",
    source:
      'long-ex27-exertion.ts (room); long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT); long-ex27-bounded-exertion-physics.ts (BOUNDED_EXERTION, boundedCapacity, boundedClass); long-ex27-metabolic-rewarming.ts (rewarmingPreview and rewarmingPreviewData, pure added exports of preview and previewData); long-ex27-metabolic-rewarming-physics.ts (REST_REFERENCE, BODY_REFERENCE, REWARMING, rewarmingVitals, rewarmingEvaluation, RewarmingStep); long-ex27-thermoregulation-physics.ts (thermoRecord); forest-foundation.ts (FOREST_BASE forest.rest); continuous-kernel.ts (navigation, read only); forest-environment.ts (one settling hook gated on this revision); continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. Rest runs through its own handler and the evaluation through its own function; nothing is copied. New: the capacity inspection, the refusal that names the missing mechanism, the rest-round record and the evaluation of hunger and food between rounds.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded stationary exertion',
      function:
        'Assess a higher-output workload in place for your own body against what the world represents, record real rest rounds and evaluate recorded cycles; its effort trial stays unavailable until a capacity rule exists.',
      equivalence: 'body:stationary-exertion:higher-output-capacity:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          workload: { type: 'string', enum: [WORKLOAD] },
          energy: { type: 'number', minimum: 0, maximum: P.maxDebit },
          floor: { type: 'number', minimum: P.reserve, maximum: P.maxFloor },
          goal: {
            type: 'number',
            minimum: EXERTION.cold,
            maximum: EXERTION.hot - 1,
          },
          duration: { type: 'integer', enum: [1] },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 2,
      costs:
        "Study: 2 rounds. Every mode takes one round. assess: 0.2 energy; needs alive, health 20+, 15.2+ energy; reports body, energy, satiety, air, actual free room (0.3 m stepping, 0.15 m limbs; no larger movement is validated), the capacity result, a preview of the next ordinary update and every failed check. trial (workload higher-output-in-place, energy up to 3, floor 15-40, goal): unavailable: the world represents no capacity above navigate's 1.6-energy round for unloaded movement in place (no power limit, effort duration or fatigue state; carried-mass cost has no ceiling and no load is assumed), so it always refuses with its checks, spends nothing and moves nothing. Moderate stepping is bounded-measured-exertion@1's and is not relabelled; 3.5 is never offered. recover: one rest round through forest.rest (alive, rest known). evaluate and stop: no energy.",
      effects:
        'trial adds no heat and debits nothing. recover gives what rest gives then (base 4 x its factors, cap 40), measured after the body update: credit, before, after, net, hunger, health and any reserve heat, classed actual warming, unchanged or cooling (0.001); no credit is promised. evaluate uses recorded rounds only: a candidate cycle needs 2+ complete effort-and-rest cycles with no fall in energy or body and no injury, so none can exist now; hunger and satiety gained between rounds are reported; nothing is called sustainable. Death or injury closes the record; stop closes it free. No refund, catch-up, automatic repeat, food, item, lasting heat or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The measured rest event never carries a qualified flag: this operation earns no milestone.
      practiceEvidence: EVENTS.measured,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. A record keeps its recorded rest rounds and pauses between them; it moves only on your new command with fresh checks. Stop, injury or death closes it once.',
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
    const r = stationaryRecord(a);
    if (!r || !stationaryOpen(r)) return;
    stationaryClose(w, a, r, 'ended by death', 'death');
  },
};
