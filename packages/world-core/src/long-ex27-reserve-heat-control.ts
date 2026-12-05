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
  v7Id,
  v7Number,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import { forestClimate } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import {
  thermoRecord,
  THERMO_REVISION,
} from './long-ex27-thermoregulation-physics.js';
import {
  HEAT_CONTROL as P,
  HEAT_CONTROL_EVENTS as EVENTS,
  HEAT_CONTROL_ID as ID,
  HEAT_CONTROL_REVISION as REVISION,
  HEAT_CONTROL_STATE as STATE,
  heatControlEvent,
  heatControlFinding,
  heatControlRecord,
  reserveHeatGate,
  reserveHeatPlan,
} from './long-ex27-reserve-heat-control-physics.js';
import type { HeatControlRecord } from './long-ex27-reserve-heat-control-physics.js';

/** ex27: bounded reserve-heat control. One general operation for explicit, checked, one-round use
 * of a person's own reserve conversion (reserve-thermoregulation@1) while the body is still at or
 * above 7, with assess, trial and stop modes. Checks are fresh; a refusal spends nothing. A trial
 * is pending until the gated hook in long-ex27-reserve-heat-control-physics.ts rechecks it after
 * the ordinary update and the automatic step, then commits the debit and heat together once. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'trial', 'stop'] as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));

interface Preview {
  before: number;
  ordinary: number;
  satiety: number;
  health: number;
  injury: boolean;
  automatic: boolean;
}
/** This round's ordinary body update on a discarded copy, before any reserve heat. */
function preview(w: V7World, a: V7Actor): Preview | null {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id),
    seen = copy.events.length;
  if (!me) return null;
  const before = round(me.vitals.temperature);
  forestPhysiology(copy, me);
  const t = thermoRecord(me)?.lastStep,
    now = t && t.tick === copy.tick;
  return {
    before,
    ordinary: now ? t.counterfactual.temperature : round(me.vitals.temperature),
    satiety: round(me.vitals.satiety),
    health: round(me.vitals.health),
    injury: copy.events
      .slice(seen)
      .some((e) => e.type === 'injured' && e.actor === me.id),
    automatic: !!now && t.reserveDebit > 0,
  };
}
const previewData = (p: Preview | null): V7Data =>
  p
    ? {
        label:
          "model-derived: this round's ordinary update on a discarded copy, before any reserve heat",
        ...p,
        change: round(p.ordinary - p.before),
      }
    : { label: 'unavailable' };

/** A health loss in the person's last recorded round. */
function recentInjury(a: V7Actor): boolean {
  const r = a.experience?.recent ?? [],
    last = r.at(-1),
    prior = r.at(-2);
  return !!last && !!prior && last.health < prior.health - 1e-9;
}

/** Every failed check of a manual round now, with its planned debit and heat. */
function trialChecks(
  w: V7World,
  a: V7Actor,
  p: Preview | null,
  goal: number,
  request: number,
  floor: number,
): { failed: string[]; debit: number; heat: number; bound: string } {
  const v = a.vitals,
    gate = reserveHeatGate(w, a),
    plan = p
      ? reserveHeatPlan(p.ordinary, v.energy, goal, request, floor)
      : { debit: 0, heat: 0, bound: 'none' };
  const failed = [
    ...(gate.supported ? [] : [`unsupported: ${gate.unsupported ?? ''}`]),
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < P.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(recentInjury(a) || p?.injury
      ? ['no injury (recent or predicted)']
      : []),
    ...(request <= 0 ? ['a positive requested energy'] : []),
    ...(v.energy - floor <= 0
      ? [`energy above the ${String(floor)} floor (now ${shown(v.energy)})`]
      : []),
    ...(!p
      ? ['a preview of the ordinary update']
      : [
          ...(p.satiety < P.satiety
            ? [
                `satiety at least 10 after hunger (predicted ${shown(p.satiety)})`,
              ]
            : []),
          ...(p.ordinary < P.cold || p.automatic
            ? [
                `predicted ordinary body at least 7 (predicted ${shown(p.ordinary)}; below 7 the automatic controller acts)`,
              ]
            : []),
          ...(p.ordinary >= goal
            ? [
                `predicted ordinary body below the goal ${shown(goal)} (predicted ${shown(p.ordinary)})`,
              ]
            : []),
          ...(p.health < P.health ? ['no unsafe update predicted'] : []),
        ]),
    ...(p && plan.debit <= 0 && v.energy - floor > 0 && p.ordinary < goal
      ? ['a positive debit']
      : []),
  ];
  return { failed, ...plan };
}

