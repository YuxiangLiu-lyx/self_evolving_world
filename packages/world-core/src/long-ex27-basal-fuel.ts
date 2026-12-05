import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestEvent } from './forest-climate.js';
import {
  FASTING_MISSING,
  FASTING_REVISION,
} from './long-ex27-fasting-assessment.js';
import {
  MOBILIZATION_BODY_REVISION,
  MOBILIZATION_REST_HANDLER,
  MOBILIZE,
  MOBILIZE_REVISION,
  developmentGate,
  mobilizationBodyGuards,
  mobilizationLedger,
  mobilizationStepArgs,
  mobilizationUnits,
  mobilizationVitals,
} from './long-ex27-reserve-mobilization.js';
import type { MobilizationRule } from './long-ex27-reserve-mobilization.js';

/** ex27: apply bounded basal fuel support. A guarded one-round step on the acting body with
 * trial, continue and stop, built on the shared reserve-mobilisation code of
 * mobilize-physiological-reserves@1 (argument validation, body guards, development gate probes on
 * discarded copies and the pure step ledger).
 *
 * Every trial and continue runs fresh checks in the same round: the body guards (satiety 0, health
 * at least 20, 10 energy kept after the ceiling) and an inspection of the body update for a finite
 * bodily fuel source, a basal fuel demand and a separable fuel-related deficit. In this world:
 * - energy is effort capacity that forest.rest restores with no satiety, health or material debit;
 * - the ordinary body update (forestPhysiology) draws no energy;
 * - the starvation loss is a fixed config.starvation at satiety 0, the same with or without an
 *   energy debit, so no share of it is attributable to unmet fuel demand.
 * No rule is verified, so the step is blocked before any payment with zero conversion and the
 * failed checks named; no assessment is required or charged for that. The commit path (whole
 * transaction validated, then one debit and its ledger) is reachable only with a verified rule.
 * No hook or process is added; nothing changes satiety, health, energy or the starvation loss. */

const ID = 'apply-basal-fuel-support';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const STATE = `long:work:${ID}`;
const MODES = ['trial', 'continue', 'stop'] as const;
const BODY = MOBILIZATION_BODY_REVISION;
const P = MOBILIZE;
export const BASAL_FUEL_EVENTS = {
  step: 'basal-fuel-step',
  blocked: 'basal-fuel-blocked',
  refused: 'basal-fuel-refused',
  stopped: 'basal-fuel-stopped',
} as const;
const EVENTS = BASAL_FUEL_EVENTS;
export const BASAL_FUEL_STATES = [
  'active',
  'limited',
  'blocked',
  'stopped',
] as const;
export type BasalFuelState = (typeof BASAL_FUEL_STATES)[number];

/** A basal fuel rule verified from the body rules: the shared mobilisation rule with its
 * physiological-rule revision and the provenance of its fuel source. */
export interface BasalFuelRule extends MobilizationRule {
  revision: string;
  provenance: string;
}
export interface BasalFuelTransaction {
  valid: boolean;
  failed: string[];
  ledger: V7Data;
}

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isData = (v: unknown): v is V7Data =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** The whole transaction of one step under a verified rule, validated before any commit: the
 * shared ledger for this round's basal demand, then every limit. Pure; it never touches the world. */
export function basalFuelTransaction(
  rule: BasalFuelRule,
  input: { energy: number; maxDebit: number },
): BasalFuelTransaction {
  const ledger = mobilizationLedger(rule, {
      energy: input.energy,
      maxDebit: input.maxDebit,
      unmetDemand: rule.basalDemand,
    }),
    e = P.resolution,
    debit = Number(ledger.debit),
    supplied = Number(ledger.basalSupplied),
    ceiling = Math.min(P.maxDebit, input.maxDebit);
  const failed = [
    ...(debit > 0 ? [] : ['a positive debit of eligible fuel']),
    ...(debit <= ceiling + e
      ? []
      : ['the debit, overhead included, within maxDebit']),
    ...(debit <= rule.substrate + e
      ? []
      : ['the debit within the eligible fuel']),
    ...(Number(ledger.energyAfter) + e >= P.reserve
      ? []
      : ['energy at least 10 after all charges']),
    ...(supplied <= rule.basalDemand + e
      ? []
      : ["useful output within this round's basal demand"]),
    ...(ledger.conserved === true ? [] : ['a conserved ledger']),
  ];
  return {
    valid: failed.length === 0,
    failed,
    ledger: {
      ...ledger,
      depletedFuel: debit,
      usefulOutput: supplied,
      unusedDemand: round(Math.max(0, rule.basalDemand - supplied)),
      basalDemand: rule.basalDemand,
      creditedTo:
        "this round's basal demand only; never effort, heat or another process",
    },
  };
}

