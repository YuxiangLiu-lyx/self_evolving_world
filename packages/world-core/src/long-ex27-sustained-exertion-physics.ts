import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import {
  CAPACITY,
  CAPACITY_EVENTS,
  CAPACITY_MODEL,
  CAPACITY_REVISION,
  capacityDown,
  capacityEvaluation,
  capacityLimit,
  capacityRecord,
} from './long-ex27-capacity-exertion-physics.js';
import type { CapacityRun } from './long-ex27-capacity-exertion-physics.js';
import { forestClimate } from './forest-climate.js';
import { EXERTION } from './long-ex27-exertion-physics.js';
import type { RewarmingStep } from './long-ex27-metabolic-rewarming-physics.js';

/** ex27: capacity-bounded sustained work. A second movement mode for the run ledger of
 * capacity-checked-stationary-exertion@1: steady stepping in place for the whole round at one
 * constant moderate intensity. Its rule is derived from that revision's anchor (the round's
 * duration and navigate's 1.6-energy round as walking at 3.5 MET), its persistent fatigue state
 * and its recovery of 360 s a round: fatigue accrues only above walking intensity, scaled to the
 * vigorous line, and one round's accrual may not exceed one recovery round. The run, the heat of
 * a committed debit (the only conversion), the settling, the stop rules and the cycle verdict are
 * that revision's own, unchanged. The one hook here only labels this round's measurement events
 * of a round committed through this operation; it changes no vital and adds no heat. */
export const SUSTAINED_ID = 'capacity-bounded-sustained-work';
export const SUSTAINED_REVISION = `${SUSTAINED_ID}@1`;
export const SUSTAINED_STATE = `long:work:${SUSTAINED_ID}`;
/** The one implemented sustained mode. */
export const SUSTAINED_MODE = 'steady-stepping-in-place';
/** A mode named and resolved as not sustainable under this rule; never offered. */
export const SUSTAINED_UNAVAILABLE = [
  {
    mode: 'continuous-vigorous-stepping',
    status: 'unavailable',
    reason:
      'a whole round at 6 MET would debit 3.2 and accrue 1080 s of fatigue, three recovery rounds of 360 s; it fills the 1800 s limit within two rounds, so it is not a sustained mode here',
  },
] as const;
export const SUSTAINED_EVENTS = {
  assessed: 'sustained-work-assessed',
  started: 'sustained-effort-started',
  refused: 'sustained-work-refused',
} as const;
/** The rule's own quantities beyond capacity-checked-stationary-exertion@1's model. */
export const SUSTAINED_MODEL = {
  /** Fatigue-free line: walking (navigate is unlimited and accrues no fatigue in this world). */
  freeMet: CAPACITY_MODEL.walkMet,
  /** The intensity at which one second of stepping counts one second of fatigue. */
  fullMet: CAPACITY_MODEL.vigorousMet,
  /** Cadence interpolation anchors (steps a minute at 3 and 6 MET). */
  cadenceAt3: CAPACITY_MODEL.moderateCadence,
  cadenceAt6: CAPACITY_MODEL.maxCadence,
} as const;
export const SUSTAINED_BASIS = {
  intensity:
    'Garber et al. 2011, ACSM position stand (Med Sci Sports Exerc 43:1334-59): moderate intensity is 3.0-5.9 MET; the ceiling here, 4.33 MET, lies inside it',
  cadence:
    'Tudor-Locke et al. 2018 (Br J Sports Med 52:776-88): about 100 steps/min for 3 MET and 130 for 6 MET; cadence is interpolated between them',
  anchor: `${CAPACITY_REVISION}: a round of 1080 s, navigate's 1.6-energy round as walking at 3.5 MET (2.5 above rest), its fatigue limit 1800 s and recovery 360 s a round without effort`,
  assumptions: [
    'stepping in place without pauses for the whole round at one constant intensity; no displacement',
    'debit = 1.6 x (MET - 1) / 2.5, the anchor applied to the whole round',
    'fatigue accrues 1080 x (MET - 3.5) / 2.5 s a round: none at walking intensity, one second a second at the 6 MET vigorous line, linear between',
    "one round's accrual is at most one recovery round's 360 s, so the ceiling is 4.333 MET, 2.13 energy; this bounds fatigue only and asserts no thermal balance",
    'fatigue is the same persistent state as the vigorous intervals; no exhaustion injury is represented',
  ],
} as const;

