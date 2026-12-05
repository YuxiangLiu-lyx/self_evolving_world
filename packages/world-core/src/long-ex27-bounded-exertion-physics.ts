import type { V7Actor, V7Data, V7World } from './continuous-types.js';
import { v7RoundNumber } from './continuous-data.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import {
  EXERTION,
  EXERTION_REVISION,
  EXERTION_UNIT,
} from './long-ex27-exertion-physics.js';
import type { ExertionMovement } from './long-ex27-exertion-physics.js';

/** ex27: bounded measured exertion. The constants, the moderate-effort capacity rule, the person's
 * record and the two physiology hooks of a single measured effort round. Both hooks return or do
 * nothing unless this revision is installed and the person committed a trial this round. The heat
 * enters after this round's ordinary update (the same-round value at rest) and before thermal
 * damage, as controlled-exertion@1 does; the measurement is settled after the whole body update. */
export const BOUNDED_EXERTION_ID = 'bounded-measured-exertion';
export const BOUNDED_EXERTION_REVISION = `${BOUNDED_EXERTION_ID}@1`;
export const BOUNDED_EXERTION_STATE = `long:work:${BOUNDED_EXERTION_ID}`;
export const BOUNDED_EXERTION = {
  /** The reviewed bound of one trial round. */
  maxDebit: 3,
  /** Energy kept after any debit, health and thermal lines before a round. */
  reserve: 15,
  health: 20,
  /** probe's observation effort (open-foundation.ts). */
  observe: 0.2,
  /** Selected debits are rounded down to this step of energy. */
  step: 0.01,
  /** foundation-v7 navigate (continuous-kernel.ts navigation): energy per unit of distance
   * travelled, before the carried-load factor. */
  navigatePerDistance: 2,
} as const;
export const BOUNDED_EXERTION_EVENTS = {
  inspection: 'exertion-inspection',
  start: 'exertion-start',
  measurement: 'exertion-measurement',
  stop: 'exertion-stop',
  refused: 'exertion-refused',
} as const;
export const BOUNDED_EXERTION_RULES = {
  operation: BOUNDED_EXERTION_REVISION,
  conversion: EXERTION_REVISION,
  bodyUpdate: 'foundation-forest@1',
  capacity: 'foundation-v7@1 navigate',
} as const;

const round = (x: number) => v7RoundNumber(x);
const fixed = (x: number) => x.toFixed(3);
const signed = (x: number) => `${x >= 0 ? '+' : ''}${fixed(x)}`;

/** The moderate-effort capacity of one movement. Stepping in place is leg locomotion without
 * displacement, so it is bounded by the world's own unloaded locomotion round: navigate spends 2
 * energy per unit of distance at speed x dt (0.8) a round, 1.6 energy, whatever the terrain
 * (rough ground slows the step and raises its cost by the same factor). The carried-load surcharge
 * is not credited: in-place stepping moves no load. Limb-only movement has no represented rate
 * above the gentle 1 energy a round of controlled-exertion@1, so its rule is reported missing. */
export function boundedCapacity(
  w: V7World,
  movement: ExertionMovement,
): V7Data {
  if (movement === 'limbs')
    return {
      movement,
      available: false,
      limit: null,
      clearance: EXERTION.room.limbs,
      missing:
        'a moderate limb-only effort rule: no expenditure rate for limb movement above the gentle 1 energy a round of controlled-exertion@1 is represented (navigate covers leg locomotion only)',
    };
  const limit = round(
    w.config.speed * w.config.dt * BOUNDED_EXERTION.navigatePerDistance,
  );
  return {
    movement,
    available: true,
    limit,
    clearance: EXERTION.room.stepping,
    rule: `navigate spends ${String(BOUNDED_EXERTION.navigatePerDistance)} energy per unit distance at ${String(w.config.speed * w.config.dt)} a round: ${String(limit)} energy a round of unloaded locomotion, done without harm; stepping in place at that cadence spends at most the same`,
    envelope: `in place, no displacement: the body disc plus ${String(EXERTION.room.stepping)} m`,
    missing: null,
  };
}

/** The person's record of the last trial. */
export interface BoundedExertionRecord extends V7Data {
  operation: string;
  actionId: string;
  actor: string;
  mode: string;
  movement: string;
  status: 'active' | 'ended';
  tick: number;
  position: { x: number; y: number };
  debit: number;
  pre: { body: number; health: number; energy: number; satiety: number };
  atRest: number | null;
  heat: number | null;
  capped: boolean;
  heatTick: number | null;
  stopReason: string | null;
}
export function boundedRecord(a: V7Actor): BoundedExertionRecord | null {
  const raw = a.extensionState[BOUNDED_EXERTION_STATE];
  return raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    raw.operation === BOUNDED_EXERTION_ID
    ? (raw as BoundedExertionRecord)
    : null;
}

