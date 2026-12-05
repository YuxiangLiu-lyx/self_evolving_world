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
import { forestClimate } from './forest-climate.js';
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
  CAPACITY as P,
  CAPACITY_ID,
  CAPACITY_MODEL,
  CAPACITY_REVISION,
  CAPACITY_STATE,
  capacityClose,
  capacityDown,
  capacityEvaluation,
  capacityEvent,
  capacityFatigueOf,
  capacityLimit,
  capacityOpen,
  capacityRecord,
  capacityRoom,
} from './long-ex27-capacity-exertion-physics.js';
import type {
  CapacityRecord,
  CapacityRun,
} from './long-ex27-capacity-exertion-physics.js';
import {
  capacityEvaluate,
  capacityRecover,
  capacitySafety,
  capacitySettleStale,
  capacityStop,
} from './long-ex27-capacity-exertion.js';
import {
  SUSTAINED_EVENTS as EVENTS,
  SUSTAINED_ID as ID,
  SUSTAINED_MODE as MODE,
  SUSTAINED_REVISION as REVISION,
  SUSTAINED_STATE as STATE,
  SUSTAINED_UNAVAILABLE,
  sustainedAccrual,
  sustainedEvaluation,
  sustainedLabel,
  sustainedLimit,
  sustainedMet,
  sustainedPhase,
  sustainedRecord,
  sustainedRun,
} from './long-ex27-sustained-exertion-physics.js';
import type { SustainedRecord } from './long-ex27-sustained-exertion-physics.js';

/** ex27: capacity-bounded sustained work. A general operation for the actor's own body that adds
 * one movement mode, steady stepping in place, to the run ledger of
 * capacity-checked-stationary-exertion@1 and runs it with that revision's code: its fresh safety
 * checks, 0.5 m room check, run record, persistent fatigue, heat hook (the debit's only
 * conversion, controlled-exertion@1's 0.35/3 a unit), settling and stop rules, recovery through
 * exactly one forest.rest round, cycle evaluation and stop. New here: the mode's published
 * capacity rule (long-ex27-sustained-exertion-physics.ts), the commit of its rounds and the
 * labelling of their events. */

const HANDLER = `long.${ID}`;
const MODES = [
  'assess',
  'trial',
  'continue',
  'recover',
  'evaluate',
  'stop',
] as const;
const KEEP_RUNS = 6;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const idOf = (w: V7World, a: V7Actor) => `${a.id}:${ID}:${String(w.tick)}`;

