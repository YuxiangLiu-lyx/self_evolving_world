import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7Event,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema } from './continuous-base.js';
import { v7Clone, v7RoundNumber } from './continuous-data.js';
import { forestEvent } from './forest-climate.js';
import { forestPhysiology } from './forest-environment.js';
import { FOREST_BASE } from './forest-foundation.js';
import {
  FASTING,
  FASTING_EVENTS,
  FASTING_ID,
  FASTING_MISSING,
  FASTING_REVISION,
  LONG_EX27_FASTING_ASSESSMENT,
} from './long-ex27-fasting-assessment.js';
import {
  THERMO,
  THERMO_REVISION,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: mobilise physiological reserves. A general, guarded operation on the acting body with
 * assess, trial, continue and stop.
 *
 * assess delegates to assess-fasting-metabolism@1 (its checks, one round and 0.2 energy, its
 * report), then runs the development gate: deterministic probes on discarded copies of the world
 * with the existing rules, never on the person.
 * - Replenishment: forest.rest (foundation-forest@1) raises energy with no satiety, health or
 *   material debit, so the measured energy pool regenerates for free. It is effort capacity, not
 *   a finite metabolisable reserve, and conversion from it is not justified.
 * - Basal demand: the ordinary body update (forestPhysiology) draws no energy.
 * - Starvation: the loss is config.starvation whenever satiety is 0, the same with or without an
 *   energy debit; it has no unmet-demand share that supplied basal demand could reduce.
 * A conversion rule is derived only if all three probes allow one; here none does, so the rule is
 * null and trial and continue are blocked before any payment, naming the missing quantities.
 * Even with a rule, no body-update integration attributes the starvation loss to unmet basal
 * demand, so support would still be refused rather than patch health. No hook or process is added;
 * nothing changes satiety, health or energy beyond the delegated 0.2. The guards and the ledger
 * (mobilizationLedger) are deterministic code. */

const ID = 'mobilize-physiological-reserves';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const KNOWLEDGE = `${ID}:gate`;
const MODES = ['assess', 'trial', 'continue', 'stop'] as const;
const BODY_REVISION = 'foundation-forest@1';
const REST_HANDLER = 'forest.rest';
export const MOBILIZE = {
  /** World Agent specification: default and maximum reserve debit a round, energy units. */
  maxDebit: 0.5,
  durations: [1, 2],
  /** Energy kept after every cost, health floor, as in the delegated assessment. */
  reserve: FASTING.reserve,
  collapse: FASTING.collapse,
  /** The delegated assessment's cost and duration. */
  assessCost: FASTING.observe,
  /** At most two consecutive supported rounds before a fresh assessment. */
  maxRounds: 2,
  resolution: FASTING.resolution,
} as const;
const P = MOBILIZE;
export const MOBILIZE_EVENTS = {
  assessed: 'reserve-mobilization-assessed',
  blocked: 'reserve-support-blocked',
  refused: 'reserve-mobilization-refused',
  stopped: 'reserve-mobilization-stopped',
} as const;
const EVENTS = MOBILIZE_EVENTS;
export const SUPPORT_STATUS = [
  'support delivered',
  'partial',
  'blocked',
  'stopped',
] as const;
export type SupportStatus = (typeof SUPPORT_STATUS)[number];

/** A conversion rule verified from the body rules; null while any probe forbids one. */
export interface MobilizationRule extends V7Data {
  /** Basal demand a round, in basal units. */
  basalDemand: number;
  /** Basal units supplied per energy unit converted. */
  yieldPerEnergy: number;
  /** Share of each debited energy unit lost as mobilisation overhead (0 to 1). */
  overheadShare: number;
  /** Energy units that may be drawn from the finite pool now. */
  substrate: number;
}
export interface LedgerInput {
  energy: number;
  maxDebit: number;
  unmetDemand: number;
}
/** One atomic step's accounting: the debit, its split into basal work, overhead and waste, and
 * the binding limit. Pure; it never touches the world. */
export function mobilizationLedger(
  rule: MobilizationRule,
  input: LedgerInput,
): V7Data {
  const r = v7RoundNumber,
    ceiling = Math.min(P.maxDebit, Math.max(0, input.maxDebit)),
    spendable = Math.max(0, input.energy - P.reserve),
    usable = Math.max(0, 1 - rule.overheadShare) * rule.yieldPerEnergy,
    need = Math.max(0, Math.min(input.unmetDemand, rule.basalDemand)),
    forDemand = usable > 0 ? need / usable : 0,
    limits = {
      ceiling,
      substrate: Math.max(0, rule.substrate),
      reserve: spendable,
      demand: forDemand,
    },
    debit = r(Math.min(...Object.values(limits))),
    overhead = r(debit * rule.overheadShare),
    basal = r(Math.min(need, (debit - overhead) * rule.yieldPerEnergy)),
    used = usable > 0 ? r(basal / rule.yieldPerEnergy) : 0,
    waste = r(Math.max(0, debit - overhead - used)),
    binding =
      Object.entries(limits).find(([, v]) => r(v) === debit)?.[0] ?? 'none';
  return {
    debit,
    overhead,
    basalWork: used,
    waste,
    basalSupplied: basal,
    energyAfter: r(input.energy - debit),
    binding,
    conserved: Math.abs(debit - overhead - used - waste) <= P.resolution,
    units: {
      debit: 'energy units',
      basalSupplied: 'basal units of the verified rule',
    },
  };
}

interface Authorization extends V7Data {
  mode: string;
  tick: number;
  maxDebit: number;
  duration: number;
}
interface MobilizationRecord extends V7Data {
  operation: string;
  actor: string;
  assessedTick: number | null;
  assessment: string | null;
  authorization: Authorization | null;
  supportedRounds: number;
  lastSupportedTick: number | null;
  status: 'assessed' | 'authorized' | 'blocked' | 'stopped';
  stopReason: string | null;
}

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function record(a: V7Actor): MobilizationRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID
    ? (raw as MobilizationRecord)
    : null;
}
const vitalsNow = (a: V7Actor) => ({
  health: round(a.vitals.health),
  energy: round(a.vitals.energy),
  satiety: round(a.vitals.satiety),
  temperature: round(a.vitals.temperature),
});
const units = (w: V7World) => ({
  energy: `energy units of this world (effort capacity, cap ${String(w.config.energyCap)}); not calories and not a body store`,
  health: 'health points (0 to 100)',
  satiety: 'satiety points (0 to 100)',
  time: 'rounds',
});
const REFS: V7Data[] = [
  { id: 'forestPhysiology', revision: BODY_REVISION },
  { id: REST_HANDLER, revision: BODY_REVISION },
  { id: FASTING_ID, revision: FASTING_REVISION },
];