const round = (x: number) => v7RoundNumber(x);

/** The record this operation keeps: the runs it started and its last committed round. */
export interface SustainedRecord extends V7Data {
  operation: string;
  revision: string;
  actor: string;
  runs: string[];
  committedTick: number | null;
  committedKind: string | null;
  labelledTick: number | null;
}
export function sustainedRecord(a: V7Actor): SustainedRecord | null {
  const raw = a.extensionState[SUSTAINED_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === SUSTAINED_ID
    ? (raw as SustainedRecord)
    : null;
}
/** The open or last run of the shared ledger when this operation started it. */
export function sustainedRun(a: V7Actor): CapacityRun | null {
  const r = capacityRecord(a)?.run,
    mine = sustainedRecord(a)?.runs ?? [];
  return r && r.movement === SUSTAINED_MODE && mine.includes(r.actionId)
    ? r
    : null;
}

/** MET of a whole round of steady stepping for a debit, and the inverse. */
function anchor(w: V7World): { seconds: number; walk: number } {
  const ref = capacityLimit(w, 0),
    reference = ref.reference as V7Data;
  return {
    seconds: Number(ref.roundSeconds),
    walk: Number(reference.walkingRound),
  };
}
const span = () => CAPACITY_MODEL.walkMet - CAPACITY_MODEL.restMet;
export function sustainedMet(w: V7World, debit: number): number {
  const { walk } = anchor(w);
  return round(CAPACITY_MODEL.restMet + (debit * span()) / walk);
}
export function sustainedDebitAt(w: V7World, met: number): number {
  const { walk } = anchor(w);
  return round((walk * (met - CAPACITY_MODEL.restMet)) / span());
}
/** Fatigue seconds a round of steady stepping at this debit accrues. */
export function sustainedAccrual(w: V7World, debit: number): number {
  const { seconds } = anchor(w),
    M = SUSTAINED_MODEL;
  return round(
    (seconds * Math.max(0, sustainedMet(w, debit) - M.freeMet)) /
      (M.fullMet - M.freeMet),
  );
}

/** The published rule now, for a fatigue level: duration, intensity ceiling, cadence, accrual,
 * recovery and the permitted debit of one round. */
export function sustainedLimit(w: V7World, fatigue: number): V7Data {
  const M = SUSTAINED_MODEL,
    { seconds, walk } = anchor(w),
    recovery = CAPACITY_MODEL.recoveryPerRound,
    ceilingMet = round(
      M.freeMet + ((M.fullMet - M.freeMet) * recovery) / seconds,
    ),
    room = round(Math.max(0, CAPACITY_MODEL.fatigueLimit - fatigue)),
    roomMet = round(M.freeMet + ((M.fullMet - M.freeMet) * room) / seconds),
    met = Math.min(ceilingMet, roomMet),
    raw = capacityDown(sustainedDebitAt(w, met)),
    permitted =
      raw >= CAPACITY.minimum && sustainedAccrual(w, raw) <= room + 1e-9
        ? raw
        : 0,
    cadence = (x: number) =>
      round(M.cadenceAt3 + ((M.cadenceAt6 - M.cadenceAt3) * (x - 3)) / 3);
  return {
    mode: SUSTAINED_MODE,
    revision: SUSTAINED_REVISION,
    duration: {
      roundSeconds: seconds,
      effortSeconds: seconds,
      pauses: 'none',
      rounds: 'one round a command',
    },
    intensity: {
      unit: 'MET',
      minimum: sustainedMet(w, CAPACITY.minimum),
      ceiling: ceilingMet,
      permittedNow: permitted ? sustainedMet(w, permitted) : 0,
      fatigueFreeLine: M.freeMet,
    },
    cadence: {
      unit: 'steps a minute, interpolated',
      atMinimum: cadence(sustainedMet(w, CAPACITY.minimum)),
      atCeiling: cadence(ceilingMet),
    },
    energy: {
      minimum: CAPACITY.minimum,
      ceiling: capacityDown(sustainedDebitAt(w, ceilingMet)),
      permitted,
      rule: `debit = ${String(walk)} x (MET - 1) / ${String(span())}, to 0.01 down`,
    },
    fatigue: {
      seconds: round(fatigue),
      limit: CAPACITY_MODEL.fatigueLimit,
      room,
      accrualRule: `${String(seconds)} x (MET - ${String(M.freeMet)}) / ${String(M.fullMet - M.freeMet)} s a round`,
      accrualAtCeiling: sustainedAccrual(
        w,
        capacityDown(sustainedDebitAt(w, ceilingMet)),
      ),
      recoveryPerRound: recovery,
      recovery: `${CAPACITY_REVISION}'s rule: ${String(recovery)} s in a round without effort; stop never resets it`,
    },
    heat: {
      perEnergy: round(EXERTION.heatPerEnergy),
      atMost: round(EXERTION.heatPerEnergy * permitted),
      cap: EXERTION.hot,
    },
    available: permitted >= CAPACITY.minimum,
    unavailable: SUSTAINED_UNAVAILABLE.map((x) => ({ ...x })),
    basis: {
      ...SUSTAINED_BASIS,
      assumptions: [...SUSTAINED_BASIS.assumptions],
    },
  };
}

/** capacity-checked-stationary-exertion@1's evaluation plus the fatigue balance of each
 * complete cycle; the sustained label needs its candidate verdict and no fatigue rise. */
export function sustainedEvaluation(r: CapacityRun | null | undefined): V7Data {
  const base = capacityEvaluation(r),
    steps: RewarmingStep[] = r?.steps ?? [],
    cycles: RewarmingStep[][] = [];
  let current: RewarmingStep[] = [];
  for (const x of steps) {
    if (x.kind === 'effort' && current.some((y) => y.kind === 'recovery')) {
      cycles.push(current);
      current = [];
    }
    current.push(x);
  }
  cycles.push(current);
  const fatigueOf = (x: RewarmingStep | undefined, k: 'before' | 'after') =>
      Number((x?.fatigue as V7Data | undefined)?.[k] ?? 0),
    complete = cycles.filter(
      (c) => c[0]?.kind === 'effort' && c.at(-1)?.kind === 'recovery',
    ),
    balance = complete.map((c) =>
      round(fatigueOf(c.at(-1), 'after') - fatigueOf(c[0], 'before')),
    ),
    // Rounds between a cycle's first and last round that are not rounds of the run.
    between = complete.map(
      (c) => (c.at(-1)?.tick ?? 0) - (c[0]?.tick ?? 0) + 1 - c.length,
    ),
    candidate = base.candidateCycle === true,
    fatigueOk = balance.length > 0 && balance.every((x) => x <= 1e-9),
    qualifies = candidate && fatigueOk;
  return {
    ...base,
    fatigueChangeByCycle: balance,
    interveningRoundsByCycle: between,
    sustainedLabel: qualifies
      ? 'recorded qualifying cycles: necessary evidence under the observed air, place, food and body of those rounds only, for their limited duration; not proof of indefinite sustainability'
      : 'no sustainable unaided cycle has been established',
    qualifyingCycles: qualifies,
  };
}

/** The phase a renderer may show for an event of this operation. */
export function sustainedPhase(type: string): string {
  if (type === SUSTAINED_EVENTS.assessed) return 'assessing';
  if (type === SUSTAINED_EVENTS.started) return 'exerting';
  if (type === SUSTAINED_EVENTS.refused || type === CAPACITY_EVENTS.refused)
    return 'refused';
  if (type === CAPACITY_EVENTS.measured) return 'exerting';
  if (type === CAPACITY_EVENTS.recovered) return 'recovering';
  if (type === CAPACITY_EVENTS.paused) return 'paused';
  if (type === CAPACITY_EVENTS.interrupted) return 'interrupted';
  return 'completed';
}

const LABELLED: string[] = [
  CAPACITY_EVENTS.refused,
  CAPACITY_EVENTS.measured,
  CAPACITY_EVENTS.recovered,
  CAPACITY_EVENTS.paused,
  CAPACITY_EVENTS.stopped,
  CAPACITY_EVENTS.interrupted,
  CAPACITY_EVENTS.evaluated,
];

/** Adds this operation's mode, rule revision, effort time, fatigue, debit, baseline, heat,
 * post-state, stop reason and phase to the ledger's events of a run of it in this round, from
 * the given event index on. Changes no vital, record value or description. */
export function sustainedLabel(
  w: V7World,
  a: V7Actor,
  from: number,
  run: CapacityRun | null,
): void {
  if (!run) return;
  const evaluation = sustainedEvaluation(run),
    label =
      typeof evaluation.sustainedLabel === 'string'
        ? evaluation.sustainedLabel
        : '',
    { seconds } = anchor(w),
    climate = forestClimate(w, a.position);
  for (const e of w.events.slice(from)) {
    if (
      e.actor !== a.id ||
      e.tick !== w.tick ||
      !LABELLED.includes(e.type) ||
      e.data.actionId !== run.actionId
    )
      continue;
    const step = e.data.step as RewarmingStep | undefined,
      effort = step?.kind === 'effort',
      fatigue = step?.fatigue as V7Data | undefined,
      warmed = e.data.classification === 'actual warming';
    e.interface = SUSTAINED_ID;
    e.data = {
      ...e.data,
      movement: SUSTAINED_MODE,
      sustainedMode: SUSTAINED_MODE,
      capacityRule: SUSTAINED_REVISION,
      ...(step
        ? {
            elapsedEffortSeconds: effort ? seconds : 0,
            intensity: effort ? sustainedMet(w, step.debit) : null,
            fatigueAccrued: effort
              ? round(
                  Number(fatigue?.after ?? 0) - Number(fatigue?.before ?? 0),
                )
              : 0,
            ordinaryBaseline: step.ordinary,
            weather: {
              air: climate.temperature,
              rain: climate.rain ?? null,
              indoor: climate.indoor,
            },
            postState: step.post,
          }
        : {}),
      stopReason: run.stopReason,
      sustainedEvaluation: evaluation,
      visual: {
        ...(e.data.visual as V7Data),
        phase:
          e.type === CAPACITY_EVENTS.evaluated && run.status === 'paused'
            ? 'paused'
            : sustainedPhase(e.type),
        warmingShown: warmed && effort,
        sustainabilityShown: evaluation.qualifyingCycles === true,
        sustainabilityLabel: label,
      },
    };
  }
}

/** After capacity-checked-stationary-exertion@1's settling hook: labels this round's ledger
 * events of a round committed through this operation. Returns at once otherwise. */
export function sustainedAfterPhysiology(w: V7World, a: V7Actor): void {
  if (!w.revisions.includes(SUSTAINED_REVISION)) return;
  const rec = sustainedRecord(a);
  if (rec?.committedTick !== w.tick || rec.labelledTick === w.tick) return;
  rec.labelledTick = w.tick;
  let from = w.events.length;
  while (from > 0 && w.events[from - 1]?.tick === w.tick) from -= 1;
  const r = capacityRecord(a)?.run ?? null;
  sustainedLabel(w, a, from, r && rec.runs.includes(r.actionId) ? r : null);
}