/** The ledger's event helper with this operation's names; confers nothing. */
function emit(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  visual: V7Data,
): void {
  capacityEvent(
    w,
    a,
    type,
    description,
    {
      operation: ID,
      revision: REVISION,
      capacityRule: REVISION,
      ledger: CAPACITY_REVISION,
      movement: MODE,
      sustainedMode: MODE,
      ...data,
    },
    {
      component: ID,
      phase: sustainedPhase(type),
      warmingShown: false,
      sustainabilityShown: false,
      ...visual,
    },
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
}

function refuse(
  c: V7ActionContext,
  mode: string,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  emit(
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

/** An injury in the last round's body update (the person's own remembered events) or this
 * round so far. */
function injuredRecently(w: V7World, a: V7Actor): boolean {
  return (
    (a.memory.important ?? []).some(
      (e) => e.type === 'injured' && e.tick >= w.tick - 1,
    ) ||
    w.events.some(
      (e) => e.type === 'injured' && e.actor === a.id && e.tick === w.tick,
    )
  );
}

/** The mode's capacity checks of a debit now; they never close a run by themselves. */
function capacityChecks(
  w: V7World,
  a: V7Actor,
  debit: number,
): { limit: V7Data; permitted: number; exhausted: boolean; failed: string[] } {
  const limit = sustainedLimit(w, capacityFatigueOf(a)),
    permitted = Number((limit.energy as V7Data).permitted),
    fatigue = limit.fatigue as V7Data,
    exhausted = permitted < P.minimum;
  return {
    limit,
    permitted,
    exhausted,
    failed: [
      ...(!w.revisions.includes(CAPACITY_REVISION)
        ? [`${CAPACITY_REVISION}, whose ledger and hooks run these rounds`]
        : []),
      ...(debit < P.minimum - 1e-9
        ? [
            `a debit of at least 1.61 (asked ${shown(debit)}): up to 1.6 is moderate stepping, not relabelled here`,
          ]
        : []),
      ...(exhausted
        ? [
            `fatigue capacity: ${shown(Number(fatigue.room))} s of room left of ${String(CAPACITY_MODEL.fatigueLimit)} (fatigue ${shown(Number(fatigue.seconds))} s); it recovers ${String(CAPACITY_MODEL.recoveryPerRound)} s a round without effort`,
          ]
        : debit > permitted + 1e-9
          ? [
              `the permitted debit now: at most ${shown(permitted)} (asked ${shown(debit)})`,
            ]
          : []),
    ],
  };
}

function freshChecks(
  w: V7World,
  a: V7Actor,
  debit: number,
  floor: number,
  p: RewarmingPreview | null,
  run: CapacityRun | null,
): string[] {
  return [
    ...(injuredRecently(w, a) ? ['no new injury'] : []),
    ...capacitySafety(w, a, debit, floor, p, run),
  ];
}

/** A modelled effort round and the following rest round from the preview; labelled, never a
 * result. */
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
      "modelled, not observed: this round's ordinary update on a discarded copy plus the debit at 0.35/3 a unit; the rest round taken as the same ordinary change",
    debit,
    heat,
    effortRoundNet: round(p.ordinary + heat - p.before),
    effortAndRestNet: round(2 * (p.ordinary - p.before) + heat),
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
    p = rewarmingPreview(w, a),
    cap = capacityChecks(w, a, P.minimum),
    debit = cap.permitted,
    failedNow = [
      ...capacityChecks(w, a, Math.max(debit, P.minimum)).failed,
      ...freshChecks(w, a, Math.max(debit, P.minimum), P.reserve, p, null),
    ],
    room = capacityRoom(w, a) ?? 'clear now',
    vigorous = capacityLimit(w, capacityFatigueOf(a)),
    model = modelled(p, debit);
  emit(
    w,
    a,
    EVENTS.assessed,
    `Assessment without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, energy ${shown(a.vitals.energy)}, satiety ${shown(a.vitals.satiety)}, air ${shown(climate.temperature)}; this round is previewed (modelled) to ${p ? shown(p.ordinary) : 'unknown'} without effort. Steady stepping: ${debit >= P.minimum ? `at most ${shown(debit)} energy for the whole 1080 s round (${shown(sustainedMet(w, debit))} MET, fatigue +${shown(sustainedAccrual(w, debit))} s)` : 'none now (fatigue)'}; fatigue ${shown(capacityFatigueOf(a))} of ${String(CAPACITY_MODEL.fatigueLimit)} s. Modelled effort and rest pair: ${typeof model.effortAndRestNet === 'number' ? shown(model.effortAndRestNet) : 'unknown'}. Free room of 0.5 m: ${room}. ${failedNow.length ? `Not allowed now: ${failedNow.join('; ')}.` : 'Allowed now.'} A dated report, not clearance.`,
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
      room,
      rule: cap.limit,
      permitted: debit,
      vigorousIntervals: {
        revision: CAPACITY_REVISION,
        permitted: Number(vigorous.permitted),
        fatigueAccruedAtMost: Number(vigorous.workSecondsAllowed),
      },
      unavailable: SUSTAINED_UNAVAILABLE.map((x) => ({ ...x })),
      preview: rewarmingPreviewData(p),
      modelledCycle: model,
      failedChecks: failedNow,
      allowedNow: failedNow.length === 0,
      openRun: capacityRecord(a)?.run
        ? {
            actionId: capacityRecord(a)?.run?.actionId ?? null,
            status: capacityRecord(a)?.run?.status ?? null,
          }
        : null,
      recovery: {
        ...REST_REFERENCE,
        note: 'its credit and cap are measured when it runs; no rate is assumed',
      },
      completion: 'assessed',
      dated: w.tick,
      paidEnergy: P.observe,
    },
    { state: 'assessed' },
  );
  return { complete: true, writes: [] };
}

function ownRecord(a: V7Actor): SustainedRecord {
  const rec = sustainedRecord(a) ?? {
    operation: ID,
    revision: REVISION,
    actor: a.id,
    runs: [],
    committedTick: null,
    committedKind: null,
    labelledTick: null,
  };
  a.extensionState[STATE] = rec;
  return rec;
}

/** One effort round of steady stepping: the debit once, its fatigue, the ledger's pending
 * record; the ledger's hooks add the heat and settle it in this round's body update. */
function commitEffort(
  c: V7ActionContext,
  rec: CapacityRecord,
  r: CapacityRun,
  debit: number,
  mode: string,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    pre = rewarmingVitals(a),
    limit = sustainedLimit(w, rec.fatigue.seconds),
    seconds = Number((limit.duration as V7Data).effortSeconds),
    accrual = sustainedAccrual(w, debit),
    before = rec.fatigue.seconds,
    after = round(Math.min(CAPACITY_MODEL.fatigueLimit, before + accrual));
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
    workSeconds: seconds,
    fatigueBefore: before,
    fatigueAfter: after,
    ordinary: null,
    heat: null,
    capped: false,
    heatTick: null,
    restData: null,
  };
  rec.run = r;
  a.extensionState[CAPACITY_STATE] = rec;
  const own = ownRecord(a);
  if (!own.runs.includes(r.actionId))
    own.runs = [...own.runs, r.actionId].slice(-KEEP_RUNS);
  own.committedTick = w.tick;
  own.committedKind = 'effort';
  const met = sustainedMet(w, debit);
  emit(
    w,
    a,
    EVENTS.started,
    `Effort round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: steady stepping in place for the whole ${String(seconds)} s at ${shown(met)} MET; ${shown(debit)} energy spent once (kept ${shown(a.vitals.energy)}). Fatigue ${shown(before)} to ${shown(after)} of ${String(CAPACITY_MODEL.fatigueLimit)} s. Heat and measurement follow this round's body update.`,
    {
      actionId: r.actionId,
      mode,
      outcome: 'started',
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      disclosed: {
        debit,
        intensity: met,
        elapsedEffortSeconds: seconds,
        fatigueAccrual: accrual,
        heatAtMost: round(debit * EXERTION.heatPerEnergy),
        floor: r.floor,
      },
      before: pre,
      fatigue: { before, after, limit: CAPACITY_MODEL.fatigueLimit },
      energyDebited: r.energyDebited,
      energyCeiling: r.energyCeiling,
      paidEnergy: debit,
    },
    {
      state: 'effort',
      animate: true,
      motion: 'steady stepping in place',
      displacement: 0,
      footprint: round(a.radius + CAPACITY_MODEL.clearance),
    },
  );
  return { complete: true, writes: [] };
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

/** The requested movement, if any, is this mode; anything else is refused before cost. */
function movementFailed(raw: unknown): string[] {
  if (raw === undefined || raw === MODE) return [];
  const name = v7String(raw, 'movement'),
    known = SUSTAINED_UNAVAILABLE.find((x) => x.mode === name);
  return [
    known
      ? `${name} is unavailable: ${known.reason}`
      : `movement is ${MODE}; vigorous intervals belong to ${CAPACITY_REVISION} and moderate stepping is not relabelled`,
  ];
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    moved = movementFailed(args.movement);
  if (moved.length) return refuse(c, 'trial', moved);
  const old = capacityRecord(a);
  capacitySettleStale(w, a, old?.run ?? null);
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
    ...freshChecks(w, a, energy, floor, rewarmingPreview(w, a), null),
  ];
  if (failed.length)
    return refuse(c, 'trial', failed, {
      requested: { energy, energyCeiling, roundCeiling, floor, goal },
    });
  const rec: CapacityRecord = old ?? {
      operation: CAPACITY_ID,
      revision: CAPACITY_REVISION,
      actor: a.id,
      fatigue: {
        seconds: 0,
        limit: CAPACITY_MODEL.fatigueLimit,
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
    movement: MODE,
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

/** This operation's paused run, or the reason there is none. */
function pausedRun(
  c: V7ActionContext,
  mode: string,
): { rec: CapacityRecord | null; r: CapacityRun | null; failed: string[] } {
  const { world: w, actor: a } = c,
    rec = capacityRecord(a);
  capacitySettleStale(w, a, rec?.run ?? null);
  const r = sustainedRun(a);
  return r?.status === 'paused' && rec
    ? { rec, r, failed: [] }
    : {
        rec,
        r: null,
        failed: [
          `a paused run of this operation to ${mode} (start one with trial; a closed run does not resume)`,
        ],
      };
}

function proceed(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    moved = movementFailed(args.movement);
  if (moved.length) return refuse(c, 'continue', moved);
  const { rec, r, failed } = pausedRun(c, 'continue');
  if (!rec || !r) return refuse(c, 'continue', failed);
  const cap = capacityChecks(w, a, P.minimum),
    energy = capacityDown(
      numberArg(
        args.energy,
        'energy',
        0,
        3,
        cap.exhausted ? r.energy : Math.min(r.energy, cap.permitted),
      ),
    ),
    from = w.events.length;
  // A reserve or capacity limit, or any failed fresh check, closes the run with nothing spent.
  const unsafe = [
    ...(cap.exhausted ? capacityChecks(w, a, energy).failed : []),
    ...freshChecks(w, a, energy, r.floor, rewarmingPreview(w, a), r),
  ];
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
    sustainedLabel(w, a, from, r);
    return { complete: true, writes: [] };
  }
  const limits = [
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
  return commitEffort(c, rec, r, energy, 'continue');
}

function recover(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    { r, failed } = pausedRun(c, 'recover');
  if (!r) return refuse(c, 'recover', failed);
  const from = w.events.length;
  capacityRecover(c);
  if (r.pending?.kind === 'recovery' && r.pending.tick === w.tick) {
    const own = ownRecord(a);
    own.committedTick = w.tick;
    own.committedKind = 'recovery';
  }
  sustainedLabel(w, a, from, r);
  return { complete: true, writes: [] };
}

function evaluate(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = capacityRecord(a);
  capacitySettleStale(w, a, rec?.run ?? null);
  const r = sustainedRun(a);
  if (!r)
    return refuse(c, 'evaluate', [
      'a run of this operation as your latest run in the ledger',
    ]);
  const from = w.events.length;
  capacityEvaluate(c);
  sustainedLabel(w, a, from, r);
  const e = w.events.at(-1),
    evaluation = sustainedEvaluation(r);
  if (e?.actor === a.id && e.data.actionId === r.actionId)
    e.description = `${e.description} Fatigue change by cycle: ${JSON.stringify(evaluation.fatigueChangeByCycle)}; ${typeof evaluation.sustainedLabel === 'string' ? evaluation.sustainedLabel : ''}.`;
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    open = capacityRecord(a)?.run;
  if (capacityOpen(open) && !sustainedRun(a))
    return refuse(c, 'stop', [
      `your open run ${open?.actionId ?? ''} is not one of this operation`,
    ]);
  const r = sustainedRun(a),
    from = w.events.length;
  capacityStop(c);
  sustainedLabel(w, a, from, r);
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

export const LONG_EX27_SUSTAINED_EXERTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    "Capacity-bounded sustained work: steady stepping in place for whole rounds within a published intensity, duration and fatigue rule, run in single checked rounds in the existing capacity-checked run ledger, alternated with real rest, measured against the same round without effort and evaluated from observed cycles with each cycle's fatigue balance.",
  reuse: {
    experiment:
      "capacity-checked-stationary-exertion@1 (long.capacity-checked-stationary-exertion: its run ledger and persistent fatigue state, fresh safety checks, 0.5 m room check, heat hook capacityExertionHeat as the debit's only conversion, settling, stop rules, recover through forest.rest, evaluate, stop and onDeath; its anchor of a 1080 s round and navigate's 1.6-energy round as 3.5 MET, fatigue limit 1800 s and recovery 360 s); controlled-exertion@1 (0.35/3 a unit, 7 and 34 lines, 0.001 resolution); bounded-metabolic-rewarming@1 (preview, cycle verdict, ceilings of 8 energy and 1-8 rounds); foundation-forest@1 forest.rest and forestPhysiology, unchanged",
    source:
      'long-ex27-capacity-exertion-physics.ts (CAPACITY, CAPACITY_MODEL, capacityLimit, capacityRoom, capacityEvent, capacityEvaluation, capacityDown, capacityRecord); long-ex27-capacity-exertion.ts (pure added exports: capacitySafety, capacityRecover, capacityEvaluate, capacityStop, capacitySettleStale); long-ex27-metabolic-rewarming.ts (rewarmingPreview); long-ex27-exertion-physics.ts (EXERTION); forest-environment.ts (one labelling hook gated on this revision)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited or required. New: the steady stepping mode, its capacity rule, the commit of its rounds and the labels on its events.',
  },
  abilities: [
    {
      id: ID,
      name: 'Capacity-bounded sustained work',
      function:
        'Checked whole rounds of steady stepping in place for your own body within a published intensity, duration and fatigue rule, measured against the same round without effort and alternated with rest.',
      equivalence: 'body:stationary-exertion:steady-whole-round:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          movement: { type: 'string', enum: [MODE] },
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
        'Study: 2 rounds, no energy. Each mode takes one round. assess: 0.2 energy; needs alive, health 20+, energy 15.2+; reports vitals, air, room, the rule, a modelled preview and failed checks. trial: energy (1.61 to the permitted debit, to 0.01), energyCeiling (max 8), roundCeiling (1-8, default 2), floor (15-40), goal; one effort round. continue: another; recover: one rest round; evaluate, stop: free. Rule: the whole 1080 s round of steady stepping at one intensity; debit = 1.6 x (MET - 1) / 2.5; fatigue + 1080 x (MET - 3.5) / 2.5 s, shared with the vigorous intervals (limit 1800, minus 360 a round without effort); one round may not add more than 360, so at most 4.33 MET, 2.13 energy, less as fatigue fills. Continuous vigorous stepping is unavailable. Before each effort round: alive, health 20+, no new injury, body 7 to below 34, satiety above 0, floor kept after the debit, fatigue room, ceilings, next ordinary update not predicted below 7, 0.5 m free room (no wall, solid, water or person). A failed check refuses before cost; on continue it closes the run free.',
      effects:
        'An effort round debits once and moves nobody; after the ordinary update it adds 0.35/3 degree per unit, never above 34 (capped part reported), its only conversion. Fatigue persists; stop never resets it. Rest gives what rest gives then. Each round records before, the ordinary result, debit or credit, heat, after, net, satiety, health, fatigue, mode and sources, classed actual warming, reduced cooling, unchanged or cooling (0.001). Death, injury, body outside 7-34, energy below 10, a capacity limit or a non-warming effort round closes the run; goal or round ceiling completes it; else it pauses. evaluate: 2+ observed effort-rest cycles with no fall in body or energy, no injury and no fatigue rise are necessary evidence for those conditions only. No refund, food, shelter, health or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The started event never carries a qualified flag: this operation earns no milestone.
      practiceEvidence: EVENTS.started,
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
    // The ledger's own onDeath (registered earlier) closes an open run; this labels it.
    const r = sustainedRun(a);
    if (!r) return;
    let from = w.events.length;
    while (from > 0 && w.events[from - 1]?.tick === w.tick) from -= 1;
    sustainedLabel(w, a, from, r);
  },
};
