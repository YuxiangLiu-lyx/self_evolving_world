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
import { v7Interior } from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { room } from './long-ex27-exertion.js';
import { EXERTION, EXERTION_UNIT } from './long-ex27-exertion-physics.js';
import type { ExertionMovement } from './long-ex27-exertion-physics.js';
import {
  BOUNDED_EXERTION as B,
  BOUNDED_EXERTION_EVENTS as EVENTS,
  BOUNDED_EXERTION_ID as ID,
  BOUNDED_EXERTION_REVISION as REVISION,
  BOUNDED_EXERTION_RULES as RULES,
  BOUNDED_EXERTION_STATE as STATE,
  boundedCapacity,
  boundedEvent,
  boundedRecord,
} from './long-ex27-bounded-exertion-physics.js';
import type { BoundedExertionRecord } from './long-ex27-bounded-exertion-physics.js';

/** ex27: bounded measured exertion. One general operation for a single measured effort round of
 * movement in place above the gentle level, with inspect, trial and stop modes. The moderate
 * capacity comes from the world's own movement physics (boundedCapacity), never from the thermal
 * conversion; the conversion, the free-room check and the 7 and 34 lines are controlled-exertion@1's,
 * unchanged. Every check is fresh at execution; a refusal spends nothing. The heat and the
 * measurement are applied by the gated hooks in long-ex27-bounded-exertion-physics.ts. */

const HANDLER = `long.${ID}`;
const MODES = ['inspect', 'trial', 'stop'] as const;
const MOVEMENTS: ExertionMovement[] = ['stepping', 'limbs'];

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
/** Rounded down to the 0.01 energy step, so a debit never exceeds its bound. */
const down = (x: number) =>
  x <= 0 ? 0 : round(Math.floor(round(x / B.step)) * B.step);
const verdict = (m: V7Data) =>
  m.allowedNow === true
    ? `allowed now, at most ${shown(Number(m.permissibleNow))} energy`
    : `not now (${(m.failedChecks as string[]).join('; ')})`;

function movementOf(c: V7ActionContext): ExertionMovement {
  const raw = v7String(c.action.args.movement, 'movement (stepping or limbs)');
  const movement = MOVEMENTS.find((m) => m === raw);
  if (!movement) throw new Error('movement is stepping or limbs.');
  return movement;
}

/** The failed body checks, fresh. */
function bodyChecks(a: V7Actor): string[] {
  const v = a.vitals;
  return [
    ...(v.health <= 0 ? ['alive'] : []),
    ...(v.health < B.health
      ? [`health at least 20 (now ${shown(v.health)})`]
      : []),
    ...(v.temperature < EXERTION.cold || v.temperature >= EXERTION.hot
      ? [`body at least 7 and below 34 (now ${shown(v.temperature)})`]
      : []),
    ...(v.satiety <= 0 ? ['satiety above 0 (now 0)'] : []),
  ];
}

/** The capacity, the largest permissible debit now and every failed check for one movement. */
function checks(
  w: V7World,
  a: V7Actor,
  movement: ExertionMovement,
): { capacity: V7Data; permissible: number; failed: string[] } {
  const capacity = boundedCapacity(w, movement),
    limit = typeof capacity.limit === 'number' ? capacity.limit : 0,
    permissible = down(
      Math.min(B.maxDebit, limit, a.vitals.energy - B.reserve),
    ),
    clearance = room(w, a, movement);
  return {
    capacity,
    permissible,
    failed: [
      ...bodyChecks(a),
      ...(capacity.available === true
        ? []
        : [
            `a moderate capacity rule: missing ${typeof capacity.missing === 'string' ? capacity.missing : 'a rule'}`,
          ]),
      ...(capacity.available === true && permissible <= 0
        ? [
            `a permissible debit: none (at most 3, the capacity ${shown(limit)} and energy ${shown(a.vitals.energy)} minus the 15 kept)`,
          ]
        : []),
      ...(clearance ? [`clearance: ${clearance}`] : []),
    ],
  };
}