/** The inspection of the body update for a finite fuel source, a basal demand and a separable
 * fuel-related deficit, through the shared development gate on discarded copies. */
export function basalFuelInspection(
  w: V7World,
  a: V7Actor,
  maxDebit: number = P.maxDebit,
): V7Data {
  const gate = developmentGate(w, a, maxDebit),
    body = isData(gate.starvation) ? gate.starvation : {},
    energy = isData(gate.energy) ? gate.energy : {},
    rest = isData(energy.replenishment) ? energy.replenishment : {},
    draws = Number(body.energyDraw ?? 0) > P.resolution,
    separable = Math.abs(Number(body.difference ?? 0)) > P.resolution,
    base = gate.rule as MobilizationRule | null,
    rule: BasalFuelRule | null = base
      ? {
          ...base,
          revision: BODY,
          provenance: `the energy draw of forestPhysiology (${BODY})`,
        }
      : null,
    u = mobilizationUnits(w);
  const failed = [
    ...(gate.regenerates === true
      ? [
          `a finite bodily fuel source: energy is effort capacity that ${MOBILIZATION_REST_HANDLER} restores (+${shown(Number(rest.recovered))} a round, cap ${String(w.config.energyCap)}) with no satiety, health or material debit`,
        ]
      : []),
    ...(draws
      ? []
      : [
          'a basal fuel demand a round: the ordinary body update draws no energy',
        ]),
    ...(separable
      ? []
      : [
          `a separable fuel-related deficit: the starvation loss is a fixed ${String(w.config.starvation)} a round at satiety 0, the same with or without a ${shown(Number(body.debitTested ?? maxDebit))} energy debit`,
        ]),
    ...(rule
      ? []
      : [
          'a mobilisation limit, yield and overhead in verified units: not represented',
          'the body range in which fuel support applies: not represented',
        ]),
  ];
  return {
    label:
      'inspected on discarded copies of the world with the existing rules; nothing here changed your body',
    bodyUpdate: {
      id: 'forestPhysiology',
      revision: BODY,
      healthLoss:
        'a fixed starvation amount at satiety 0 plus thermal damage below 7 or above 34 degrees',
      energy: draws ? 'drawn as basal demand' : 'neither read nor drawn',
    },
    candidates: {
      energy: `${text(energy.classification)}; ${u.energy}`,
      satiety: `a food-intake meter (now ${shown(a.vitals.satiety)} ${u.satiety}); not a bodily store and never converted`,
      health: 'a damage state in health points; not a fuel',
      temperature: 'body heat in degrees; not a fuel',
    },
    source: rule ? rule.provenance : null,
    basalDemand: draws
      ? { perRound: Number(body.energyDraw), units: u.energy }
      : 'not represented',
    fuelDeficit: separable
      ? { perDebit: Number(body.difference), units: u.health }
      : 'not separable from the fixed starvation loss',
    yield: 'not represented',
    overhead: 'not represented',
    mobilisationLimit: 'not represented',
    safety: 'not represented',
    replenishment: rest,
    ordinaryComparison: body,
    assessment: { revision: FASTING_REVISION, limits: [...FASTING_MISSING] },
    shared: MOBILIZE_REVISION,
    rule,
    failed,
  };
}

