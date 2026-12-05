import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Clone, v7Id, v7RoundNumber } from './continuous-data.js';
import { forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import {
  EXERTION_REVISION,
  EXERTION_UNIT,
} from './long-ex27-exertion-physics.js';
import {
  COLD_RESPONSE,
  COLD_RESPONSE_REVISION,
  coldReadings,
} from './long-ex27-cold-response-physics.js';
import type { ColdReadings } from './long-ex27-cold-response-physics.js';
import {
  THERMO,
  THERMO_REVISION,
  thermoRecord,
  thermoRuns,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: assess and bound fasting metabolism. A general, evidence-only operation on the acting
 * body. assess and monitor read fresh body readings and report, against this world's body rules,
 * whether measured energy can support basal metabolism while starving.
 *
 * The facts, read from the authoritative code:
 * - forestPhysiology (foundation-forest@1) lowers satiety by config.hunger x dt a round (to 0),
 *   takes config.starvation health whenever satiety is 0 at the start of the round, and takes
 *   0.18 health a round per degree below 7 or above 34. The starvation loss is a fixed amount:
 *   it reads no energy, temperature, activity or deficit, so it has no basal-demand component.
 * - The body update neither reads nor debits energy. Energy is an action budget (cap
 *   config.energyCap): actions pay it (v7Spend), eating costs meal effort, and rest restores it
 *   (base.rest, config.restRecovery a round times the rest factor) at any satiety. Only eating
 *   raises satiety (v7FoodEffect).
 * - The only energy conversion is to heat (0.1167 degrees per energy: controlled-exertion@1 and
 *   reserve-thermoregulation@1, the latter blocked below satiety 10). Neither touches satiety or
 *   the starvation loss.
 * So no basal demand, unmet demand, mobilisation, conversion yield, conversion cost or
 * temperature and health applicability is represented. trial cannot be grounded and stays
 * unavailable: it refuses before any cost and names the missing facts. Nothing here changes
 * satiety, health or energy beyond the 0.2 paid, and no hook or process is added. */

const ID = 'assess-fasting-metabolism';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const REPORTS = `long:${ID}:reports`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['assess', 'trial', 'monitor', 'stop'] as const;
/** The revision of the body update and starvation rule read here. */
const BODY_REVISION = 'foundation-forest@1';
export const FASTING = {
  /** World Agent specification: 0.2 energy a paid round, keeping 10; health at least 20. */
  observe: COLD_RESPONSE.observe,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  /** forestPhysiology's thermal lines and rate. */
  cold: COLD_RESPONSE.cold,
  hot: COLD_RESPONSE.hot,
  damage: COLD_RESPONSE.damage,
  resolution: COLD_RESPONSE.resolution,
  /** No conversion is represented, so trial delivers no support: its bound is 0. */
  maxSupport: 0,
  keep: 6,
} as const;
const P = FASTING;
const EVENTS = {
  started: 'fasting-assessment-started',
  completed: 'fasting-assessment-completed',
  unresolved: 'fasting-support-unresolved',
  refused: 'fasting-assessment-refused',
  interrupted: 'fasting-assessment-interrupted',
  stopped: 'fasting-assessment-stopped',
} as const;
export const FASTING_STATUS = [
  'supported',
  'infeasible-under-stated-conditions',
  'unresolved',
] as const;
export type FastingStatus = (typeof FASTING_STATUS)[number];
/** The facts a grounded trial would need; none is represented in this world. */
export const FASTING_MISSING = [
  'a basal metabolic demand per round, with units',
  'a rule by which energy or any other represented reserve meets that demand',
  'a starvation loss that depends on unmet demand (it is a fixed loss while satiety is 0)',
  'a physiological mobilisation pathway, with its rate and limits',
  'a verified conversion yield between energy and that demand, with units',
  'conversion costs and losses',
  'the body temperature and health conditions under which mobilisation applies',
  'a represented body store (such as fat) apart from energy, satiety and health',
] as const;

interface FastingRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: 'assess' | 'monitor';
  status: 'started' | 'completed' | 'interrupted';
  tick: number;
  paidEnergy: number;
  report: string | null;
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function record(a: V7Actor): FastingRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as FastingRecord) : null;
}
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}