/** forest.rest for one round on a discarded copy: what it adds and what it takes. */
function restProbe(w: V7World, a: V7Actor): V7Data {
  const copy = v7Clone(w),
    me = copy.actors.find((x) => x.id === a.id),
    rest = FOREST_BASE.handlers[REST_HANDLER];
  if (!me || !rest) return { measured: false, recovered: 0, free: false };
  me.vitals.energy = Math.min(
    me.vitals.energy,
    copy.config.energyCap - copy.config.restRecovery,
  );
  const before = { ...me.vitals },
    owned = JSON.stringify(copy.stacks.filter((s) => s.owner === me.id));
  rest({
    world: copy,
    actor: me,
    action: { interface: 'rest', args: {} },
    work: { remaining: 1, spend: () => undefined },
    emit: () => undefined,
  });
  const recovered = round(me.vitals.energy - before.energy),
    satietyDebit = round(before.satiety - me.vitals.satiety),
    healthDebit = round(before.health - me.vitals.health),
    materialDebit =
      JSON.stringify(copy.stacks.filter((s) => s.owner === me.id)) !== owned;
  return {
    measured: true,
    probedFrom: round(before.energy),
    recovered,
    satietyDebit,
    healthDebit,
    materialDebit,
    free:
      recovered > 0 && satietyDebit <= 0 && healthDebit <= 0 && !materialDebit,
  };
}