function refuse(
  c: V7ActionContext,
  mode: string,
  movement: string | null,
  failed: string[],
  extra: V7Data = {},
): V7HandlerResult {
  boundedEvent(
    c.world,
    c.actor,
    EVENTS.refused,
    `Refused before payment (${mode}): ${failed.join('; ')}. Nothing was spent; no exertion and no warming.`,
    {
      actionId: `${c.actor.id}:${ID}:${String(c.world.tick)}`,
      mode,
      movement,
      failedChecks: failed,
      paidEnergy: 0,
      reward: 'none',
      ...extra,
    },
    false,
  );
  return { complete: true, writes: [] };
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  if (a.vitals.health <= 0 || a.vitals.energy - B.observe < B.reserve - 1e-8)
    return refuse(c, 'inspect', null, [
      `inspection needs 0.2 energy above the 15 kept (now ${shown(a.vitals.energy)})`,
    ]);
  v7Spend(a, B.observe);
  a.vitals.energy = round(a.vitals.energy);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial));
  const movements: Record<ExertionMovement, V7Data> = {
    stepping: {},
    limbs: {},
  };
  for (const m of MOVEMENTS) {
    const r = checks(w, a, m);
    movements[m] = {
      ...r.capacity,
      permissibleNow: r.permissible,
      heatAtMost: round(r.permissible * EXERTION.heatPerEnergy),
      failedChecks: r.failed,
      allowedNow: r.failed.length === 0,
    };
  }
  boundedEvent(
    w,
    a,
    EVENTS.inspection,
    `Inspection without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, health ${shown(a.vitals.health)}, energy ${shown(a.vitals.energy)}, air ${shown(climate.temperature)}. Stepping: ${verdict(movements.stepping)}. Limbs: ${verdict(movements.limbs)}. A dated report, not clearance: a trial checks again. Nothing here is a warming result.`,
    {
      actionId: `${a.id}:${ID}:${String(w.tick)}`,
      mode: 'inspect',
      movement: null,
      unit: EXERTION_UNIT,
      body: a.vitals.temperature,
      health: a.vitals.health,
      energy: a.vitals.energy,
      satiety: a.vitals.satiety,
      air: climate.temperature,
      indoor: climate.indoor,
      enclosure: inside[0]?.id ?? null,
      movements,
      rules: { ...RULES },
      dated: w.tick,
      paidEnergy: B.observe,
      reward: 'none',
    },
    false,
  );
  return { complete: true, writes: [] };
}

function trial(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const movement = movementOf(c),
    requested = v7Number(c.action.args.energy, 'energy', 0, B.maxDebit),
    debit = down(requested);
  if (c.action.args.duration !== undefined && c.action.args.duration !== 1)
    throw new Error('duration is exactly one effort round.');
  const r = checks(w, a, movement),
    failed = [
      ...r.failed,
      ...(debit <= 0 ? ['a positive debit of at least 0.01 energy'] : []),
      ...(debit > 0 && r.permissible > 0 && debit > r.permissible + 1e-9
        ? [
            `selected ${shown(debit)} energy at most the permissible ${shown(r.permissible)}`,
          ]
        : []),
    ];
  if (failed.length)
    return refuse(c, 'trial', movement, failed, {
      requested,
      permissible: r.permissible,
      capacity: r.capacity,
    });
  const pre = {
    body: a.vitals.temperature,
    health: a.vitals.health,
    energy: a.vitals.energy,
    satiety: a.vitals.satiety,
  };
  v7Spend(a, debit);
  a.vitals.energy = round(a.vitals.energy);
  const j: BoundedExertionRecord = {
    operation: ID,
    actionId: `${a.id}:${ID}:${String(w.tick)}`,
    actor: a.id,
    mode: 'trial',
    movement,
    status: 'active',
    tick: w.tick,
    position: { ...a.position },
    debit,
    pre,
    atRest: null,
    heat: null,
    capped: false,
    heatTick: null,
    stopReason: null,
  };
  a.extensionState[STATE] = j;
  boundedEvent(
    w,
    a,
    EVENTS.start,
    `Started one moderate effort round of ${movement === 'stepping' ? 'stepping' : 'limb movement'} in place: ${shown(debit)} energy spent, kept ${shown(a.vitals.energy)}. Its measurement follows this round's body update.`,
    {
      actionId: j.actionId,
      mode: 'trial',
      movement,
      requested,
      debit,
      permissible: r.permissible,
      capacity: r.capacity,
      reward: 'none',
    },
    true,
  );
  return { complete: true, writes: [] };
}