const units = (w: V7World) => ({
  health: 'health points of this world (0 to 100)',
  energy: `energy units of this world (an action budget, cap ${String(w.config.energyCap)}); not calories and not a body store`,
  satiety: 'satiety points of this world (0 to 100)',
  temperature: EXERTION_UNIT,
  time: 'rounds',
});
const vitalsNow = (a: V7Actor) => ({
  health: round(a.vitals.health),
  energy: round(a.vitals.energy),
  satiety: round(a.vitals.satiety),
  temperature: round(a.vitals.temperature),
});

/** The first reason a paid step may not start now, or null; read before any cost. */
function unsafe(a: V7Actor): string | null {
  const v = a.vitals;
  if (v.health <= 0) return 'you are not alive';
  if (v.health < P.collapse)
    return `your health ${shown(v.health)} is below 20: the body has collapsed`;
  if (v.energy + 1e-8 < P.observe + P.reserve)
    return `energy ${shown(v.energy)} is below 10.2: a step costs 0.2 and keeps 10`;
  return null;
}

/** The body rules as the code applies them, with this world's values. */
function rules(w: V7World): V7Data[] {
  const c = w.config;
  return [
    {
      rule: 'hunger',
      source: 'forestPhysiology',
      revision: BODY_REVISION,
      value: round(c.hunger * c.dt),
      statement: `satiety falls ${shown(c.hunger * c.dt)} a round, never below 0`,
    },
    {
      rule: 'starvation loss',
      source: 'forestPhysiology',
      revision: BODY_REVISION,
      value: c.starvation,
      statement: `health falls ${String(c.starvation)} a round whenever satiety is 0 at the start of the round; a fixed amount that reads no energy, temperature, activity or deficit`,
    },
    {
      rule: 'thermal loss',
      source: 'forestPhysiology',
      revision: BODY_REVISION,
      value: P.damage,
      statement: `health falls ${String(P.damage)} a round per degree below ${String(P.cold)} or above ${String(P.hot)}`,
    },
    {
      rule: 'energy',
      source: 'forestPhysiology, v7Spend, base.rest, v7FoodEffect',
      revision: BODY_REVISION,
      value: c.energyCap,
      statement: `the body update neither reads nor debits energy; actions and meal effort pay it and rest restores it (${String(c.restRecovery)} a round times the rest factor, cap ${String(c.energyCap)}) at any satiety`,
    },
    {
      rule: 'satiety gain',
      source: 'v7FoodEffect',
      revision: BODY_REVISION,
      value: null,
      statement:
        'only eating raises satiety (quantity times nutrition); nothing converts energy to satiety',
    },
    {
      rule: 'energy to heat',
      source: `${EXERTION_REVISION}, ${THERMO_REVISION}`,
      revision: THERMO_REVISION,
      value: THERMO.heatPerEnergy,
      statement: `about 0.1167 degrees per energy, heat only; ${THERMO_REVISION} is blocked below satiety ${String(THERMO.satietyFloor)}; neither changes satiety or the starvation loss`,
    },
  ];
}

/** This round's ordinary body update at rest from now, on a discarded copy of the world: the
 * same-round baseline without any intervention. Modelled, not measured. */
function baseline(w: V7World, a: V7Actor): V7Data | null {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id);
  if (!me) return null;
  const before = vitalsNow(me);
  forestPhysiology(copy, me);
  const after = vitalsNow(me),
    starvation = before.satiety <= 0 ? w.config.starvation : 0,
    thermal = round(
      Math.max(0, P.cold - after.temperature, after.temperature - P.hot) *
        P.damage,
    ),
    energyChange = round(after.energy - before.energy);
  return {
    label:
      "modelled: this round's ordinary body update at rest from now, on a discarded copy of the world",
    before,
    after,
    healthLoss: round(before.health - after.health),
    starvationLoss: starvation,
    thermalLoss: thermal,
    satietyDebit: round(before.satiety - after.satiety),
    energyChange,
    energyBasis:
      Math.abs(energyChange) <= P.resolution
        ? 'the ordinary update draws no energy'
        : `${THERMO_REVISION} released energy as heat; the ordinary update itself draws none`,
  };
}

