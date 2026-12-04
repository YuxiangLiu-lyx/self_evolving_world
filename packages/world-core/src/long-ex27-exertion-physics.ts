import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { v7Interior } from './continuous-geometry.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { collectiveJobs, workStop } from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';

/** ex27: controlled exertion. The constants, the action record and the physiology hook of gentle
 * in-place movement. The hook is read by the ordinary body update (forestPhysiology) after this
 * round's exchange with air, shelter, insulation and fire heat, and returns its input unchanged
 * unless this revision is installed and the person paid an effort round of it this round. */
export const EXERTION_ID = 'controlled-exertion';
export const EXERTION_REVISION = `${EXERTION_ID}@1`;
/** The person's own record of the current or last action. */
export const EXERTION_STATE = `long:work:${EXERTION_ID}`;
export const EXERTION = {
  /** Body-temperature degrees per energy unit actually spent in an effort round: the rate of the
   * only existing exertion heat coupling, active-warming@1 (forest-warming.ts: at most 0.35 for
   * 3 energy), which has no scope and cannot be installed in a development world. Movement in
   * place does no outside work, so the spent energy is counted once, as heat kept in the body;
   * its loss to the surroundings is the ordinary exchange of the following rounds, not a second
   * term. The kernel has no other metabolic heat and no energy-to-satiety coupling. */
  heatPerEnergy: 0.35 / 3,
  /** forestPhysiology: thermal damage below 7 and above 34 (0.18 health per degree a round). */
  cold: 7,
  hot: 34,
  /** World Agent specification: 1 energy for a completed gentle effort round, at least 11 energy
   * before each (a 10-energy reserve), at most two separately checked effort rounds an action. */
  effort: 1,
  reserve: 10,
  allowance: 2,
  /** probe's observation effort (open-foundation.ts). */
  observe: 0.2,
  /** Declared free room beyond the body disc (m) for each movement. */
  room: { limbs: 0.15, stepping: 0.3 },
  /** A net change smaller than this is reported as no resolved change. */
  resolution: 0.001,
} as const;
export const EXERTION_EVENTS = {
  assessed: 'controlled-exertion-assessed',
  started: 'controlled-exertion-started',
  continued: 'controlled-exertion-continued',
  measured: 'controlled-exertion-measured',
  paused: 'controlled-exertion-paused',
  completed: 'controlled-exertion-completed',
  stopped: 'controlled-exertion-stopped',
  blocked: 'controlled-exertion-blocked',
} as const;
export const EXERTION_UNIT =
  "degrees of this world's body-temperature scale (comfortable about 22; damage below 7 or above 34)";
export type ExertionMovement = keyof typeof EXERTION.room;

/** This operation's fields on its work record (collective-work.ts). */
export interface ExertionFields {
  intensity?: number;
  effortTick?: number;
  effortEnergy?: number;
  bodyBefore?: number;
  measuredTick?: number;
  measurements?: V7Data[];
  stopReason?: string | null;
}
export type ExertionWork = CollectiveWork & ExertionFields;

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** The work records of this operation (collective-work.ts). */
export const exertionJobs = (w: V7World): ExertionWork[] =>
  collectiveJobs(w, EXERTION_ID);

/** Action and measurement metadata, from the record only; it confers nothing. */
export function exertionSummary(j: ExertionWork): V7Data {
  const performed = j.initialWork ? round(j.completedWork / j.initialWork) : 0;
  return {
    operation: EXERTION_ID,
    actionId: j.id,
    actor: j.owner,
    movement: j.mode,
    intensity: j.intensity ?? 1,
    status: j.status,
    position: { x: j.x, y: j.y },
    allowance: j.initialWork,
    completedRounds: j.completedWork,
    remainingRounds: j.remainingWork,
    performed,
    paidEnergy: round(j.paidEnergy),
    stopReason: j.stopReason ?? null,
    lastMeasurement: j.measurements?.at(-1) ?? null,
    visual: {
      component: EXERTION_ID,
      state: j.status,
      movement: j.mode,
      // Limbs or steps move only during a paid effort round.
      animate: j.status === 'active',
      performed,
      elapsed: j.completedWork,
      stopReason: j.stopReason ?? null,
    },
  };
}
export function exertionSync(a: V7Actor, j: ExertionWork): void {
  a.extensionState[EXERTION_STATE] = exertionSummary(j);
}
export function exertionEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string,
): void {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = EXERTION_ID;
}