interface Authorization extends V7Data {
  tick: number;
  next: number;
  maxDebit: number;
  duration: number;
  rule: string;
}
interface BasalRecord extends V7Data {
  operation: string;
  actor: string;
  authorization: Authorization | null;
  committedRounds: number;
  lastCommittedTick: number | null;
  status: BasalFuelState;
  stopReason: string | null;
}
function record(a: V7Actor): BasalRecord | null {
  const raw = a.extensionState[STATE];
  return isData(raw) && raw.operation === ID ? (raw as BasalRecord) : null;
}

const REFS: V7Data[] = [
  { id: 'forestPhysiology', revision: BODY },
  { id: MOBILIZATION_REST_HANDLER, revision: BODY },
  { id: 'long.mobilize-physiological-reserves', revision: MOBILIZE_REVISION },
  { id: 'long.assess-fasting-metabolism', revision: FASTING_REVISION },
];

function meta(
  w: V7World,
  a: V7Actor,
  request: string,
  state: BasalFuelState,
  reason: string,
): V7Data {
  const now = mobilizationVitals(a),
    u = mobilizationUnits(w);
  return {
    operation: ID,
    revision: REVISION,
    handler: HANDLER,
    actor: a.id,
    round: w.tick,
    request,
    status: state,
    sourceRuleRefs: REFS,
    measured: {
      label: 'measured on your body this round',
      preState: now,
      postState: now,
    },
    debits: { energy: 0, units: u.energy },
    conversion: 0,
    usefulOutput: 0,
    overhead: 0,
    units: u,
    paid: { energy: 0, rounds: 0 },
    reward: 'none',
    visual: {
      component: 'physiological-process',
      mode: 'basal-fuel',
      state,
      units: 'energy units',
      reason,
      animate: false,
      glowShown: false,
      foodShown: false,
      reserveBarShown: false,
      recoveryShown: false,
      warmingShown: false,
      treatmentShown: false,
    },
  };
}
function say(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
): void {
  forestEvent(w, type, description, a.position, a.id, data, a.id);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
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
    `Refused before any cost: ${why}. Zero conversion; nothing was spent and nothing changed.`,
    { ...meta(w, a, mode, 'blocked', why), reason: why, failedChecks: [why] },
  );
  return { complete: true, writes: [] };
}

/** continue authorizes only the round after a committed step, at most two committed rounds. */
function continueGuards(w: V7World, r: BasalRecord | null): string[] {
  const auth = r?.authorization ?? null;
  return [
    ...(auth?.next === w.tick && r?.lastCommittedTick === w.tick - 1
      ? []
      : [
          'a committed step in the immediately preceding round with an open authorization for this round',
        ]),
    ...((r?.committedRounds ?? 0) < Math.min(P.maxRounds, auth?.duration ?? 1)
      ? []
      : ['fewer than 2 committed rounds before renewed validation']),
  ];
}

/** trial and continue: fresh checks this round, the whole transaction validated, then one commit.
 * Without a verified rule the step is blocked before any payment with zero conversion. */