/** The person's own remembered starvation injuries in the body updates from round `from`
 * (whose readings were taken before its update) up to, not including, round `to`. */
const starvedRounds = (a: V7Actor, from: number, to: number) =>
  (a.memory.important ?? []).filter(
    (e) =>
      e.type === 'injured' &&
      e.tick >= from &&
      e.tick < to &&
      /starvation/.test(e.summary),
  ).length;

/** monitor: the measured change since the person's last report of this operation. */
function change(w: V7World, a: V7Actor, now: ColdReadings): V7Data | null {
  const prev = reports(a).at(-1);
  const then = isData(prev?.readings) ? (prev.readings as ColdReadings) : null;
  if (!prev || !then) return null;
  const rounds = Math.max(1, w.tick - then.tick),
    d = (k: keyof ColdReadings['body']) => round(now.body[k] - then.body[k]);
  const remembered = starvedRounds(a, then.tick, now.tick);
  return {
    since: text(prev.report),
    from: then.tick,
    to: now.tick,
    rounds,
    health: d('health'),
    energy: d('energy'),
    satiety: d('satiety'),
    temperature: d('temperature'),
    healthPerRound: round(d('health') / rounds),
    rememberedStarvationRounds: remembered,
    modelledStarvationLoss: remembered * w.config.starvation,
    attribution:
      'measured from your own readings; energy changes include your actions and rest; nothing is attributed to metabolic support, which does not exist here',
  };
}

function sources(w: V7World, a: V7Actor, r: ColdReadings): V7Data[] {
  const thermo = thermoRecord(a);
  return [
    { id: a.id, kind: 'body', revision: `vitals at round ${String(r.tick)}` },
    ...(r.enclosure
      ? [
          {
            id: r.enclosure.id,
            kind: `enclosure now holding your body (${r.enclosure.kind})`,
            revision: r.enclosure.revision,
          },
        ]
      : []),
    {
      id: 'forestPhysiology',
      kind: 'body update rule',
      revision: BODY_REVISION,
    },
    {
      id: THERMO_REVISION,
      kind: 'reference',
      revision: w.revisions.includes(THERMO_REVISION)
        ? 'installed'
        : 'not installed',
      state: thermoRuns(w, a)
        ? `runs for you (${thermo?.state ?? 'inactive'}); blocked below satiety ${String(THERMO.satietyFloor)}; read only`
        : 'not learned by you',
    },
    {
      id: EXERTION_REVISION,
      kind: 'reference',
      revision: w.revisions.includes(EXERTION_REVISION)
        ? 'installed'
        : 'not installed',
      state: `refuses effort below ${String(P.cold)} or at satiety 0; not used here`,
    },
    {
      id: COLD_RESPONSE_REVISION,
      kind: 'reference',
      revision: 'readings layout reused',
    },
  ];
}