/** This round's ordinary body update on two discarded copies, without and with an energy debit
 * of `debit`: whether it draws energy and whether the starvation loss reads energy. */
function bodyProbe(w: V7World, a: V7Actor, debit: number): V7Data {
  const run = (d: number) => {
    const copy = v7Clone(w),
      me = copy.actors.find((x) => x.id === a.id);
    if (!me) return null;
    me.vitals.energy = Math.max(0, me.vitals.energy - d);
    const before = { ...me.vitals };
    forestPhysiology(copy, me);
    return {
      healthLoss: round(before.health - me.vitals.health),
      energyDraw: round(before.energy - me.vitals.energy),
    };
  };
  const plain = run(0),
    debited = run(Math.min(debit, a.vitals.energy));
  if (!plain || !debited) return { measured: false };
  return {
    measured: true,
    label: "modelled: this round's ordinary update on discarded copies",
    starvationLoss: a.vitals.satiety <= 0 ? w.config.starvation : 0,
    healthLossWithoutDebit: plain.healthLoss,
    healthLossWithDebit: debited.healthLoss,
    difference: round(plain.healthLoss - debited.healthLoss),
    energyDraw: plain.energyDraw,
    debitTested: round(Math.min(debit, a.vitals.energy)),
  };
}

/** The development gate: the facts of measured energy and the body rules, and the rule they
 * allow (null unless every probe allows a finite, demanded, energy-dependent conversion). */
export function developmentGate(
  w: V7World,
  a: V7Actor,
  maxDebit: number = P.maxDebit,
): V7Data {
  const rest = restProbe(w, a),
    body = bodyProbe(w, a, maxDebit),
    c = w.config,
    regenerates = rest.free === true,
    // At satiety 0 reserve-thermoregulation@1 is held by its floor, so any draw would be basal.
    draws =
      a.vitals.satiety <= 0 && Number(body.energyDraw ?? 0) > P.resolution,
    reads = Math.abs(Number(body.difference ?? 0)) > P.resolution,
    // A rule only from the probes, in the body update's own energy units (yield 1, no overhead),
    // so no constant is invented and no damage is read as calories. Here no probe allows one.
    rule: MobilizationRule | null =
      !regenerates && draws && reads
        ? {
            basalDemand: Number(body.energyDraw),
            yieldPerEnergy: 1,
            overheadShare: 0,
            substrate: round(Math.max(0, a.vitals.energy - P.reserve)),
          }
        : null;
  const missing = [
    ...(regenerates
      ? [
          `a finite metabolisable reserve: measured energy is effort capacity that ${REST_HANDLER} restores (+${shown(Number(rest.recovered))} a round, cap ${String(c.energyCap)}) with no satiety, health or material debit`,
        ]
      : []),
    ...(draws
      ? []
      : [
          'a basal demand a round, with units: the ordinary body update draws no energy for basal needs',
        ]),
    'a conversion yield from energy units to basal demand, with units',
    'the mobilisable fraction of measured energy',
    'a mobilisation overhead, with units',
    ...(reads
      ? []
      : [
          `an unmet-demand share of the starvation loss: it is a fixed ${String(c.starvation)} a round at satiety 0, the same with or without an energy debit`,
        ]),
    'the body temperature and health range in which mobilisation applies',
    'a body-update integration that reduces only the starvation share met by supplied basal demand',
  ];
  return {
    label:
      'verified on discarded copies of the world with the existing rules; nothing here changed your body',
    energy: {
      meaning:
        'effort capacity: an action budget that actions pay (v7Spend) and rest restores; the body update neither reads nor debits it',
      units: units(w).energy,
      provenance: `starting value, minus paid actions, plus ${REST_HANDLER} (${String(c.restRecovery)} a round times the rest factor)`,
      mobilisableFraction: 'not represented',
      replenishment: rest,
      classification: regenerates
        ? 'effort capacity, not a finite metabolisable reserve'
        : 'not shown to regenerate for free',
    },
    basalDemand: draws
      ? `the ordinary update draws ${shown(Number(body.energyDraw))} energy`
      : 'not represented: the ordinary update draws no energy',
    starvation: body,
    conversionYield: 'not represented',
    overhead: 'not represented',
    applicability: 'not represented',
    related: `${THERMO_REVISION}: ${String(round(THERMO.heatPerEnergy))} degrees per energy is heat, not a basal yield; blocked below satiety ${String(THERMO.satietyFloor)}`,
    regenerates,
    justified: rule !== null,
    rule,
    missing,
  };
}