function supportStep(
  c: V7ActionContext,
  mode: 'trial' | 'continue',
): V7HandlerResult {
  const { world: w, actor: a } = c;
  const args = mobilizationStepArgs(c.action.args);
  if (args.invalid) return refuse(c, mode, args.invalid);
  const expected = text(c.action.args.ruleRevision) || null,
    r = record(a),
    inspection = basalFuelInspection(w, a, args.maxDebit),
    rule = inspection.rule as BasalFuelRule | null;
  const failed = [
    ...mobilizationBodyGuards(a, args.maxDebit),
    ...(r?.lastCommittedTick === w.tick ? ['one committed step a round'] : []),
    ...(mode === 'continue' ? continueGuards(w, r) : []),
    ...(inspection.failed as string[]),
    ...(rule === null
      ? [
          `a verified applicable physiological rule${expected ? ` matching ${expected}` : ''}: none is verified; the body update ${BODY} has no basal fuel term`,
        ]
      : expected === rule.revision
        ? []
        : [
            `the expected rule revision (${expected ?? 'none given'}) matching the verified ${rule.revision}`,
          ]),
  ];
  const tx =
    rule && failed.length === 0
      ? basalFuelTransaction(rule, {
          energy: a.vitals.energy,
          maxDebit: args.maxDebit,
        })
      : null;
  if (rule && tx?.valid) return commit(c, mode, args, rule, tx, inspection);
  const checks = [...failed, ...(tx?.failed ?? [])];
  if (r) {
    r.authorization = null;
    r.status = 'blocked';
    r.stopReason = 'blocked before payment';
  }
  say(
    w,
    a,
    EVENTS.blocked,
    `${mode === 'trial' ? 'Trial' : 'Continue'} blocked before any payment: zero conversion. Failed checks: ${checks.join('; ')}. Nothing was spent and nothing changed; hunger, starvation and cold continue.`,
    {
      ...meta(w, a, mode, 'blocked', 'blocked before payment'),
      requested: {
        maxDebit: args.maxDebit,
        duration: args.duration,
        ruleRevision: expected,
      },
      failedChecks: checks,
      inspection,
      modelled: {
        label:
          "model attribution: this round's ordinary update on discarded copies, not a measurement of your body",
        ordinaryComparison: inspection.ordinaryComparison ?? null,
      },
      paidEnergy: 0,
    },
  );
  return { complete: true, writes: [] };
}

/** One committed step under a verified rule: the validated debit is applied exactly once with its
 * ledger. Reachable only when the inspection verifies a rule; never in this world. */
function commit(
  c: V7ActionContext,
  mode: 'trial' | 'continue',
  args: { maxDebit: number; duration: number },
  rule: BasalFuelRule,
  tx: BasalFuelTransaction,
  inspection: V7Data,
): V7HandlerResult {
  const { world: w, actor: a } = c;
  const r = record(a),
    before = mobilizationVitals(a),
    debit = Number(tx.ledger.debit);
  v7Spend(a, debit);
  const rounds = (mode === 'continue' ? (r?.committedRounds ?? 0) : 0) + 1,
    duration =
      mode === 'continue' ? (r?.authorization?.duration ?? 1) : args.duration,
    state: BasalFuelState =
      Number(tx.ledger.unusedDemand) > P.resolution ? 'limited' : 'active';
  const next: BasalRecord = {
    operation: ID,
    actor: a.id,
    authorization:
      rounds < Math.min(P.maxRounds, duration)
        ? {
            tick: w.tick,
            next: w.tick + 1,
            maxDebit: args.maxDebit,
            duration,
            rule: rule.revision,
          }
        : null,
    committedRounds: rounds,
    lastCommittedTick: w.tick,
    status: state,
    stopReason: null,
  };
  a.extensionState[STATE] = next;
  const base = meta(w, a, mode, state, 'committed step');
  say(
    w,
    a,
    EVENTS.step,
    `Round ${String(w.tick)}: ${shown(debit)} energy of eligible fuel debited under ${rule.revision}; useful output ${shown(Number(tx.ledger.usefulOutput))}, overhead ${shown(Number(tx.ledger.overhead))}, unused demand ${shown(Number(tx.ledger.unusedDemand))}. Not food, healing or warming; not refundable.`,
    {
      ...base,
      measured: {
        label: 'measured on your body this round',
        preState: before,
        postState: mobilizationVitals(a),
      },
      debits: { energy: debit, units: mobilizationUnits(w).energy },
      conversion: debit,
      usefulOutput: Number(tx.ledger.usefulOutput),
      overhead: Number(tx.ledger.overhead),
      ruleRevision: rule.revision,
      source: rule.provenance,
      ledger: tx.ledger,
      modelled: {
        label:
          "model attribution: this round's ordinary update on discarded copies, not a measurement of your body",
        ordinaryComparison: inspection.ordinaryComparison ?? null,
      },
      paid: { energy: debit, rounds: 1 },
      paidEnergy: debit,
    },
  );
  return { complete: true, writes: [] };
}