/** The report of one paid step: verified rules and fresh readings apart from missing facts. */
function report(
  w: V7World,
  a: V7Actor,
  actionId: string,
  mode: 'assess' | 'monitor',
  start: ColdReadings,
  energyAfterCost: number,
): V7Data {
  const starving = start.body.satiety <= 0,
    above = round(Math.max(0, energyAfterCost - P.reserve)),
    status: FastingStatus =
      above <= P.resolution
        ? 'infeasible-under-stated-conditions'
        : 'unresolved',
    c = w.config;
  return {
    report: actionId,
    actor: a.id,
    mode,
    observedAt: w.tick,
    time: w.time,
    handler: HANDLER,
    revision: REVISION,
    status,
    trial: 'unavailable',
    findings: {
      starvation: starving
        ? `active: your satiety is 0, so this round's update takes ${String(c.starvation)} health`
        : `not active now: your satiety ${shown(start.body.satiety)} is above 0`,
      energyForBasalMetabolism:
        'not represented: the body update neither reads nor debits energy',
      basalDemand: `not represented: hunger is a satiety debit of ${shown(c.hunger * c.dt)} a round, not a demand on energy`,
      unmetDemand: `not represented: the starvation loss is a fixed ${String(c.starvation)} a round at satiety 0 and has no basal-demand component`,
      mobilisation: 'not represented',
      conversionYield:
        'not represented: no rule or units relate energy to satiety or to basal demand; the heat rate is not one',
      conversionCosts: 'not represented',
      applicability:
        'not represented: the starvation loss reads no body temperature or health',
      reserve:
        above <= P.resolution
          ? 'no measured energy above the 10 floor after this cost'
          : `${fixed(above)} energy above the 10 floor after this cost, measured; whether the body could draw it for basal needs is not represented`,
      support: `unavailable: no conversion is grounded, so none is applied and the bound is ${String(P.maxSupport)}`,
    },
    verified: {
      label:
        "verified: this world's body rules as its code applies them, and your fresh readings",
      rules: rules(w),
      readings: 'readings, below',
    },
    missing: [...FASTING_MISSING],
    reserve: {
      energyBefore: start.body.energy,
      actionCost: P.observe,
      energyAfterCost: round(energyAfterCost),
      floor: P.reserve,
      aboveFloor: above,
      eligibility:
        'measured energy above the floor; not a mobilisable store, since no rule lets the body draw it',
    },
    modelled: baseline(w, a),
    change: mode === 'monitor' ? change(w, a, start) : null,
    readings: start,
    sources: sources(w, a, start),
    units: units(w),
    limitations: [
      'only your own body, the enclosure holding you now and the stated rules are read',
      'readings are taken at the start of the round, before its body update',
      'modelled values are not observations; a report is not proof of any physiological outcome',
    ],
    paid: { energy: P.observe, rounds: 1, completion: 'completed' },
    experience: 'none: no reward, comfort or satisfaction',
  };
}

type Visual =
  | 'started'
  | 'completed'
  | 'unresolved'
  | 'refused'
  | 'interrupted'
  | 'stopped';
/** Event metadata, including the reusable visual description; it confers nothing. */
function meta(
  w: V7World,
  a: V7Actor,
  actionId: string | null,
  mode: string,
  phase: string,
  status: string,
  state: Visual,
  paidEnergy: number,
  progress: string,
  refs: V7Data[],
): V7Data {
  return {
    operation: ID,
    revision: REVISION,
    handler: HANDLER,
    actor: a.id,
    actionId,
    round: w.tick,
    mode,
    phase,
    status,
    evidenceRefs: refs,
    vitals: vitalsNow(a),
    units: units(w),
    paid: { energy: paidEnergy, rounds: paidEnergy > 0 ? 1 : 0 },
    committedProgress: progress,
    limitations:
      'basal demand, mobilisation, conversion yield, costs and applicability are not represented; no support is applied',
    reward: 'none',
    visual: {
      component: 'fasting-metabolism-assessment',
      mode,
      state,
      label:
        'measured: your body and the stated rules; modelled values kept apart; a report is not physiological success',
      animate: false,
      supportShown: false,
    },
  };
}
function say(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
): string | null {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type !== type) return null;
  e.interface = ID;
  return e.id;
}