function refuse(
  c: V7ActionContext,
  mode: string,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  const unsupported = failed.some((f) => f.startsWith('unsupported'));
  heatControlEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before any cost (${mode}): ${failed.join('; ')}. Nothing spent; no heat; the automatic controller is unchanged.`,
    unsupported ? 'unsupported' : 'refused',
    {
      actionId: `${c.actor.id}:${ID}:${String(c.world.tick)}`,
      mode,
      failedChecks: failed,
      states: [unsupported ? 'unsupported' : 'refused'],
      paidEnergy: 0,
      ...extra,
    },
  );
  return { complete: true, writes: [] };
}

function recordFor(a: V7Actor): HeatControlRecord {
  const r = heatControlRecord(a) ?? {
    operation: ID,
    actor: a.id,
    actionId: '',
    status: 'completed',
    tick: -1,
    goal: 0,
    request: 0,
    floor: P.reserve,
    pre: { body: 0, energy: 0, satiety: 0, health: 0 },
    preview: {},
    committedTick: null,
    debit: 0,
    heat: 0,
    stopReason: null,
    trials: 0,
    totalDebit: 0,
    totalHeat: 0,
    findings: {},
  };
  a.extensionState[STATE] = r;
  return r;
}

const goalOf = (c: V7ActionContext, fallback?: number) =>
  c.action.args.goalTemperature === undefined && fallback !== undefined
    ? fallback
    : v7Number(
        c.action.args.goalTemperature,
        'goalTemperature',
        P.cold,
        P.maxGoal,
      );
const requestOf = (c: V7ActionContext, fallback?: number) =>
  c.action.args.energy === undefined && fallback !== undefined
    ? fallback
    : v7Number(c.action.args.energy, 'energy', 0, P.maxRequest);
const floorOf = (c: V7ActionContext) =>
  c.action.args.floor === undefined
    ? P.reserve
    : v7Number(c.action.args.floor, 'floor', P.reserve, 40);

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const goal = goalOf(c, P.maxGoal),
    request = requestOf(c, P.maxDebit),
    floor = floorOf(c);
  if (
    a.vitals.health <= 0 ||
    a.vitals.health < P.health ||
    a.vitals.energy - P.observe < P.reserve - 1e-8
  )
    return refuse(c, 'assess', [
      `assessment needs life, health at least 20 and 0.2 energy above the 15 kept (health ${shown(a.vitals.health)}, energy ${shown(a.vitals.energy)})`,
    ]);
  v7Spend(a, P.observe);
  a.vitals.energy = round(a.vitals.energy);
  const climate = forestClimate(w, a.position),
    gate = reserveHeatGate(w, a),
    p = preview(w, a),
    t = trialChecks(w, a, p, goal, request, floor),
    automatic = thermoRecord(a),
    available = t.failed.length === 0;
  heatControlEvent(
    w,
    a,
    EVENTS.assessment,
    `Reserve-heat assessment (0.2 energy): body ${shown(a.vitals.temperature)}, air ${shown(climate.temperature)}, energy ${shown(a.vitals.energy)}, satiety ${shown(a.vitals.satiety)}, health ${shown(a.vitals.health)}. Ordinary update preview ${p ? `${shown(p.ordinary)} (model-derived)` : 'unavailable'}. Manual activation ${gate.supported ? gate.activation : `unsupported (${gate.unsupported ?? ''})`}. Trial with goal ${shown(goal)}, request ${shown(request)}, floor ${shown(floor)}: ${available ? `allowed now, debit ${shown(t.debit)} for ${shown(t.heat)} heat` : `not now (${t.failed.join('; ')})`}. A dated report, not clearance and not heat.`,
    gate.supported ? 'completed' : 'unsupported',
    {
      actionId: `${a.id}:${ID}:${String(w.tick)}`,
      mode: 'assess',
      goal,
      body: a.vitals.temperature,
      energy: a.vitals.energy,
      satiety: a.vitals.satiety,
      health: a.vitals.health,
      air: climate.temperature,
      indoor: climate.indoor,
      preview: previewData(p),
      reserves: {
        energyAboveFloor: round(Math.max(0, a.vitals.energy - floor)),
        satietyAfterHunger: p?.satiety ?? null,
        debitNow: t.debit,
        heatNow: t.heat,
        bound: t.bound,
      },
      controller: {
        revision: THERMO_REVISION,
        learned: a.mastered.includes('reserve-thermoregulation'),
        state: automatic?.state ?? 'inactive',
        automaticPredicted: p?.automatic ?? false,
      },
      gate,
      activation: available ? 'available now' : 'not now',
      failedChecks: t.failed,
      costs: {
        assess: P.observe,
        trial:
          'the debit only (at most 0.5); hunger stays 0.9 a round; no satiety debit',
      },
      states: [gate.supported ? 'completed' : 'unsupported'],
      paidEnergy: P.observe,
      dated: w.tick,
    },
  );
  heatControlFinding(
    w,
    a,
    recordFor(a),
    `activation:${gate.supported ? 'supported from 7' : 'unsupported'}`,
    w.events.at(-1)?.id,
  );
  return { complete: true, writes: [] };
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const goal = goalOf(c),
    request = requestOf(c),
    floor = floorOf(c);
  const prior = heatControlRecord(a);
  if (prior?.status === 'pending' && prior.tick === w.tick)
    return refuse(c, 'trial', ['one trial a round']);
  const p = preview(w, a),
    t = trialChecks(w, a, p, goal, request, floor);
  if (t.failed.length || !p)
    return refuse(c, 'trial', t.failed, { goal, request, floor });
  const r = recordFor(a);
  Object.assign(r, {
    actionId: v7Id(w, 'reserve-heat'),
    status: 'pending',
    tick: w.tick,
    goal,
    request,
    floor,
    pre: {
      body: round(a.vitals.temperature),
      energy: round(a.vitals.energy),
      satiety: round(a.vitals.satiety),
      health: round(a.vitals.health),
    },
    preview: previewData(p),
    committedTick: null,
    debit: 0,
    heat: 0,
    stopReason: null,
  });
  heatControlEvent(
    w,
    a,
    EVENTS.pending,
    `Reserve-heat trial accepted (goal ${shown(goal)}, request ${shown(request)}, floor ${shown(floor)}): planned debit ${shown(t.debit)} for ${shown(t.heat)} heat. Nothing spent yet; it is rechecked after this round's ordinary update and commits once or not at all.`,
    'pending',
    {
      actionId: r.actionId,
      mode: 'trial',
      goal,
      request,
      floor,
      planned: { debit: t.debit, heat: t.heat, bound: t.bound },
      preview: r.preview,
      states: ['pending'],
      paidEnergy: 0,
    },
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = heatControlRecord(a);
  heatControlEvent(
    w,
    a,
    EVENTS.stop,
    'Stopped: no manual reserve-heat round is open (a trial ends in its own round). No energy; nothing to refund; nothing resumes. The automatic controller is unchanged.',
    'completed',
    {
      actionId: r?.actionId ?? null,
      mode: 'stop',
      lastOutcome: r?.status ?? null,
      states: ['completed'],
      paidEnergy: 0,
    },
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'stop') return stop(c);
  throw new Error('mode is assess, trial or stop.');
}