/** Immediate and free: ends any authorization; nothing is charged, refunded or reversed. */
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
      ? `Authorization ended (${cause}): no uncommitted step runs, nothing is charged and completed steps are not reversed or refunded.`
      : `Stopped (${cause}): nothing was open and nothing runs on its own. Nothing was spent.`,
    { ...meta(w, a, 'stop', 'stopped', cause), cause, wasOpen: open },
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const mode = text(c.action.args.mode),
    body = c.action.args.body;
  if (typeof body === 'string' && body !== a.id)
    return refuse(c, mode, 'only your own body can be the subject');
  if (mode === 'stop') {
    end(w, a, 'stop');
    return { complete: true, writes: [] };
  }
  if (a.vitals.health <= 0) return refuse(c, mode, 'you are not alive');
  if (mode === 'trial' || mode === 'continue') return supportStep(c, mode);
  return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
}

export const LONG_EX27_BASAL_FUEL: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Apply a bounded one-round basal fuel step to the acting body, built on the shared reserve-mobilisation code. Each step inspects the body update for a finite fuel source, a basal fuel demand and a separable fuel-related deficit; none is represented, so trial and continue are blocked before any payment with zero conversion and the failed checks.',
  reuse: {
    experiment:
      'mobilize-physiological-reserves@1 (handler long.mobilize-physiological-reserves: its argument validation, body guards, development gate probes and step ledger, through pure added exports); assess-fasting-metabolism@1 (its documented limits, cited, not run or charged); the foundation-forest@1 body update (forestPhysiology) and rest (forest.rest), read only on discarded copies through the gate',
    source:
      'long-ex27-reserve-mobilization.ts (developmentGate, mobilizationLedger, MOBILIZE, mobilizationStepArgs, mobilizationBodyGuards, mobilizationVitals, mobilizationUnits); long-ex27-fasting-assessment.ts (FASTING_MISSING); forest-environment.ts (forestPhysiology on copies); forest-foundation.ts (forest.rest on copies); continuous-base.ts (v7ObjectSchema; v7Spend, only for a committed debit, never reached here); forest-climate.ts (forestEvent); open-foundation.ts openRemember is not called: a blocked request writes no knowledge and no information event',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the fuel-source and deficit inspection, the transaction validation, the step lifecycle and events. No hook or process.',
  },
  abilities: [
    {
      id: ID,
      name: 'Apply bounded basal fuel support',
      function:
        'Apply a bounded one-round fuel step to your own body while you starve, only if the body rules show a finite fuel source, a basal fuel demand and a separable fuel-related deficit. Here none is shown: energy is effort capacity that rest restores, the body update draws no energy and the starvation loss is fixed, so trial and continue are blocked at no cost with the failed checks.',
      equivalence: 'body:basal-fuel:bounded-step:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          maxDebit: { type: 'number', minimum: 0, maximum: P.maxDebit },
          duration: { type: 'integer', enum: [...P.durations] },
          ruleRevision: { type: 'string' },
          body: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. trial and continue: maxDebit above 0, at most and by default 0.5 energy a round, overhead included; duration 1 or 2 rounds; ruleRevision is the expected physiological-rule revision. Each step needs a living body, satiety 0, health 20+, 10 energy kept after all charges, fresh checks this round and a verified rule. A blocked or refused request costs nothing and needs no assessment. stop: immediate and free. Only your own body.',
      effects:
        "With a verified rule, one round debits only eligible fuel within maxDebit, useful output at most that round's basal demand, recorded as depleted fuel, output, overhead and unused demand; never refunded or credited to effort or heat. Here no rule exists: blocked, zero conversion, failed checks named. Never feeds, heals, warms, raises satiety, health or energy, or changes the starvation loss; hunger and cold continue; no reward.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.step,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Each step is one round, validated whole and committed once. continue authorizes only the next round, at most 2 committed rounds before renewed validation; no catch-up. stop, failed checks or death end any authorization before commit at no cost; nothing is refunded. Nothing runs on its own.',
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

export { ID as BASAL_FUEL_ID, REVISION as BASAL_FUEL_REVISION };