function refuse(
  c: V7ActionContext,
  mode: string,
  why: string,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  say(
    w,
    a,
    EVENTS.refused,
    `Refused before any cost: ${why}. Nothing was spent and no report was made.`,
    {
      ...meta(w, a, null, mode, 'refusal', 'refused', 'refused', 0, 'none', []),
      reason: why,
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Ends a paid step once without a report: the paid energy is not refunded. */
function interrupt(
  w: V7World,
  a: V7Actor,
  r: FastingRecord,
  reason: string,
  cause: string,
): void {
  r.status = 'interrupted';
  r.stopReason = reason;
  say(
    w,
    a,
    EVENTS.interrupted,
    `Step ${r.actionId} ended without a report: ${reason}. The ${String(r.paidEnergy)} energy paid is not refunded; earlier reports stay.`,
    {
      ...meta(
        w,
        a,
        r.actionId,
        r.mode,
        'interruption',
        'interrupted',
        'interrupted',
        r.paidEnergy,
        'paid, no report',
        [],
      ),
      cause,
      paidEnergy: r.paidEnergy,
    },
    r.actionId,
  );
}

/** One paid round of assess or monitor, after fresh checks; the cost and the report commit
 * together in this round. */
function step(c: V7ActionContext, mode: 'assess' | 'monitor'): V7HandlerResult {
  const { world: w, actor: a } = c;
  const why = unsafe(a);
  if (why) return refuse(c, mode, why);
  const open = record(a);
  if (open?.status === 'started')
    interrupt(
      w,
      a,
      open,
      'its round ended before the report; a new request is a fresh step with fresh checks',
      'superseded',
    );
  const start = coldReadings(w, a),
    actionId = v7Id(w, 'fasting');
  v7Spend(a, P.observe);
  const r: FastingRecord = {
    operation: ID,
    actionId,
    actor: a.id,
    mode,
    status: 'started',
    tick: w.tick,
    paidEnergy: P.observe,
    report: null,
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  const refs: V7Data[] = [
    { id: a.id, revision: `vitals at round ${String(w.tick)}` },
    ...(start.enclosure
      ? [{ id: start.enclosure.id, revision: start.enclosure.revision }]
      : []),
    { id: 'forestPhysiology', revision: BODY_REVISION },
  ];
  const place = start.enclosure
    ? `inside ${start.enclosure.id}`
    : start.indoor
      ? 'enclosed'
      : 'in the open';
  say(
    w,
    a,
    EVENTS.started,
    `${mode === 'assess' ? 'Assessment' : 'Monitoring'} of fasting metabolism paid (0.2 energy) ${place}: health ${shown(start.body.health)}, energy ${shown(start.body.energy)}, satiety ${shown(start.body.satiety)}, body ${fixed(start.body.temperature)}.`,
    {
      ...meta(
        w,
        a,
        actionId,
        mode,
        'start',
        'started',
        'started',
        P.observe,
        'paid; report in this round',
        refs,
      ),
      readings: start,
    },
    actionId,
  );
  const out = report(w, a, actionId, mode, start, a.vitals.energy),
    status = text(out.status),
    moved = isData(out.change) ? out.change : null;
  r.status = 'completed';
  r.report = actionId;
  const id = say(
    w,
    a,
    EVENTS.completed,
    `Fasting metabolism ${status} (0.2 energy): ${shown(Number((out.reserve as V7Data).aboveFloor))} energy above the 10 floor is measured, but this world represents no basal demand, mobilisation or conversion yield; its starvation loss is a fixed ${String(w.config.starvation)} a round at satiety 0. trial is unavailable and no support was applied.${moved ? ` Since round ${String(Number(moved.from))}: health ${signed(Number(moved.health))}, energy ${signed(Number(moved.energy))}, satiety ${signed(Number(moved.satiety))}.` : ''} Satiety, health and energy are not raised.`,
    {
      ...meta(
        w,
        a,
        actionId,
        mode,
        'report',
        status,
        'completed',
        P.observe,
        'completed with its report',
        refs,
      ),
      report: out,
      paidEnergy: P.observe,
    },
    actionId,
  );
  a.extensionState[REPORTS] = [...reports(a), out].slice(-P.keep);
  // The knowledge record layout of openRemember, written directly: no trial event is emitted.
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'fasting metabolism support',
    value: {
      report: actionId,
      mode,
      status,
      trial: 'unavailable',
      missing: [...FASTING_MISSING],
    },
    method: 'own body readings and the stated body rules, without exertion',
    condition: `round ${String(w.tick)}`,
    evidence: id ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, writes: [] };
}

/** trial: no conversion can be grounded, so it is refused before any cost, naming the facts. */
function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  if (a.vitals.health <= 0) return refuse(c, 'trial', 'you are not alive');
  say(
    w,
    a,
    EVENTS.unresolved,
    `Trial unavailable, refused before any cost: this world represents no basal demand, no mobilisation and no conversion yield, and its starvation loss (${String(w.config.starvation)} a round at satiety 0) has no basal-demand component to support. Missing: ${FASTING_MISSING.join('; ')}. Nothing was spent and nothing changed.`,
    {
      ...meta(
        w,
        a,
        null,
        'trial',
        'trial',
        'unresolved',
        'unresolved',
        0,
        'none',
        [{ id: 'forestPhysiology', revision: BODY_REVISION }],
      ),
      trial: 'unavailable',
      missing: [...FASTING_MISSING],
      bound: P.maxSupport,
      checks: unsafe(a) ?? 'passed, but no conversion is grounded',
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** Immediate and free: ends a paid step without a report, or confirms nothing is open. */
function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = record(a);
  if (r?.status === 'started') {
    interrupt(w, a, r, 'stopped by you', 'stop');
    return { complete: true, writes: [] };
  }
  say(
    w,
    a,
    EVENTS.stopped,
    'Stopped: nothing of this operation was open and nothing runs in the background. Nothing was spent.',
    {
      ...meta(
        w,
        a,
        r?.actionId ?? null,
        'stop',
        'stop',
        'stopped',
        'stopped',
        0,
        'none',
        [],
      ),
      cause: 'stop',
      paidEnergy: 0,
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'stop') return stop(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'assess' || mode === 'monitor') return step(c, mode);
  return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_FASTING_ASSESSMENT: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    "Assess whether measured energy can support basal metabolism while starving, from fresh readings of the acting body and this world's body rules, separating represented facts from missing ones. No basal demand, mobilisation or conversion is represented, so trial is unavailable and nothing is supported.",
  reuse: {
    experiment:
      'assess-cold-response@1 (its readings of body, air and the enclosure holding you now, the 0.2 effort, 10 reserve and health 20 lines, refusal before cost as an event and the report layout); reserve-thermoregulation@1 (its record and satiety 10 floor, read only, never run or bypassed); controlled-exertion@1 (its heat rate and unit, not used); the foundation-forest@1 body update (forestPhysiology) unchanged, run only on a discarded copy',
    source:
      'long-ex27-cold-response-physics.ts (coldReadings, COLD_RESPONSE); long-ex27-thermoregulation-physics.ts (thermoRecord, thermoRuns, THERMO); long-ex27-exertion-physics.ts (EXERTION_UNIT); forest-environment.ts (forestPhysiology on a discarded copy, unchanged); continuous-base.ts (v7Spend, v7ObjectSchema); continuous-data.ts (v7Clone, v7Id); forest-climate.ts (forestEvent); the openRemember record layout (open-foundation.ts), written directly',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the rule findings, the missing facts, the reserve reading against the 10 floor, the baseline, the monitored change and the events. No hook or process.',
  },
  abilities: [
    {
      id: ID,
      name: 'Assess fasting metabolism',
      function:
        "Assess whether your own measured energy could support basal metabolism while you starve, from fresh body readings and this world's body rules, keeping what is represented apart from what is missing. trial would apply a bounded support only if a conversion were represented; none is, so it is unavailable.",
      equivalence: 'body:fasting-metabolism:evidence-assessment:1',
      parameters: {
        ...v7ObjectSchema({ mode: { type: 'string', enum: [...MODES] } }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. assess and monitor: 1 round and 0.2 energy each, no materials, needing a living body, health 20+ and energy 10.2+ (10 kept); allowed below body 7 (no effort). Refused before any cost otherwise. trial: refused before any cost while unavailable. stop: immediate and free. Hunger, cold and the ordinary body update continue.',
      effects:
        'A dated report in your memory: round, fresh health, energy, satiety and body temperature with units, the enclosure holding you now, energy above the 10 floor after the cost, the rules found (hunger, a fixed starvation loss at satiety 0, thermal loss; energy paid only by actions and restored by rest), a modelled same-round update at rest, the missing facts (basal demand, mobilisation, yield, costs, applicability) and a status: supported, infeasible-under-stated-conditions or unresolved. monitor adds the change since your last report. Never raises satiety, health or energy, never exerts, never bypasses the satiety floor of reserve-thermoregulation; no reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: assessing earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Atomic per paid round: the cost and the report commit together. A round cut short before payment costs nothing and reports nothing; a step paid but not reported is closed without refund. A new request is a fresh step with fresh checks. Death ends an open step; completed reports stay.',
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
    const r = record(a);
    if (r?.status === 'started') interrupt(w, a, r, 'ended by death', 'death');
  },
};

export {
  ID as FASTING_ID,
  REVISION as FASTING_REVISION,
  EVENTS as FASTING_EVENTS,
};
