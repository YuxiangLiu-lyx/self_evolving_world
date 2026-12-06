import type { V7Actor, V7Data, V7Vital, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { EXERTION, EXERTION_UNIT } from './long-ex27-exertion-physics.js';
import {
  CAPACITY_BASIS,
  CAPACITY_MODEL,
  CAPACITY_REVISION,
  capacityLimit,
  capacityRecord,
} from './long-ex27-capacity-exertion-physics.js';
import {
  COLD_RESPONSE,
  COLD_RESPONSE_REVISION,
} from './long-ex27-cold-response-physics.js';
import {
  HEAT_CONTROL_REVISION,
  reserveHeatLedger,
} from './long-ex27-reserve-heat-control-physics.js';
import {
  THERMO,
  THERMO_REVISION,
  blocked as thermoBlocked,
  restedThisRound,
  thermoRecord,
} from './long-ex27-thermoregulation-physics.js';

/** ex27: stationary cold thermogenesis. The non-locomotor physiological capacity rule (supported
 * shivering of the acting body below the cold-damage line), its persistent fatigue state with
 * recovery, the person's run record, the one per-round thermoregulation ledger and the single
 * gated physiology hook.
 *
 * Capacity: the round's duration and the energy of one MET-second above rest are read from
 * capacity-checked-stationary-exertion@1's anchor (an 80th of the climate day, 1080 s; navigate's
 * 1.6-energy round as 2.5 MET above rest), unchanged. Shivering's sustained output is a cited
 * multiple of resting expenditure; the combined thermogenesis of a supported round (the
 * automatic reserve step of reserve-thermoregulation@1 plus the additional debit) never exceeds
 * it. Heat is reserve-thermoregulation@1's conversion (0.35/3 a unit, efficiency 1), applied once
 * to the additional debit only.
 *
 * Temperature limits: applicability is below the world's cold-damage line (7). The minimum is
 * derived, not copied: the world's body heat capacity (60/7 energy a degree) and the same MET
 * anchor give the size of one world degree in kelvin of mean body temperature; the cold-damage
 * line is read as the clinical hypothermia line (35 C) and the minimum is where shivering is
 * expected to fail (32 C). Every external value is a labelled modelling assumption. */
export const SHIVER_ID = 'stationary-cold-thermogenesis';
export const SHIVER_REVISION = `${SHIVER_ID}@1`;
export const SHIVER_STATE = `long:work:${SHIVER_ID}`;
export const SHIVER_MODEL = {
  secondsPerDay: 86400,
  restMet: 1,
  /** Sustained shivering: 2.5 x resting expenditure (mid-band of 2-3 x); peak about 5 x. */
  sustainedMultiple: 2.5,
  peakMultiple: 5,
  /** 1 MET = 1 kcal per kg per hour; 4184 J per kcal. */
  joulesPerMetSecondKg: 4184 / 3600,
  /** Mean specific heat of body tissue, J per kg per kelvin (0.83 kcal per kg per kelvin). */
  specificHeat: 3470,
  /** The clinical hypothermia line read as the world's cold-damage line, and the core
   * temperature below which shivering is expected to fail (C). */
  onsetCelsius: 35,
  ceaseCelsius: 32,
  /** Fatigue: seconds of shivering at the sustained rate; limit 3 h; a round without a
   * supported step recovers 540 s. */
  fatigueLimit: 10800,
  recoveryPerRound: 540,
} as const;
const M = SHIVER_MODEL;
export const SHIVER = {
  /** assess-cold-response@1's assessment cost and checks, reused (not stacked). */
  observe: COLD_RESPONSE.observe,
  observeReserve: COLD_RESPONSE.reserve,
  health: COLD_RESPONSE.collapse,
  /** Energy kept after the whole combined debit; satiety after hunger. */
  reserve: THERMO.energyFloor,
  satiety: THERMO.satietyFloor,
  /** The applicability line (forestPhysiology's cold damage) and this version's target. */
  cold: EXERTION.cold,
  maxGoal: EXERTION.cold,
  damage: COLD_RESPONSE.damage,
  heatPerEnergy: THERMO.heatPerEnergy,
  efficiency: THERMO.efficiency,
  resolution: EXERTION.resolution,
  maxRequest: 1,
  maxEnergyCeiling: 8,
  maxRoundCeiling: 8,
  keepSteps: 6,
} as const;
const P = SHIVER;
export const SHIVER_BASIS = {
  roundAndMet: `${CAPACITY_REVISION}: ${CAPACITY_BASIS.assumptions[2]}; ${CAPACITY_BASIS.assumptions[1]} (${CAPACITY_BASIS.walking})`,
  shivering:
    'Haman F, Blondin DP 2017, Temperature 4(3):217-26: shivering raises heat production to about 2-3 x resting over hours of cold exposure and up to about 5 x briefly; Eyolfson DA et al. 2001, Eur J Appl Physiol 84:100-6: peak shivering near 5 x resting',
  staging:
    'Brown DJA et al. 2012, N Engl J Med 367:1930-8 (Swiss staging): HT I 35-32 C, conscious with shivering; HT II 32-28 C, impaired consciousness, shivering may stop',
  specificHeat:
    'Burton AC 1935, J Nutr 9:261-80: mean specific heat of body tissue 0.83 kcal/(kg K), 3.47 kJ/(kg K)',
  fatigue:
    'Tikuisis P et al. 2002, Eur J Appl Physiol 87:50-8 (shivering endurance and fatigue in cold immersion) frames a finite budget; 3 h and the recovery rate are not measured limits of this body',
  assumptions: [
    'the cold-damage line 7 is read as the clinical hypothermia line, 35 C core; mean body temperature is used for core, which reaches the limit earlier (conservative)',
    'sustained supported shivering is 2.5 x resting (1.5 MET above rest), flat between the minimum and 7; peak output is never permitted',
    "the automatic reserve step is part of the round's thermogenesis and counts against that capacity",
    'the energy debit is the whole expenditure (energy is expenditure above rest here); no satiety is debited, so the same expenditure is not charged twice; hunger stays 0.9 a round',
    'fatigue counts seconds of shivering at the sustained rate in supported rounds (limit 10800 s); each round without a supported step recovers 540 s; no food or energy is restored by it',
    'shivering is stationary muscle tremor: no displacement and no outside work, so all of the debit stays as heat (efficiency 1)',
  ],
} as const;
export const SHIVER_EVENTS = {
  assessed: 'cold-thermogenesis-assessed',
  accepted: 'cold-thermogenesis-accepted',
  step: 'cold-thermogenesis-step',
  stopped: 'cold-thermogenesis-stopped',
  status: 'cold-thermogenesis-status',
  refused: 'cold-thermogenesis-refused',
} as const;
/** The reused revisions, recorded in every record and event. */
export const SHIVER_SOURCES = {
  assessment: COLD_RESPONSE_REVISION,
  conversion: THERMO_REVISION,
  conversionHandler: 'long.reserve-thermoregulation',
  reserveHeatLedger: HEAT_CONTROL_REVISION,
  roundAndMet: CAPACITY_REVISION,
  bodyUpdate: 'foundation-forest@1',
  unchanged: 'controlled-exertion@1, bounded-measured-exertion@1 (not used)',
} as const;

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** The capacity rule's derived quantities for this world. */
export interface ShiverCapacity extends V7Data {
  roundSeconds: number;
  energyPerMetRound: number;
  capacity: number;
  peak: number;
  kelvinPerDegree: number;
  minimum: number;
}
export function shiverCapacity(w: V7World): ShiverCapacity {
  const ref = capacityLimit(w, 0),
    seconds = Number(ref.roundSeconds),
    walk = Number((ref.reference as V7Data).walkingRound),
    perMetSecond =
      walk / (seconds * (CAPACITY_MODEL.walkMet - CAPACITY_MODEL.restMet)),
    joulesPerEnergyKg = M.joulesPerMetSecondKg / perMetSecond,
    kelvin = (THERMO.bodyHeatCapacity * joulesPerEnergyKg) / M.specificHeat;
  return {
    roundSeconds: seconds,
    energyPerMetRound: round(perMetSecond * seconds),
    capacity: round(perMetSecond * seconds * (M.sustainedMultiple - M.restMet)),
    peak: round(perMetSecond * seconds * (M.peakMultiple - M.restMet)),
    kelvinPerDegree: round(kelvin),
    minimum: round(P.cold - (M.onsetCelsius - M.ceaseCelsius) / kelvin),
  };
}
/** The model as reported: derivation, limits, fatigue and basis. */
export function shiverModel(w: V7World): V7Data {
  const c = shiverCapacity(w);
  return {
    ...c,
    derivation: `capacity = ${String(c.energyPerMetRound)} energy per MET-round x (${String(M.sustainedMultiple)} - 1); one world degree = (60/7 energy) x (energy in J/kg) / ${String(M.specificHeat)} J/(kg K) = ${String(c.kelvinPerDegree)} K; minimum = 7 - (35 - 32) / ${String(c.kelvinPerDegree)}`,
    applicability: `body after the ordinary update below ${String(P.cold)} and at least ${String(c.minimum)}`,
    fatigue: {
      limit: M.fatigueLimit,
      recoveryPerRound: M.recoveryPerRound,
      unit: 'seconds of shivering at the sustained rate',
    },
    satietyDebit: 0,
    hungerPerRound: 0.9,
    basis: { ...SHIVER_BASIS, assumptions: [...SHIVER_BASIS.assumptions] },
  };
}

export interface ShiverFatigue extends V7Data {
  seconds: number;
  limit: number;
  lastTick: number | null;
  recoveredTotal: number;
}
export interface ShiverBody extends V7Data {
  temperature: number;
  energy: number;
  satiety: number;
  health: number;
}
/** One committed step: the round's single thermoregulation ledger and its measurement. */
export interface ShiverStep extends V7Data {
  n: number;
  tick: number;
  pre: ShiverBody;
  ordinary: number;
  baseline: number;
  post: ShiverBody;
  automaticDebit: number;
  automaticHeat: number;
  additionalDebit: number;
  additionalHeat: number;
  combinedDebit: number;
  capacity: number;
  clipped: boolean;
  bound: string;
  netChange: number;
  ordinaryChange: number;
  additionalEffect: number;
  coldDamage: number;
  healthChange: number;
  fatigueBefore: number;
  fatigueAfter: number;
  outcome: string;
}
export interface ShiverRun extends V7Data {
  actionId: string;
  status: 'pending' | 'paused' | 'stopped';
  request: number;
  energyCeiling: number;
  roundCeiling: number;
  goal: number;
  startTick: number;
  pendingTick: number | null;
  rounds: number;
  debited: number;
  /** Automatic plus additional debit of the committed rounds: the total the ceiling counts. */
  combined: number;
  heat: number;
  steps: ShiverStep[];
  stopReason: string | null;
}
export interface ShiverRecord extends V7Data {
  operation: string;
  revision: string;
  actor: string;
  fatigue: ShiverFatigue;
  run: ShiverRun | null;
  ledger: V7Data | null;
}

export function shiverRecord(a: V7Actor): ShiverRecord | null {
  const raw = a.extensionState[SHIVER_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === SHIVER_ID
    ? (raw as ShiverRecord)
    : null;
}
export function shiverRecordFor(a: V7Actor): ShiverRecord {
  const r = shiverRecord(a) ?? {
    operation: SHIVER_ID,
    revision: SHIVER_REVISION,
    actor: a.id,
    fatigue: {
      seconds: 0,
      limit: M.fatigueLimit,
      lastTick: null,
      recoveredTotal: 0,
    },
    run: null,
    ledger: null,
  };
  a.extensionState[SHIVER_STATE] = r;
  return r;
}
export const shiverOpen = (r: ShiverRun | null | undefined): boolean =>
  r?.status === 'pending' || r?.status === 'paused';

/** Fatigue at the start of round tick: every whole round since the last supported step recovered
 * 540 s. Pure; the record changes only when a step commits. */
export function shiverFatigueAt(
  f: ShiverFatigue | null | undefined,
  tick: number,
): { seconds: number; recovered: number } {
  if (!f || f.lastTick === null) return { seconds: 0, recovered: 0 };
  const rounds = Math.max(0, tick - f.lastTick - 1),
    recovered = round(Math.min(f.seconds, rounds * M.recoveryPerRound));
  return { seconds: round(f.seconds - recovered), recovered };
}

/** The additional debit and heat of a round, bounded by remaining combined capacity (fatigue
 * lowers it), the request, the energy kept, the run's energy ceiling and the goal headroom. */
export function shiverPlan(
  w: V7World,
  input: {
    body: number;
    automaticDebit: number;
    energyAfterAutomatic: number;
    fatigue: number;
    request: number;
    ceilingLeft: number;
    goal: number;
  },
): {
  debit: number;
  heat: number;
  clipped: boolean;
  bound: string;
  permitted: number;
  remaining: number;
} {
  const c = shiverCapacity(w),
    room = Math.max(0, M.fatigueLimit - input.fatigue),
    permitted = round(c.capacity * Math.min(1, room / c.roundSeconds)),
    remaining = round(Math.max(0, permitted - input.automaticDebit));
  const bounds: [string, number][] = [
    ['combined capacity', remaining],
    ['request', input.request],
    ['energy kept at 10', round(input.energyAfterAutomatic - P.reserve)],
    ['energy ceiling', round(input.ceilingLeft - input.automaticDebit)],
  ];
  const [bound, raw] = bounds.reduce((m, b) => (b[1] < m[1] ? b : m));
  let debit = round(Math.max(0, raw)),
    heat = round(debit * P.heatPerEnergy);
  const headroom = round(Math.max(0, input.goal - input.body));
  if (heat > headroom) {
    heat = headroom;
    debit = round(headroom / P.heatPerEnergy);
    return { debit, heat, clipped: true, bound: 'goal', permitted, remaining };
  }
  return { debit, heat, clipped: false, bound, permitted, remaining };
}

const outcomeOf = (net: number, heat: number): string =>
  net > P.resolution
    ? 'warming'
    : net < -P.resolution
      ? heat > 0
        ? 'reduced-cooling'
        : 'cooling'
      : 'unchanged';

/** Event metadata with the reusable renderer description. Shivering motion is shown only for a
 * committed step with an additional debit; blocked and unresolved states never show warming. */
export function shiverEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  visual: { phase: string; outcome: string | null; shivering?: boolean },
): void {
  const shivering = visual.shivering === true;
  forestEvent(
    w,
    type,
    description,
    a.position,
    a.id,
    {
      operation: SHIVER_ID,
      revision: SHIVER_REVISION,
      actor: a.id,
      tick: w.tick,
      sources: { ...SHIVER_SOURCES },
      unit: EXERTION_UNIT,
      reward: 'none',
      ...data,
      visual: {
        component: 'body-thermal-state',
        phase: visual.phase,
        outcome: visual.outcome,
        units: { temperature: EXERTION_UNIT, energy: 'world energy units' },
        target: typeof data.goal === 'number' ? data.goal : null,
        animate: shivering,
        motion: shivering ? 'shivering' : 'none',
        displacement: 0,
        warmingShown: visual.outcome === 'warming',
        overlay: shivering
          ? 'explanatory metadata: modelled heat from your own reserve, not fire or equipment'
          : null,
      },
    },
    a.id,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = SHIVER_ID;
}

/** Closes a run once: no refund, no catch-up; fatigue and committed evidence stay. */
export function shiverClose(
  w: V7World,
  a: V7Actor,
  r: ShiverRun,
  reason: string,
  cause: string,
  extra: V7Data = {},
): void {
  const before = r.status;
  r.status = 'stopped';
  r.pendingTick = null;
  r.stopReason = reason;
  shiverEvent(
    w,
    a,
    SHIVER_EVENTS.stopped,
    `Supported shivering run stopped: ${reason}. ${String(r.rounds)} committed round(s), ${fixed(r.debited)} energy and ${signed(r.heat)} heat stay recorded; unused allowance released without refund; nothing resumes by itself. Automatic reserve thermoregulation continues under its own rules.`,
    {
      actionId: r.actionId,
      mode: 'stop',
      cause,
      stopReason: reason,
      previous: before,
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      ceilings: {
        energy: r.energyCeiling,
        rounds: r.roundCeiling,
        goal: r.goal,
      },
      debited: r.debited,
      combined: r.combined,
      heat: r.heat,
      fatigue: shiverFatigueAt(shiverRecord(a)?.fatigue, w.tick).seconds,
      paidEnergy: 0,
      ...extra,
    },
    { phase: 'stopped', outcome: null },
  );
}

const body = (v: V7Vital): ShiverBody => ({
  temperature: round(v.temperature),
  energy: round(v.energy),
  satiety: round(v.satiety),
  health: round(v.health),
});

/** After the ordinary update, injury, the automatic reserve step and any manual reserve-heat
 * round: rechecks a step pending now and commits its additional debit and heat together once, or
 * ends the run with nothing spent. Nothing unless this revision is installed and this person has
 * a step of it pending this round. */
export function shiverAfterPhysiology(
  w: V7World,
  a: V7Actor,
  before: V7Vital,
): void {
  if (!w.revisions.includes(SHIVER_REVISION)) return;
  const rec = shiverRecord(a),
    r = rec?.run;
  if (!rec || r?.status !== 'pending' || r.pendingTick !== w.tick) return;
  const v = a.vitals,
    c = shiverCapacity(w),
    t = thermoRecord(a)?.lastStep,
    own = t?.tick === w.tick,
    ledger = reserveHeatLedger(w, a),
    auto = ledger.find((e) => e.producer === THERMO_REVISION),
    manual = ledger.find((e) => e.producer !== THERMO_REVISION),
    autoDebit = auto?.debit ?? 0,
    autoHeat = auto?.heat ?? 0,
    ordinary = own ? t.counterfactual.temperature : round(v.temperature),
    rested = restedThisRound(w, a),
    fatigue = shiverFatigueAt(rec.fatigue, w.tick),
    pre = body(before),
    healthChange = round(v.health - before.health),
    coldDamage = round(Math.max(0, P.cold - ordinary) * P.damage),
    otherInjury = round(-healthChange - coldDamage),
    last = r.steps.at(-1),
    plan = shiverPlan(w, {
      body: round(v.temperature),
      automaticDebit: autoDebit,
      energyAfterAutomatic: round(v.energy - rested),
      fatigue: fatigue.seconds,
      request: r.request,
      ceilingLeft: round(r.energyCeiling - r.combined),
      goal: r.goal,
    }),
    check = thermoBlocked(v, rested, plan.debit);
  const failed = [
    ...(v.health <= 0 ? ['death'] : []),
    ...(v.health < P.health ? ['health below 20'] : []),
    ...(otherInjury > 1e-6
      ? [
          `new injury this round (${fixed(otherInjury)} health beyond the ongoing cold damage)`,
        ]
      : []),
    ...(last && coldDamage > last.coldDamage + 1e-6
      ? [
          `deepening cold injury (${fixed(coldDamage)} this round, ${fixed(last.coldDamage)} in the last)`,
        ]
      : []),
    ...(manual ? [`${manual.producer} committed reserve heat this round`] : []),
    ...(ordinary >= P.cold
      ? ['not applicable: ordinary body at or above 7']
      : []),
    ...(ordinary < c.minimum
      ? [
          `ordinary body ${fixed(ordinary)} below the ${String(c.minimum)} minimum (shivering assumed to fail)`,
        ]
      : []),
    ...(v.temperature >= r.goal - 1e-9 ? ['target already reached'] : []),
    ...(v.satiety < P.satiety ? ['satiety below 10 after hunger'] : []),
    ...(plan.remaining <= 0
      ? [
          plan.permitted <= 0
            ? 'fatigue limit reached'
            : 'the automatic step used the whole combined capacity',
        ]
      : plan.debit <= 0
        ? [`no additional debit possible (bound: ${plan.bound})`]
        : []),
    ...(check ? [`reserve check: ${check}`] : []),
  ];
  const common = {
    actionId: r.actionId,
    pre,
    ordinary,
    ordinaryChange: round(ordinary - pre.temperature),
    automatic: { producer: THERMO_REVISION, debit: autoDebit, heat: autoHeat },
    injury: { healthChange, coldDamage, other: Math.max(0, otherInjury) },
    ceilings: { energy: r.energyCeiling, rounds: r.roundCeiling, goal: r.goal },
    goal: r.goal,
    capacity: c,
  };
  if (failed.length) {
    rec.ledger = {
      tick: w.tick,
      automatic: common.automatic,
      additional: { debit: 0, heat: 0 },
      combinedDebit: autoDebit,
      committed: false,
    };
    shiverClose(
      w,
      a,
      r,
      `rechecked after the ordinary update: ${failed.join('; ')}; no additional debit or heat`,
      'check',
      { ...common, failedChecks: failed, post: body(v) },
    );
    return;
  }
  // One atomic transaction: the additional debit and its heat together, once this round.
  v.energy = round(v.energy - plan.debit);
  v.temperature = round(v.temperature + plan.heat);
  const combined = round(autoDebit + plan.debit),
    added = round((c.roundSeconds * combined) / c.capacity),
    after = round(Math.min(M.fatigueLimit, fatigue.seconds + added));
  rec.fatigue = {
    seconds: after,
    limit: M.fatigueLimit,
    lastTick: w.tick,
    recoveredTotal: round(rec.fatigue.recoveredTotal + fatigue.recovered),
  };
  r.rounds += 1;
  r.debited = round(r.debited + plan.debit);
  r.combined = round(r.combined + combined);
  r.heat = round(r.heat + plan.heat);
  r.pendingTick = null;
  const post = body(v),
    baseline = round(ordinary + autoHeat),
    net = round(post.temperature - pre.temperature),
    outcome = outcomeOf(net, plan.heat);
  const step: ShiverStep = {
    n: r.rounds,
    tick: w.tick,
    pre,
    ordinary,
    baseline,
    post,
    automaticDebit: autoDebit,
    automaticHeat: autoHeat,
    additionalDebit: plan.debit,
    additionalHeat: plan.heat,
    combinedDebit: combined,
    capacity: c.capacity,
    clipped: plan.clipped,
    bound: plan.bound,
    netChange: net,
    ordinaryChange: round(ordinary - pre.temperature),
    additionalEffect: round(post.temperature - baseline),
    coldDamage,
    healthChange,
    fatigueBefore: fatigue.seconds,
    fatigueAfter: after,
    outcome,
  };
  r.steps = [...r.steps, step].slice(-P.keepSteps);
  rec.ledger = {
    tick: w.tick,
    automatic: common.automatic,
    additional: { debit: plan.debit, heat: plan.heat },
    combinedDebit: combined,
    permitted: plan.permitted,
    committed: true,
  };
  const climate = forestClimate(w, a.position);
  shiverEvent(
    w,
    a,
    SHIVER_EVENTS.step,
    `Supported shivering round ${String(r.rounds)}: body ${fixed(pre.temperature)} at the round start, ${fixed(ordinary)} after the ordinary update (cold damage ${fixed(coldDamage)}, not undone), +${fixed(autoHeat)} automatic reserve heat (${fixed(autoDebit)} energy, modelled baseline ${fixed(baseline)}), +${fixed(plan.heat)} from ${fixed(plan.debit)} additional energy (bound: ${plan.bound}${plan.clipped ? ', limited at the goal' : ''}), ${fixed(post.temperature)} now: net ${signed(net)}, ${outcome}. Fatigue ${fixed(fatigue.seconds)} to ${fixed(after)} of ${String(M.fatigueLimit)} s. No movement; satiety only by ordinary hunger.`,
    {
      ...common,
      mode: 'step',
      step,
      measured: {
        label: 'measured: your body at the round start and now',
        before: pre.temperature,
        after: post.temperature,
        netChange: net,
      },
      modelled: {
        label:
          'modelled: the ordinary update and the automatic step as the baseline without this support; heat from the debit at 0.1167 per energy',
        baseline,
        additionalEffect: step.additionalEffect,
        heatPerEnergy: round(P.heatPerEnergy),
      },
      additional: { debit: plan.debit, heat: plan.heat },
      post,
      netChange: net,
      outcome,
      fatigue: { before: fatigue.seconds, after, limit: M.fatigueLimit },
      air: climate.temperature,
      indoor: climate.indoor,
      ceilingUsed: r.combined,
      sustainability:
        'not established: one measured round under these conditions only',
      paidEnergy: plan.debit,
    },
    { phase: 'active', outcome, shivering: plan.debit > 0 },
  );
  const next = shiverPlan(w, {
    body: post.temperature,
    automaticDebit: 0,
    energyAfterAutomatic: post.energy,
    fatigue: after,
    request: r.request,
    ceilingLeft: round(r.energyCeiling - r.combined),
    goal: r.goal,
  });
  const stops = [
    ...(post.temperature >= r.goal - 1e-9 || plan.clipped
      ? ['target reached']
      : []),
    ...(r.rounds >= r.roundCeiling ? ['round ceiling reached'] : []),
    ...(r.combined >= r.energyCeiling - 1e-9 ? ['energy ceiling reached'] : []),
    ...(next.permitted <= 0 ? ['fatigue limit reached'] : []),
    ...(post.energy - P.reserve <= 1e-9 ? ['energy reserve limit'] : []),
    ...(net <= P.resolution
      ? [`no net warming above 0.001 (${outcome}, net ${signed(net)})`]
      : []),
  ];
  if (stops.length) {
    shiverClose(w, a, r, stops.join('; '), 'rule', { step });
    return;
  }
  r.status = 'paused';
  shiverEvent(
    w,
    a,
    SHIVER_EVENTS.status,
    `Paused after round ${String(r.rounds)} of at most ${String(r.roundCeiling)}: continue needs your command and fresh checks; stop ends it. Nothing runs by itself.`,
    {
      actionId: r.actionId,
      mode: 'pause',
      status: 'paused',
      progress: { rounds: r.rounds, roundCeiling: r.roundCeiling },
      debited: r.debited,
      goal: r.goal,
      fatigue: after,
      paidEnergy: 0,
    },
    { phase: 'paused', outcome },
  );
}

/** Death ends an open run once: no heat, no refund; committed rounds stay. */
export function shiverDeath(w: V7World, a: V7Actor): void {
  const r = shiverRecord(a)?.run;
  if (r && shiverOpen(r)) shiverClose(w, a, r, 'ended by death', 'death');
}

/** Whether another operation has a round of its own committed now (an incompatible action). */
export function shiverIncompatible(w: V7World, a: V7Actor): string | null {
  const p = capacityRecord(a)?.run?.pending;
  if (p && p.tick === w.tick)
    return `${CAPACITY_REVISION} has a round committed now`;
  const manual = reserveHeatLedger(w, a).find(
    (e) => e.producer !== THERMO_REVISION,
  );
  return manual ? `${manual.producer} committed reserve heat now` : null;
}