/** The only established immediate fallback, described and never executed here. */
const fallback = (w: V7World, gate: V7Data): V7Data => ({
  action: 'rest',
  handler: REST_HANDLER,
  revision: BODY_REVISION,
  duration: 1,
  effect: `+${String(w.config.restRecovery)} energy a round times the rest factor, cap ${String(w.config.energyCap)}; measured on a copy: +${shown(Number(((gate.energy as V7Data).replenishment as V7Data).recovered))}`,
  nature:
    'energy-recovery fallback only: not starvation stabilisation, nutrition or warming; hunger and thermal injury continue',
  executed: false,
  safety: 'not established',
});

type Visual = 'assessed' | 'blocked' | 'refused' | 'stopped';
function meta(
  w: V7World,
  a: V7Actor,
  mode: string,
  state: Visual,
  support: SupportStatus,
  paidEnergy: number,
  termination: string,
): V7Data {
  const now = vitalsNow(a);
  return {
    operation: ID,
    revision: REVISION,
    handler: HANDLER,
    actor: a.id,
    round: w.tick,
    mode,
    status: support,
    sourceRuleRefs: REFS,
    measured: { preState: now, postState: now },
    debits: {
      energy: 0,
      substrate: 0,
      units: units(w).energy,
      delegatedAssessment: paidEnergy,
    },
    basalDemandSupplied: 0,
    conversion: 0,
    terminationReason: termination,
    units: units(w),
    paid: { energy: paidEnergy, rounds: paidEnergy > 0 ? 1 : 0 },
    reward: 'none',
    visual: {
      component: 'physiological-reserve-support',
      state,
      label: support,
      animate: false,
      eatingShown: false,
      healingShown: false,
      warmingShown: false,
      stockShown: false,
    },
  };
}
function say(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
): string | null {
  forestEvent(w, type, description, a.position, a.id, data, a.id);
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
    `Refused before any cost: ${why}. Nothing was spent and nothing changed.`,
    {
      ...meta(w, a, mode, 'refused', 'blocked', 0, why),
      reason: why,
      paidEnergy: 0,
    },
  );
  return { complete: true, writes: [] };
}