export const LONG_EX27_RESERVE_HEAT_CONTROL: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    "Bounded reserve-heat control: explicit, checked, one-round use of a person's own reserve conversion (reserve-thermoregulation@1) while the body is still at or above 7, sharing one per-round reserve-heat ledger with the automatic controller.",
  reuse: {
    experiment:
      'reserve-thermoregulation@1 (handler long.reserve-thermoregulation, body:involuntary-thermoregulation:reserve-powered:1): its conversion THERMO.heatPerEnergy with efficiency 1, its 0.5 output ceiling, its 1e-8 rounding, its blocked() safety check and restedThisRound, and its record as the automatic ledger entry; its threshold, ceiling and behaviour unchanged. controlled-exertion@1: the 7 and 34 lines and the 0.001 resolution. open foundation probe: the 0.2 observation. foundation-forest@1 forestPhysiology: the ordinary update, unchanged.',
    source:
      'long-ex27-thermoregulation-physics.ts (THERMO, THERMO_ID, THERMO_REVISION, thermoRecord; blocked and restedThisRound, now exported, nothing else changed); long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT); forest-environment.ts (forestPhysiology on discarded copies; one hook after the automatic step, gated on this revision and a round pending now); continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the activation gate, the shared ledger, the manual checks, the single commit, the measurement and the result record.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded reserve-heat control',
      function:
        'Explicitly release a small, checked share of your own energy reserve as body heat for one round while you are still at 7 or warmer, using the reserve conversion your body already has.',
      equivalence: 'body:reserve-heat-control:manual-bounded:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          goalTemperature: {
            type: 'number',
            minimum: P.cold,
            maximum: P.maxGoal,
          },
          energy: { type: 'number', minimum: 0, maximum: P.maxRequest },
          floor: { type: 'number', minimum: P.reserve, maximum: 40 },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. Each mode takes 1 round. assess: 0.2 energy (alive, health 20+, 15 kept); reports body, air, a model-derived preview of the ordinary update, reserves, the automatic controller, the activation gate, costs and failed checks; not clearance, no heat. trial (goalTemperature up to 9, energy as an upper bound, floor 15+): needs reserve-thermoregulation learned, alive, health 20+, no injury, energy above the floor (rest this round not counted), satiety 10+ after hunger, predicted ordinary body 7+ and below the goal. Debit = min(energy, 0.5, energy above the floor, (goal - ordinary body)/0.1167). No satiety debit; hunger stays 0.9 a round. stop: free. A failed check spends nothing.',
      effects:
        "After the round's ordinary update and the automatic controller, checks run again; then the debit and debit x 0.1167 degrees of heat commit together once, never above the goal or 34 (at most +0.058). Only one reserve-heat step a round: if the automatic controller acted, nothing is added. Events give before, the ordinary result (model-derived), automatic heat, debit, heat, after, hunger, health and net change, outcome and stop reason. Stops at the goal, the floor, injury or death; one round only, no repeat, catch-up or refund. No food, health or energy is created; earlier damage stays.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The trial event never carries a qualified flag: reserve spending earns no milestone.
      practiceEvidence: EVENTS.trial,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. A trial is checked, then rechecked after the ordinary update, and commits its debit and heat together once or not at all; it ends in its round. A new trial is a new checked action.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [
    {
      id: `result:${ID}`,
      name: 'Verified reserve-heat result',
      equivalence: 'information:reserve-heat-control:verified-result:1',
      event: EVENTS.verified,
      interface: ID,
      conditions: [{ path: 'newFinding', comparison: 'eq', value: true }],
      amount: P.award,
      cap: P.award,
      duration: 20,
      mode: 'linear',
      repetition: 'refresh',
      cooldown: 1,
      rationale:
        'A completed measurement newly establishing your activation limit or a trial result: at most 0.04 per distinct result, falling 0.002 a round; repeats, requests, study and spending earn nothing.',
      revision: REVISION,
    },
  ],
  visualComponents: [],
  events: Object.values(EVENTS),
  onDeath(w, a) {
    const r = heatControlRecord(a);
    if (r?.status !== 'pending') return;
    r.status = 'interrupted';
    r.stopReason = 'death';
    heatControlEvent(
      w,
      a,
      EVENTS.trial,
      'Reserve-heat trial ended by death before commitment: no debit, no heat, no refund.',
      'interrupted',
      {
        actionId: r.actionId,
        mode: 'trial',
        goal: r.goal,
        outcome: 'interrupted',
        stopReason: 'death',
        states: ['interrupted'],
      },
    );
  },
};