/** The heat of this round's paid effort, added to the body after the ordinary update and never
 * above 34, with a measurement against the same round at rest (the input). The record then
 * completes when its allowance is used, stops at 34 or below 11 energy, and otherwise pauses:
 * nothing continues by itself. */
export function exertionHeat(
  w: V7World,
  a: V7Actor,
  temperature: number,
): number {
  if (!w.revisions.includes(EXERTION_REVISION)) return temperature;
  const j = exertionJobs(w).find(
    (j) =>
      j.owner === a.id &&
      j.status === 'active' &&
      j.effortTick === w.tick &&
      j.measuredTick !== w.tick,
  );
  if (!j) return temperature;
  const spent = j.effortEnergy ?? 0,
    full = round(EXERTION.heatPerEnergy * spent),
    heat = round(Math.max(0, Math.min(full, EXERTION.hot - temperature))),
    body = round(temperature + heat),
    before = j.bodyBefore ?? temperature,
    net = round(body - before),
    climate = forestClimate(w, a.position),
    // The insulation the ordinary update uses (forestPhysiology), unchanged.
    insulation = Math.max(
      0,
      Number(a.extensionState.insulation ?? 0),
      ...w.objects
        .filter((o) => v7Interior(a.position, o.spatial))
        .map((o) => Number(o.data.insulation ?? 0)),
    );
  const result =
    net > EXERTION.resolution
      ? 'measured warming'
      : net < -EXERTION.resolution
        ? 'measured cooling'
        : 'no resolved change';
  j.measuredTick = w.tick;
  j.x = a.position.x;
  j.y = a.position.y;
  const measurement: V7Data = {
    tick: w.tick,
    round: j.completedWork,
    unit: EXERTION_UNIT,
    energySpent: spent,
    energyAfter: a.vitals.energy,
    bodyBefore: before,
    atRest: temperature,
    body,
    heatVersusRest: heat,
    restChange: round(temperature - before),
    netChange: net,
    result,
    capped: heat < full - 1e-9,
    heatPerEnergy: round(EXERTION.heatPerEnergy),
    air: climate.temperature,
    indoor: climate.indoor,
    insulation,
    provenance:
      "atRest is this round's ordinary body update (exchange with air, shelter, insulation and fire heat) without exertion; body adds the heat of the energy spent after it.",
  };
  j.measurements = [...(j.measurements ?? []), measurement];
  exertionEvent(
    w,
    a,
    EXERTION_EVENTS.measured,
    `Effort round ${String(j.completedWork)} of ${String(j.initialWork)}: ${String(spent)} energy spent. Body ${fixed(before)} before; this round ${fixed(temperature)} at rest and ${fixed(body)} with the effort (${signed(heat)} versus rest${heat < full - 1e-9 ? ', limited at 34' : ''}); net ${signed(net)}: ${result}.`,
    { ...exertionSummary(j), measurement },
    j.id,
  );
  j.stopReason =
    j.remainingWork <= 0
      ? null
      : body >= EXERTION.hot - 1e-8
        ? 'the body reached 34, where heat damage begins'
        : a.vitals.energy < EXERTION.reserve + EXERTION.effort
          ? 'energy is below 11, the 10-energy reserve plus one effort round'
          : null;
  if (j.remainingWork <= 0) j.status = 'completed';
  else if (j.stopReason) workStop(w, a, j, j.stopReason, false);
  else j.status = 'paused';
  exertionSync(a, j);
  if (j.status === 'completed')
    exertionEvent(
      w,
      a,
      EXERTION_EVENTS.completed,
      'The bounded exertion used its allowed effort rounds. Finishing is not a warming result: the measurements say what happened. No heat continues after stopping.',
      exertionSummary(j),
      j.id,
    );
  else if (j.status === 'stopped')
    exertionEvent(
      w,
      a,
      EXERTION_EVENTS.stopped,
      `Stopped before further effort: ${j.stopReason ?? ''}. Completed rounds and their records stay; nothing is refunded.`,
      { ...exertionSummary(j), cause: 'limit' },
      j.id,
    );
  else
    exertionEvent(
      w,
      a,
      EXERTION_EVENTS.paused,
      'Paused after the effort round: continue performs the next allowed round after fresh checks; nothing continues by itself.',
      exertionSummary(j),
      j.id,
    );
  return body;
}