/** assess: the delegated fasting assessment, then the gate. */
function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const handler = LONG_EX27_FASTING_ASSESSMENT.handlers[`long.${FASTING_ID}`];
  if (!handler)
    return refuse(c, 'assess', 'the delegated assessment is missing');
  const from = w.events.length;
  handler({ ...c, action: { ...c.action, args: { mode: 'assess' } } });
  const added: V7Event[] = w.events.slice(from).filter((e) => e.actor === a.id);
  const done = added.find((e) => e.type === FASTING_EVENTS.completed);
  if (!done) {
    const no = added.find((e) => e.type === FASTING_EVENTS.refused);
    return refuse(
      c,
      'assess',
      `the delegated assessment refused: ${text(no?.data.reason) || 'no report'}`,
    );
  }
  const report = isData(done.data.report) ? done.data.report : {},
    gate = developmentGate(w, a),
    open = record(a);
  if (open?.authorization)
    say(
      w,
      a,
      EVENTS.stopped,
      'An open authorization ended: a fresh assessment replaces it. Nothing was charged.',
      {
        ...meta(w, a, 'assess', 'stopped', 'stopped', 0, 'superseded'),
        cause: 'superseded',
        paidEnergy: 0,
      },
    );
  const r: MobilizationRecord = {
    operation: ID,
    actor: a.id,
    assessedTick: w.tick,
    assessment: text(report.report),
    authorization: null,
    supportedRounds: 0,
    lastSupportedTick: null,
    status: 'assessed',
    stopReason: null,
  };
  a.extensionState[STATE] = r;
  const missing = gate.missing as string[];
  const id = say(
    w,
    a,
    EVENTS.assessed,
    `Assessed through ${FASTING_REVISION} (0.2 energy, 1 round), then the gate: ${text((gate.energy as V7Data).classification)}; the ordinary update draws no energy and the starvation loss is a fixed ${String(w.config.starvation)} a round at satiety 0. trial and continue are unavailable. Missing: ${missing.join('; ')}. Fallback: rest, energy recovery only, not executed. Satiety, health and energy are not raised.`,
    {
      ...meta(w, a, 'assess', 'assessed', 'blocked', P.assessCost, 'assessed'),
      assessment: {
        report: text(report.report),
        status: text(report.status),
        revision: FASTING_REVISION,
        missing: [...FASTING_MISSING],
      },
      gate,
      trial: 'unavailable',
      missing,
      fallback: fallback(w, gate),
      paidEnergy: P.assessCost,
    },
  );
  // The openRemember record layout, written directly: no trial event is emitted.
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'reserve mobilisation gate',
    value: { trial: 'unavailable', justified: false, missing },
    method: `${FASTING_REVISION} and probes of the body rules on discarded copies`,
    condition: `round ${String(w.tick)}`,
    evidence: id ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, writes: [] };
}

/** The guards of a support step, all read before any payment. */
function guards(
  w: V7World,
  a: V7Actor,
  mode: 'trial' | 'continue',
  maxDebit: number,
  duration: number,
  gate: V7Data,
): string[] {
  const v = a.vitals,
    r = record(a),
    failed: string[] = [];
  if (v.health < P.collapse)
    failed.push(`health at least 20 (now ${shown(v.health)})`);
  if (v.satiety > 0) failed.push(`satiety 0 (now ${shown(v.satiety)})`);
  const assessed = r?.assessedTick ?? null,
    supported = r?.lastSupportedTick ?? null;
  if (assessed === null || w.tick - assessed > 1)
    failed.push(
      'a fresh assessment of this operation, in this or the previous round',
    );
  if (v.energy - maxDebit + 1e-8 < P.reserve)
    failed.push(
      `energy at least 10 after the step (now ${shown(v.energy)}, ceiling ${shown(maxDebit)})`,
    );
  if (mode === 'continue') {
    if (supported === null || supported !== w.tick - 1)
      failed.push('a supported step in the immediately preceding round');
    if (
      (r?.supportedRounds ?? 0) >=
      Math.min(P.maxRounds, r?.authorization?.duration ?? duration)
    )
      failed.push('fewer than 2 consecutive supported rounds');
  }
  if (gate.rule === null)
    failed.push('a verified finite reserve and conversion rule');
  return failed;
}

/** trial and continue: every guard and the gate are read before any payment. In this world the
 * gate allows no rule, so the step is blocked with zero conversion and nothing is charged. */