function stop(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const j = boundedRecord(a),
    open = j?.status === 'active';
  if (j && open) {
    j.status = 'ended';
    j.stopReason = 'stopped by you';
  }
  boundedEvent(
    w,
    a,
    EVENTS.stop,
    open
      ? 'Stopped by you before further effort; nothing is refunded.'
      : 'Stopped: no effort round is open (a trial ends at its round boundary). No energy; nothing to refund, nothing resumes.',
    {
      actionId: j?.actionId ?? null,
      mode: 'stop',
      movement: j?.movement ?? null,
      cause: 'stop',
      paidEnergy: 0,
      reward: 'none',
    },
    false,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'inspect') return inspect(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'stop') return stop(c);
  throw new Error('mode is inspect, trial or stop.');
}

export const LONG_EX27_BOUNDED_EXERTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    "Bounded measured exertion: one checked effort round of stepping in place above the gentle level, within the capacity of the world's own unloaded locomotion round, measured against the same round at rest.",
  reuse: {
    experiment:
      'controlled-exertion@1 (its 0.35/3 energy-to-heat conversion, 7 and 34 lines, 0.15 and 0.3 m free-room check, 0.001 resolution, unit and the gated placement of its heat after the ordinary update; all unchanged); foundation-v7 navigate (its 2 energy per unit distance at speed x dt, read as the capacity rule); open foundation probe (the 0.2 observation effort); foundation-forest@1 body update unchanged',
    source:
      'long-ex27-exertion.ts (room, now exported; nothing else changed); long-ex27-exertion-physics.ts (EXERTION, EXERTION_UNIT, EXERTION_REVISION); continuous-kernel.ts (navigation, read only); continuous-base.ts (v7Spend, v7ObjectSchema); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Interior); forest-environment.ts (forestPhysiology, two hooks gated on this revision)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the capacity rule read from navigate, the fresh checks, the single-round record and the measured classification.',
  },
  abilities: [
    {
      id: ID,
      name: 'Bounded measured exertion',
      function:
        'One checked round of moderate stepping in place that turns a chosen amount of your own energy into body heat, measured against the same round at rest.',
      equivalence: 'body:bounded-exertion:moderate-in-place:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          movement: { type: 'string', enum: [...MOVEMENTS] },
          energy: { type: 'number', minimum: 0, maximum: B.maxDebit },
          duration: { type: 'integer', enum: [1] },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study: 1 round, no energy. Every mode takes one round. inspect: 0.2 energy, keeping 15; reports fresh body, air, enclosure and, for each movement, the capacity rule, the largest permissible debit now, the most heat it could add and every failed check; no exertion, no heat; a dated report, never clearance. trial: movement and energy (the debit, rounded down to 0.01); exactly one effort round. Capacity: stepping in place is bounded by the unloaded navigate round (2 energy per unit distance at 0.8 a round = 1.6 energy); limb-only movement above gentle has no represented rule, so its trial is unavailable. Debit at most 3, the capacity and energy minus 15. Fresh checks first: alive, health at least 20, body at least 7 and below 34, satiety above 0, free room of 0.3 m (stepping) or 0.15 m (limbs) around the body with no wall, solid, water or person, not lying in a lean-to. Any failed check refuses before payment and spends nothing. stop: no energy.',
      effects:
        "A trial spends its debit once, never refunded. The ordinary body update goes on as at rest; then the debit warms the body by 0.35/3 degree per energy (controlled-exertion@1's rate), never above 34. A measurement gives the state before, this round at rest, after, the debit, the heat, net and health change, units and rule revisions, classed as actual warming, reduced cooling, unchanged or cooling (tolerance 0.001). The round then ends at its boundary and lists any danger (death, injury, health below 20, body outside 7 to 34, energy below 15). You do not move; nothing continues by itself; the heat is lost by the ordinary exchange. Recovery is a separate paid rest. No item, food, health, energy or reward is produced.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The measurement event never carries a qualified flag: exertion earns no milestone.
      practiceEvidence: EVENTS.measurement,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. A trial commits its debit and its single effort round at once and ends at the round boundary; another round is another trial with fresh checks.',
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
    const j = boundedRecord(a);
    if (j?.status !== 'active') return;
    j.status = 'ended';
    j.stopReason = 'ended by death';
    boundedEvent(
      w,
      a,
      EVENTS.stop,
      'Exertion ended by death; nothing is refunded.',
      {
        actionId: j.actionId,
        mode: j.mode,
        movement: j.movement,
        cause: 'death',
      },
      false,
    );
  },
};
