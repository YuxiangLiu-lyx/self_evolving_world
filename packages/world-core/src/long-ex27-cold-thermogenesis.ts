import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Clone, v7RoundNumber } from './continuous-data.js';
import { forestPhysiology } from './forest-environment.js';
import {
  COLD_RESPONSE_REVISION,
  coldReadings,
  coldResponseReport,
} from './long-ex27-cold-response-physics.js';
import {
  THERMO_REVISION,
  restedThisRound,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';
import {
  SHIVER as P,
  SHIVER_EVENTS as EVENTS,
  SHIVER_ID as ID,
  SHIVER_MODEL as M,
  SHIVER_REVISION as REVISION,
  shiverCapacity,
  shiverClose,
  shiverDeath,
  shiverEvent,
  shiverFatigueAt,
  shiverIncompatible,
  shiverModel,
  shiverOpen,
  shiverPlan,
  shiverRecord,
  shiverRecordFor,
} from './long-ex27-cold-thermogenesis-physics.js';
import type { ShiverRun } from './long-ex27-cold-thermogenesis-physics.js';

/** ex27: stationary cold thermogenesis. One general operation for the acting body with assess,
 * trial, continue, status and stop modes. assess reuses assess-cold-response@1's cost, checks and
 * report; trial and continue each accept one checked round, which the gated hook in
 * long-ex27-cold-thermogenesis-physics.ts rechecks after the ordinary update, injury and the
 * automatic reserve step, then commits once (or ends with nothing spent) and pauses. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'trial', 'continue', 'status', 'stop'] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const idOf = (w: V7World, a: V7Actor) => `${a.id}:${ID}:${String(w.tick)}`;

interface Preview {
  before: number;
  ordinary: number;
  automaticDebit: number;
  automaticHeat: number;
  body: number;
  energy: number;
  satiety: number;
  health: number;
  coldDamage: number;
  otherInjury: number;
}
/** This round's ordinary update and automatic reserve step on a discarded copy, before any
 * supported shivering. Modelled, never a result. */
function preview(w: V7World, a: V7Actor): Preview | null {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  const before = { ...me.vitals };
  forestPhysiology(copy, me);
  const t = thermoRecord(me)?.lastStep,
    own = t?.tick === copy.tick,
    ordinary = own
      ? t.counterfactual.temperature
      : round(me.vitals.temperature),
    coldDamage = round(Math.max(0, P.cold - ordinary) * P.damage);
  return {
    before: round(before.temperature),
    ordinary,
    automaticDebit: own ? t.reserveDebit : 0,
    automaticHeat: own ? t.generatedHeat : 0,
    body: round(me.vitals.temperature),
    energy: round(me.vitals.energy - restedThisRound(copy, me)),
    satiety: round(me.vitals.satiety),
    health: round(me.vitals.health),
    coldDamage,
    otherInjury: round(
      Math.max(0, before.health - me.vitals.health - coldDamage),
    ),
  };
}
const previewData = (p: Preview | null): V7Data =>
  p
    ? {
        label:
          "modelled: this round's ordinary update and automatic reserve step on a discarded copy, without supported shivering",
        ...p,
      }
    : { label: 'unavailable' };

/** Every failed check of a supported round now, with its planned debit and heat. */
function checks(
  w: V7World,
  a: V7Actor,
  p: Preview | null,
  request: number,
  ceilingLeft: number,
  goal: number,
): { failed: string[]; plan: ReturnType<typeof shiverPlan> | null } {
  const v = a.vitals,
    c = shiverCapacity(w),
    fatigue = shiverFatigueAt(shiverRecord(a)?.fatigue, w.tick).seconds,
    plan = p
      ? shiverPlan(w, {
          body: p.body,
          automaticDebit: p.automaticDebit,
          energyAfterAutomatic: p.energy,
          fatigue,
          request,
          ceilingLeft,
          goal,
        })
      : null,
    incompatible = shiverIncompatible(w, a);
  const failed = [
    ...(!w.revisions.includes(THERMO_REVISION)
      ? [`${THERMO_REVISION} (the reused conversion) is not installed`]
      : []),
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(incompatible ? [`no incompatible action: ${incompatible}`] : []),
    ...(!p || !plan
      ? ['a preview of the ordinary update']
      : [
          ...(p.ordinary >= P.cold
            ? [
                `applicable only below 7 after the ordinary update (predicted ${shown(p.ordinary)})`,
              ]
            : []),
          ...(p.ordinary < c.minimum
            ? [
                `predicted body ${shown(p.ordinary)} below the ${String(c.minimum)} minimum, where shivering is assumed to fail`,
              ]
            : []),
          ...(p.body >= goal - 1e-9
            ? [`predicted body below the goal ${shown(goal)}`]
            : []),
          ...(p.satiety < P.satiety
            ? [
                `satiety at least 10 after hunger (predicted ${shown(p.satiety)})`,
              ]
            : []),
          ...(p.otherInjury > 1e-6 ? ['no injury beyond cold predicted'] : []),
          ...(p.health < P.health ? ['no collapse predicted'] : []),
          ...(plan.remaining <= 0
            ? [
                plan.permitted <= 0
                  ? `fatigue room (fatigue ${shown(fatigue)} of ${String(M.fatigueLimit)} s; recovers ${String(M.recoveryPerRound)} s a round without support)`
                  : `combined capacity left after the automatic step (${shown(p.automaticDebit)} of ${shown(plan.permitted)})`,
              ]
            : plan.debit <= 0
              ? [`a positive additional debit (bound: ${plan.bound})`]
              : []),
        ]),
  ];
  return { failed, plan };
}

function refuse(
  c: V7ActionContext,
  mode: string,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  shiverEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before any cost (${mode}): ${failed.join('; ')}. Nothing was spent; no shivering support and no heat. Automatic reserve thermoregulation is unchanged.`,
    {
      actionId: idOf(c.world, c.actor),
      mode,
      failedChecks: failed,
      outcome: 'refused',
      paidEnergy: 0,
      ...extra,
    },
    { phase: 'blocked', outcome: null },
  );
  return { complete: true, writes: [] };
}

/** A pending round whose body update never ran (a cut-short round): closed with nothing spent. */
function settleStale(w: V7World, a: V7Actor, r: ShiverRun | null): void {
  if (r?.status === 'pending' && r.pendingTick !== w.tick)
    shiverClose(
      w,
      a,
      r,
      'its round ended before commitment; nothing was spent',
      'interrupted',
    );
}

/** A finite positive number within its range, its default when absent, or a refusal reason. */
function positive(
  raw: unknown,
  name: string,
  max: number,
  fallback: number,
): number | string {
  if (raw === undefined || raw === null) return fallback;
  return typeof raw === 'number' &&
    Number.isFinite(raw) &&
    raw > 0 &&
    raw <= max + 1e-12
    ? raw
    : `${name} is a finite number above 0 and at most ${shown(max)}`;
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    v = a.vitals;
  const failed = [
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(v.energy + 1e-8 < P.observe + P.observeReserve
      ? [`energy at least 10.2 (now ${shown(v.energy)})`]
      : []),
  ];
  if (failed.length) return refuse(c, 'assess', failed);
  const rec = shiverRecord(a);
  settleStale(w, a, rec?.run ?? null);
  const start = coldReadings(w, a);
  v7Spend(a, P.observe);
  const base = coldResponseReport(w, a, idOf(w, a), 'assess', start, null),
    cap = shiverCapacity(w),
    p = preview(w, a),
    open = rec?.run && shiverOpen(rec.run) ? rec.run : null,
    t = checks(w, a, p, cap.capacity, P.maxEnergyCeiling, P.maxGoal),
    fatigue = shiverFatigueAt(rec?.fatigue, w.tick).seconds,
    allowed = t.failed.length === 0 && !open,
    automatic = thermoRecord(a)?.lastStep ?? null;
  shiverEvent(
    w,
    a,
    EVENTS.assessed,
    `Assessment (0.2 energy, the cold-response assessment's cost and checks): body ${shown(start.body.temperature)}, health ${shown(start.body.health)}, energy ${shown(a.vitals.energy)}, satiety ${shown(start.body.satiety)}, air ${shown(start.air)}. Without support this round is previewed (modelled) to ${p ? `${shown(p.ordinary)} after the ordinary update and ${shown(p.body)} with ${shown(p.automaticHeat)} automatic reserve heat` : 'unknown'}. Capacity: ${shown(cap.capacity)} energy a round combined, applicable from ${String(cap.minimum)} to below 7; fatigue ${shown(fatigue)} of ${String(M.fatigueLimit)} s. ${allowed && t.plan ? `A trial is allowed now: up to ${shown(t.plan.debit)} additional energy for ${shown(t.plan.heat)} heat (bound: ${t.plan.bound}).` : `No trial now: ${[...(open ? ['a run is open'] : []), ...t.failed].join('; ')}.`} A dated report, not clearance and not heat.`,
    {
      actionId: idOf(w, a),
      mode: 'assess',
      baseline: {
        revision: COLD_RESPONSE_REVISION,
        label:
          "assess-cold-response@1's readings and report code, reused; this operation's support finding is below",
        measured: base.measured ?? null,
        modelled: base.modelled ?? null,
        sources: base.sources ?? null,
        limitations: base.limitations ?? null,
      },
      reserveResponse: automatic
        ? {
            label: 'measured: your automatic reserve step in its last round',
            revision: THERMO_REVISION,
            tick: automatic.tick,
            state: automatic.state,
            debit: automatic.reserveDebit,
            heat: automatic.generatedHeat,
            ordinaryChange: automatic.ordinaryChange,
            netChange: automatic.netChange,
            result: automatic.result,
          }
        : null,
      preview: previewData(p),
      model: shiverModel(w),
      fatigue: { seconds: fatigue, limit: M.fatigueLimit },
      planned: t.plan,
      failedChecks: t.failed,
      support: allowed ? 'available now' : 'not now',
      openRun: open ? { actionId: open.actionId, status: open.status } : null,
      costs: {
        assess: P.observe,
        step: 'the additional debit only; no satiety debit; hunger stays 0.9 a round',
      },
      dated: w.tick,
      paidEnergy: P.observe,
    },
    { phase: 'assessing', outcome: null },
  );
  return { complete: true, writes: [] };
}

/** Accepts one checked round: nothing is spent until the hook commits it after the body update. */
function accept(
  c: V7ActionContext,
  r: ShiverRun,
  mode: string,
  plan: ReturnType<typeof shiverPlan>,
  p: Preview,
): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = shiverRecordFor(a);
  r.status = 'pending';
  r.pendingTick = w.tick;
  rec.run = r;
  shiverEvent(
    w,
    a,
    EVENTS.accepted,
    `Supported shivering round ${String(r.rounds + 1)} accepted (${mode}): planned ${shown(plan.debit)} additional energy for ${shown(plan.heat)} heat after a modelled ${shown(p.automaticDebit)}-energy automatic step. Nothing spent yet; rechecked after this round's ordinary update and committed once or not at all.`,
    {
      actionId: r.actionId,
      mode,
      planned: plan,
      preview: previewData(p),
      ceilings: {
        request: r.request,
        energy: r.energyCeiling,
        rounds: r.roundCeiling,
        goal: r.goal,
      },
      goal: r.goal,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      paidEnergy: 0,
    },
    { phase: 'active', outcome: null },
  );
  return { complete: true, writes: [] };
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    args = c.action.args,
    cap = shiverCapacity(w),
    rec = shiverRecord(a);
  settleStale(w, a, rec?.run ?? null);
  const request = positive(args.energy, 'energy', cap.capacity, cap.capacity),
    energyCeiling = positive(
      args.energyCeiling,
      'energyCeiling',
      P.maxEnergyCeiling,
      cap.capacity,
    ),
    roundCeiling = positive(
      args.roundCeiling,
      'roundCeiling',
      P.maxRoundCeiling,
      1,
    ),
    goal = positive(args.goal, 'goal', P.maxGoal, P.maxGoal);
  const bad = [request, energyCeiling, roundCeiling, goal].filter(
    (x): x is string => typeof x === 'string',
  );
  if (typeof roundCeiling === 'number' && !Number.isInteger(roundCeiling))
    bad.push('roundCeiling is a whole number of rounds');
  if (typeof goal === 'number' && goal <= cap.minimum)
    bad.push(`goal above the ${String(cap.minimum)} minimum`);
  if (
    bad.length ||
    typeof request !== 'number' ||
    typeof energyCeiling !== 'number' ||
    typeof roundCeiling !== 'number' ||
    typeof goal !== 'number'
  )
    return refuse(c, 'trial', bad);
  const open = rec?.run && shiverOpen(rec.run) ? rec.run : null,
    p = preview(w, a),
    t = checks(w, a, p, request, energyCeiling, goal),
    failed = [
      ...(open
        ? [`your run ${open.actionId} is still open: continue or stop it`]
        : []),
      ...t.failed,
    ];
  if (failed.length || !p || !t.plan)
    return refuse(c, 'trial', failed, {
      requested: { energy: request, energyCeiling, roundCeiling, goal },
      preview: previewData(p),
    });
  const r: ShiverRun = {
    actionId: idOf(w, a),
    status: 'pending',
    request,
    energyCeiling,
    roundCeiling,
    goal,
    startTick: w.tick,
    pendingTick: w.tick,
    rounds: 0,
    debited: 0,
    combined: 0,
    heat: 0,
    steps: [],
    stopReason: null,
  };
  return accept(c, r, 'trial', t.plan, p);
}