function support(
  c: V7ActionContext,
  mode: 'trial' | 'continue',
): V7HandlerResult {
  const { world: w, actor: a } = c;
  const raw = c.action.args.maxDebit,
    maxDebit = typeof raw === 'number' ? raw : P.maxDebit,
    dur = c.action.args.duration,
    duration = typeof dur === 'number' ? dur : 1;
  if (!(maxDebit > 0) || maxDebit > P.maxDebit)
    return refuse(
      c,
      mode,
      'the reserve debit ceiling must be above 0 and at most 0.5 energy',
    );
  if (!P.durations.some((d) => d === duration))
    return refuse(c, mode, 'the duration is 1 or 2 rounds');
  const gate = developmentGate(w, a, maxDebit),
    failed = guards(w, a, mode, maxDebit, duration, gate),
    missing = [...failed, ...(gate.missing as string[])];
  // A rule's ledger is only a prediction: without a body-update integration that reduces only
  // the starvation share met by supplied basal demand, nothing may commit, so the step blocks.
  const rule = gate.rule as MobilizationRule | null,
    predicted = rule
      ? mobilizationLedger(rule, {
          energy: a.vitals.energy,
          maxDebit,
          unmetDemand: rule.basalDemand,
        })
      : null;
  const r = record(a);
  if (r) {
    r.authorization = null;
    r.status = 'blocked';
    r.stopReason = 'blocked before payment';
  }
  say(
    w,
    a,
    EVENTS.blocked,
    `${mode === 'trial' ? 'Trial' : 'Continue'} blocked before any payment: zero conversion. Missing: ${missing.join('; ')}. Fallback: rest restores energy only (not nutrition, warming or starvation relief) and was not executed. Nothing was spent and nothing changed.`,
    {
      ...meta(w, a, mode, 'blocked', 'blocked', 0, 'blocked before payment'),
      requested: { maxDebit, duration },
      failedGuards: failed,
      missing,
      gate,
      ordinaryComparison: gate.starvation ?? null,
      predicted,
      fallback: fallback(w, gate),
      paidEnergy: 0,
    },
  );
  return { complete: true, writes: [] };
}