/** Event metadata keyed by actor, action ID, movement, position, tick and revision. */
export function boundedEvent(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  animate: boolean,
): void {
  forestEvent(
    w,
    type,
    description,
    a.position,
    a.id,
    {
      operation: BOUNDED_EXERTION_ID,
      revision: BOUNDED_EXERTION_REVISION,
      actor: a.id,
      tick: w.tick,
      position: { ...a.position },
      ...data,
      // Movement shows only for a committed effort round; the thermal class is shown apart.
      visual: { component: BOUNDED_EXERTION_ID, state: type, animate },
    },
    a.id,
  );
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = BOUNDED_EXERTION_ID;
}

function active(w: V7World, a: V7Actor): BoundedExertionRecord | null {
  if (!w.revisions.includes(BOUNDED_EXERTION_REVISION)) return null;
  const j = boundedRecord(a);
  return j?.status === 'active' && j.tick === w.tick ? j : null;
}

/** The heat of this round's committed debit, added after the ordinary update (the input, the
 * same-round value at rest) and never above 34. Its input is returned unchanged otherwise. */
export function boundedExertionHeat(
  w: V7World,
  a: V7Actor,
  temperature: number,
): number {
  const j = active(w, a);
  if (!j || j.heatTick === w.tick) return temperature;
  const full = round(EXERTION.heatPerEnergy * j.debit),
    heat = round(Math.max(0, Math.min(full, EXERTION.hot - temperature)));
  j.atRest = temperature;
  j.heat = heat;
  j.capped = heat < full - 1e-9;
  j.heatTick = w.tick;
  return round(temperature + heat);
}

/** The measured class of a round from its net change and its difference from the same round at
 * rest, with controlled-exertion@1's 0.001 resolution. */
export function boundedClass(net: number, versusRest: number): string {
  const tolerance = EXERTION.resolution;
  return net > tolerance
    ? 'actual warming'
    : net >= -tolerance
      ? 'unchanged'
      : versusRest > tolerance
        ? 'reduced cooling'
        : 'cooling';
}

/** After the whole body update: the measurement against the same round at rest, then the end of
 * the trial at its round boundary. Nothing continues by itself. */
export function boundedExertionAfterPhysiology(w: V7World, a: V7Actor): void {
  const j = active(w, a);
  if (!j || j.heatTick !== w.tick) return;
  const v = a.vitals,
    atRest = j.atRest ?? v.temperature,
    heat = j.heat ?? 0,
    net = round(v.temperature - j.pre.body),
    versusRest = round(v.temperature - atRest),
    healthChange = round(v.health - j.pre.health),
    tolerance = EXERTION.resolution;
  const result = boundedClass(net, versusRest);
  const climate = forestClimate(w, a.position);
  const measurement: V7Data = {
    unit: EXERTION_UNIT,
    energyUnit: 'energy (cap 40)',
    pre: { ...j.pre },
    atRest,
    restChange: round(atRest - j.pre.body),
    post: {
      body: v.temperature,
      health: v.health,
      energy: v.energy,
      satiety: v.satiety,
    },
    debit: j.debit,
    heat,
    heatPerEnergy: round(EXERTION.heatPerEnergy),
    capped: j.capped,
    versusRest,
    netChange: net,
    healthChange,
    result,
    tolerance,
    air: climate.temperature,
    indoor: climate.indoor,
    rounding:
      'debit rounded down to 0.01 energy; heat = debit x 0.35/3 and every value rounded to 1e-8',
    rules: { ...BOUNDED_EXERTION_RULES },
  };
  boundedEvent(
    w,
    a,
    BOUNDED_EXERTION_EVENTS.measurement,
    `Measured effort round: ${String(j.debit)} energy spent. Body ${fixed(j.pre.body)} before; this round ${fixed(atRest)} at rest and ${fixed(v.temperature)} with the effort (${signed(versusRest)} versus rest${j.capped ? ', limited at 34' : ''}); net ${signed(net)}: ${result}. Health ${signed(healthChange)}.`,
    { actionId: j.actionId, mode: j.mode, movement: j.movement, measurement },
    false,
  );
  const dangers = [
    ...(v.health <= 0 ? ['death'] : []),
    ...(healthChange < 0 ? ['injury'] : []),
    ...(v.health < BOUNDED_EXERTION.health ? ['health below 20'] : []),
    ...(v.temperature < EXERTION.cold || v.temperature >= EXERTION.hot
      ? ['body outside 7 to 34']
      : []),
    ...(v.energy < BOUNDED_EXERTION.reserve ? ['energy below 15'] : []),
  ];
  j.status = 'ended';
  j.stopReason = dangers.length
    ? `stopped on ${dangers.join(', ')}`
    : 'the one effort round ended at its boundary';
  boundedEvent(
    w,
    a,
    BOUNDED_EXERTION_EVENTS.stop,
    `Exertion ended: ${j.stopReason}. Nothing continues by itself, nothing is refunded; another round needs a new trial with fresh checks, and recovery is a separate paid rest.`,
    {
      actionId: j.actionId,
      mode: j.mode,
      movement: j.movement,
      cause: dangers.length ? 'danger' : 'round end',
      dangers,
      result,
    },
    false,
  );
}