function proceed(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = shiverRecord(a),
    r = rec?.run ?? null;
  settleStale(w, a, r);
  if (r?.status !== 'paused')
    return refuse(c, 'continue', [
      'a paused run of yours (start one with trial; a stopped run does not resume)',
    ]);
  const limits = [
    ...(r.rounds >= r.roundCeiling ? ['a round left under the ceiling'] : []),
    ...(r.combined >= r.energyCeiling - 1e-9
      ? ['energy left under the ceiling']
      : []),
  ];
  const p = preview(w, a),
    t = checks(w, a, p, r.request, round(r.energyCeiling - r.combined), r.goal),
    failed = [...limits, ...t.failed];
  if (failed.length || !p || !t.plan) {
    shiverClose(w, a, r, `fresh check failed: ${failed.join('; ')}`, 'check', {
      failedChecks: failed,
      preview: previewData(p),
    });
    return { complete: true, writes: [] };
  }
  return accept(c, r, 'continue', t.plan, p);
}

function status(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    rec = shiverRecord(a),
    r = rec?.run ?? null;
  settleStale(w, a, r);
  const fatigue = shiverFatigueAt(rec?.fatigue, w.tick),
    last = r?.steps.at(-1) ?? null;
  shiverEvent(
    w,
    a,
    EVENTS.status,
    `Status (no energy): run ${r ? `${r.actionId} ${r.status}, ${String(r.rounds)} of ${String(r.roundCeiling)} rounds, ${shown(r.debited)} energy, ${shown(r.heat)} heat${r.stopReason ? `, stopped: ${r.stopReason}` : ''}` : 'none'}; fatigue ${shown(fatigue.seconds)} of ${String(M.fatigueLimit)} s. ${last ? `Last step: net ${shown(last.netChange)}, ${last.outcome}.` : 'No committed step.'} Nothing changed.`,
    {
      actionId: r?.actionId ?? null,
      mode: 'status',
      status: r?.status ?? 'none',
      progress: r ? { rounds: r.rounds, roundCeiling: r.roundCeiling } : null,
      debited: r?.debited ?? 0,
      heat: r?.heat ?? 0,
      goal: r?.goal ?? null,
      stopReason: r?.stopReason ?? null,
      lastStep: last,
      ledger: rec?.ledger ?? null,
      fatigue: { ...fatigue, limit: M.fatigueLimit },
      capacity: shiverCapacity(w),
      paidEnergy: 0,
    },
    {
      phase: !r
        ? 'stopped'
        : r.status === 'stopped'
          ? 'stopped'
          : r.status === 'paused'
            ? 'paused'
            : 'active',
      outcome: last?.outcome ?? null,
    },
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    r = shiverRecord(a)?.run ?? null;
  settleStale(w, a, r);
  if (r && shiverOpen(r)) {
    shiverClose(w, a, r, 'stopped by you', 'stop');
    return { complete: true, writes: [] };
  }
  shiverEvent(
    w,
    a,
    EVENTS.stopped,
    'Nothing to stop: no run of yours is open. No energy; nothing to refund; automatic reserve thermoregulation is unchanged.',
    {
      actionId: r?.actionId ?? null,
      mode: 'stop',
      cause: 'stop',
      status: 'nothing-open',
      paidEnergy: 0,
    },
    { phase: 'stopped', outcome: null },
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = c.action.args.mode;
  if (mode === 'assess') return assess(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'continue') return proceed(c);
  if (mode === 'status') return status(c);
  if (mode === 'stop') return stop(c);
  return refuse(c, typeof mode === 'string' ? mode : '', [
    `mode is one of ${MODES.join(', ')}`,
  ]);
}

export const LONG_EX27_COLD_THERMOGENESIS: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Stationary cold thermogenesis: checked, bounded support of shivering of the acting body below the cold-damage line, within a declared capacity rule (sustained output, a derived minimum temperature, fatigue and recovery) and one per-round thermoregulation ledger shared with the automatic reserve step.',
  reuse: {
    experiment:
      'assess-cold-response@1 (its 0.2 cost, living, health-20 and 10.2-energy checks, coldReadings and coldResponseReport); reserve-thermoregulation@1 (handler long.reserve-thermoregulation: THERMO.heatPerEnergy 0.1167 with efficiency 1, its body heat capacity, its blocked() check, restedThisRound and its record as the automatic ledger entry; unchanged); bounded-reserve-heat-control@1 (reserveHeatLedger, the shared per-round reserve-heat ledger); capacity-checked-stationary-exertion@1 (capacityLimit, read for the 1080 s round and the MET-to-energy anchor; its record read for an incompatible round); controlled-exertion@1 (the 7 line and 0.001 resolution); foundation-forest@1 forestPhysiology, unchanged. controlled-exertion@1 and bounded-measured-exertion@1 are not trial backends.',
    source:
      'long-ex27-cold-response-physics.ts (COLD_RESPONSE, coldReadings, coldResponseReport); long-ex27-thermoregulation-physics.ts (THERMO, blocked, restedThisRound, thermoRecord); long-ex27-reserve-heat-control-physics.ts (reserveHeatLedger); long-ex27-capacity-exertion-physics.ts (capacityLimit, CAPACITY_BASIS, capacityRecord); long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT); forest-environment.ts (forestPhysiology on discarded copies; one hook after the manual reserve-heat hook, gated on this revision and a round of this person pending now); continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited or granted. New: the shivering capacity and fatigue rule, the derived minimum temperature, the combined ledger, the checks, the single commit and the events.',
  },
  abilities: [
    {
      id: ID,
      name: 'Stationary cold thermogenesis',
      function:
        'Assess and, when checks pass, support bounded shivering of your own body below 7 without movement: your reserve is converted to heat within a stated capacity and fatigue rule, one checked round at a time.',
      equivalence: 'body:cold-thermogenesis:supported-shivering:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          energy: { type: 'number', minimum: 0, maximum: P.maxRequest },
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
          goal: { type: 'number', minimum: 6, maximum: P.maxGoal },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds, no energy. Each mode takes 1 round. assess: 0.2 energy (alive, health 20+, energy 10.2+); reports readings, a modelled preview, the automatic step, capacity, fatigue and failed checks. status: no energy. stop: free. Model: a round is 1080 s; 1 MET above rest is 0.64 energy a round; sustained shivering 2.5 x rest gives 0.96 energy a round for automatic plus additional heat together. A world degree is about 4.84 K of body temperature, so support is limited to a body from 6.381 to below 7 after the ordinary update. Fatigue: seconds at that rate, limit 10800; each round without support recovers 540. trial (energy: additional request, up to 0.96; energyCeiling: total debit counting the automatic step, default 0.96; roundCeiling 1-8, default 1; goal up to 7): needs alive, health 20+, no injury beyond cold, satiety 10+ after hunger, 10 energy kept after the whole debit (rest this round not counted), no other heat action. No satiety debit; hunger stays 0.9. A failed check spends nothing.',
      effects:
        'After the ordinary update and injury, the automatic step first; then the additional debit = min(capacity left, request, energy above 10, ceiling left), converted at 0.1167 per energy, clipped proportionately at the goal (at most 7). One ledger a round: the automatic debit and heat are counted, never charged or added twice. Events report pre-state, ordinary result, automatic and additional debit and heat apart, post-state, net change, cold damage (not undone), fatigue, ceilings and outcome (warming, reduced-cooling, unchanged, cooling). Stops on a failed check, new or deepening injury, death, reserve or fatigue limit, goal, ceiling or a round without net warming above 0.001; else pauses. continue needs fresh checks. No refund, healing, food or reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The step event never carries a qualified flag: supported shivering earns no milestone.
      practiceEvidence: EVENTS.step,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One checked round per command, committed once after the ordinary update or not at all; a run pauses between rounds and moves only on your command. Fatigue persists across runs. Stop, a stop rule or death closes it.',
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
    shiverDeath(w, a);
  },
};