/** Immediate and free: ends any authorization; nothing is charged or refunded. */
function stop(c: V7ActionContext, cause = 'stop'): V7HandlerResult {
  const { world: w, actor: a } = c;
  end(w, a, cause);
  return { complete: true, writes: [] };
}
function end(w: V7World, a: V7Actor, cause: string): void {
  const r = record(a),
    open = !!r?.authorization;
  if (r) {
    r.authorization = null;
    r.status = 'stopped';
    r.stopReason = cause;
  }
  say(
    w,
    a,
    EVENTS.stopped,
    open
      ? `Authorization ended (${cause}) before any commit: nothing was charged, no support applied and nothing is refunded.`
      : `Stopped (${cause}): nothing was open and nothing runs in the background. Nothing was spent.`,
    {
      ...meta(w, a, 'stop', 'stopped', 'stopped', 0, cause),
      cause,
      wasOpen: open,
      paidEnergy: 0,
    },
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const { actor: a } = c;
  const mode = text(c.action.args.mode),
    body = c.action.args.body;
  if (typeof body === 'string' && body !== a.id)
    return refuse(c, mode, 'only your own body can be the subject');
  if (mode === 'stop') return stop(c);
  if (a.vitals.health <= 0) return refuse(c, mode, 'you are not alive');
  if (mode === 'assess') return assess(c);
  if (mode === 'trial' || mode === 'continue') return support(c, mode);
  return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_RESERVE_MOBILIZATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Mobilise physiological reserves of the acting body, guarded by a development gate. assess delegates to the fasting assessment and probes the body rules on discarded copies. Measured energy regenerates through rest at no cost, so it is effort capacity, not a finite reserve; trial and continue stay blocked before any payment with the missing quantities.',
  reuse: {
    experiment:
      'assess-fasting-metabolism@1 (handler long.assess-fasting-metabolism: its checks, one round, 0.2 energy, report and refusal, called unchanged); reserve-thermoregulation@1 (related reference only: its heat rate is not a basal yield; its satiety floor is never bypassed); the foundation-forest@1 body update (forestPhysiology) and rest (forest.rest), read only on discarded copies',
    source:
      'long-ex27-fasting-assessment.ts (LONG_EX27_FASTING_ASSESSMENT handler, FASTING, FASTING_MISSING, FASTING_EVENTS); long-ex27-thermoregulation-physics.ts (THERMO); forest-environment.ts (forestPhysiology on copies); forest-foundation.ts (FOREST_BASE forest.rest on copies); continuous-base.ts (v7ObjectSchema; v7Spend through the delegated assessment); continuous-data.ts (v7Clone); forest-climate.ts (forestEvent); the openRemember record layout, written directly',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the gate probes, guards, ledger, lifecycle record and events. No hook or process.',
  },
  abilities: [
    {
      id: ID,
      name: 'Mobilize physiological reserves',
      function:
        'Find out whether your own body can draw on a finite reserve for basal needs while you starve, and apply a bounded one-round support only if a verified rule exists. Here measured energy regenerates through rest at no cost, so it is not such a reserve: trial and continue are blocked before any payment.',
      equivalence: 'body:physiological-reserves:guarded-mobilization:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          maxDebit: { type: 'number', minimum: 0, maximum: P.maxDebit },
          duration: { type: 'integer', enum: [...P.durations] },
          body: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. assess: 1 round and 0.2 energy through assess-fasting-metabolism@1 (needs a living body, health 20+, energy 10.2+). trial and continue: maxDebit above 0, at most and by default 0.5 energy; duration 1 or 2 rounds; need a fresh assess, health 20+, satiety 0, 10 energy kept after the step and a verified rule; with none they are blocked before any payment at no cost. stop: immediate and free. Only your own body. Hunger and cold continue.',
      effects:
        'assess: the delegated report, then the gate on discarded copies: rest restores energy with no satiety, health or material debit (effort capacity, not a finite reserve), the body update draws no energy and the starvation loss is a fixed amount with or without a debit. It names the missing quantities: basal demand, yield, mobilisable fraction, overhead, applicability and an integration. trial and continue: a blocked status with zero conversion. Rest is named as an energy-recovery fallback only, never run for you. Never feeds, heals, warms or adds spendable energy; no reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.assessed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'assess is atomic per paid round (delegated). trial authorizes one step, continue only the next round, at most 2 before a fresh assess; before commit nothing is charged. While no rule exists nothing is ever committed. stop, failed checks or death end any authorization; nothing is refunded or caught up.',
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
    if (record(a)?.authorization) end(w, a, 'death');
  },
};

export { ID as MOBILIZE_ID, REVISION as MOBILIZE_REVISION };

/** Pure additions shared with apply-basal-fuel-support@1; the package above is unchanged. */

/** The step arguments of this operation's trial and continue: maxDebit above 0 and at most 0.5
 * energy (default 0.5) and a duration of 1 or 2 rounds (default 1). `invalid` names the failure. */
export function mobilizationStepArgs(args: V7Data): {
  maxDebit: number;
  duration: number;
  invalid: string | null;
} {
  const raw = args.maxDebit,
    maxDebit = typeof raw === 'number' ? raw : P.maxDebit,
    dur = args.duration,
    duration = typeof dur === 'number' ? dur : 1;
  const invalid =
    !(maxDebit > 0) || maxDebit > P.maxDebit
      ? 'the debit ceiling must be above 0 and at most 0.5 energy'
      : !P.durations.some((d) => d === duration)
        ? 'the duration is 1 or 2 rounds'
        : null;
  return { maxDebit, duration, invalid };
}

/** The body guards of a support step that need no assessment record, worded as in this
 * operation's guards: health at least 20, satiety 0 and 10 energy kept after the ceiling. */
export function mobilizationBodyGuards(a: V7Actor, maxDebit: number): string[] {
  const v = a.vitals,
    failed: string[] = [];
  if (v.health < P.collapse)
    failed.push(`health at least 20 (now ${shown(v.health)})`);
  if (v.satiety > 0) failed.push(`satiety 0 (now ${shown(v.satiety)})`);
  if (v.energy - maxDebit + 1e-8 < P.reserve)
    failed.push(
      `energy at least 10 after the step (now ${shown(v.energy)}, ceiling ${shown(maxDebit)})`,
    );
  return failed;
}

export {
  vitalsNow as mobilizationVitals,
  units as mobilizationUnits,
  BODY_REVISION as MOBILIZATION_BODY_REVISION,
  REST_HANDLER as MOBILIZATION_REST_HANDLER,
};
