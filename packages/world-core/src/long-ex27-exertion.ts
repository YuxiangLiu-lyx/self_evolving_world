import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7Spatial,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Json,
  v7Number,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import {
  v7Distance,
  v7Inside,
  v7Interior,
  v7Obstacles,
  v7ShapesOverlap,
} from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { openRemember } from './open-foundation.js';
import {
  collectiveJobs,
  workCreate,
  workFind,
  workPay,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import { LEAN_TO_KIND } from './long-ex27-lean-to-physics.js';
import {
  EXERTION as X,
  EXERTION_EVENTS as EVENTS,
  EXERTION_ID as ID,
  EXERTION_REVISION as REVISION,
  EXERTION_UNIT,
  exertionEvent,
  exertionSummary,
  exertionSync,
} from './long-ex27-exertion-physics.js';
import type {
  ExertionMovement,
  ExertionWork as Job,
} from './long-ex27-exertion-physics.js';

/** ex27: controlled exertion. A general operation for gentle limb movement or stepping in place.
 * assess is a paid self-check without exertion; trial opens an action with an allowance of one or
 * two effort rounds and performs the first; continue performs the next after fresh checks; stop
 * ends it. Every effort round is checked in code (life, the 7 and 34 thermal damage lines,
 * starvation, the 10-energy reserve and free room) and pays its energy through the work record.
 * Its heat and the measurement against the same round at rest are applied by the gated hook in
 * long-ex27-exertion-physics.ts, which also settles the record after the round. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'trial', 'continue', 'stop'] as const;
const MOVEMENTS: ExertionMovement[] = ['limbs', 'stepping'];
const MOVED = { limbs: 'limb movement', stepping: 'stepping' } as const;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);

/** Why there is no free room for this movement here, or null. Only the body's immediate
 * surroundings, within sight, are read. */
export function room(
  w: V7World,
  a: V7Actor,
  movement: ExertionMovement,
): string | null {
  const margin = X.room[movement],
    radius = a.radius + margin;
  if (!v7Inside(w, a.position, radius))
    return `there is not ${String(margin)} m of room around your body at the edge of the land`;
  const disc: V7Spatial = {
    x: a.position.x,
    y: a.position.y,
    angle: 0,
    shape: { kind: 'circle', radius },
    solid: true,
    interaction: 0,
    entrances: [],
  };
  if (v7Obstacles(w).some((o) => v7ShapesOverlap(disc, o)))
    return `a wall, solid object or water lies within ${String(margin)} m of your body`;
  const near = w.actors.find(
    (o) =>
      o.id !== a.id &&
      o.vitals.health > 0 &&
      v7Distance(o.position, a.position) < radius + o.radius - 1e-8,
  );
  if (near) return `${near.name} is within ${String(margin)} m of your body`;
  if (
    movement === 'stepping' &&
    w.objects.some(
      (o) =>
        o.kind === LEAN_TO_KIND &&
        Array.isArray(o.data.occupants) &&
        o.data.occupants.includes(a.id),
    )
  )
    return 'you are lying in a lean-to, which has no standing height for stepping (limb movement needs none)';
  return null;
}

/** The first reason an effort round may not start now, or null. */
function unsafe(
  w: V7World,
  a: V7Actor,
  movement: ExertionMovement,
): string | null {
  const v = a.vitals;
  if (v.health <= 0) return 'you are not alive';
  if (v.temperature < X.cold)
    return `your body temperature ${shown(v.temperature)} is below 7, where cold damage has begun in this world; exertion is refused and cannot replace shelter, insulation or heat`;
  if (v.temperature >= X.hot)
    return `your body temperature ${shown(v.temperature)} is at or above 34, where heat damage begins`;
  if (v.satiety <= 0)
    return 'you are starving (satiety 0), which already causes damage';
  if (v.energy < X.reserve + X.effort)
    return `energy ${shown(v.energy)} is below 11: an effort round needs 1 above the 10-energy reserve`;
  return room(w, a, movement);
}

function movementOf(c: V7ActionContext): ExertionMovement {
  const raw = v7String(c.action.args.movement, 'movement (limbs or stepping)');
  const movement = MOVEMENTS.find((m) => m === raw);
  if (!movement) throw new Error('movement is limbs or stepping.');
  return movement;
}

/** Ends an open action once; completed rounds and records stay and nothing is refunded. */
function settle(
  w: V7World,
  a: V7Actor,
  j: Job,
  status: 'stopped' | 'blocked',
  reason: string,
  cause: string,
): void {
  j.x = a.position.x;
  j.y = a.position.y;
  workStop(w, a, j, reason, false);
  j.status = status;
  j.stopReason = reason;
  exertionSync(a, j);
  exertionEvent(
    w,
    a,
    status === 'blocked' ? EVENTS.blocked : EVENTS.stopped,
    `${status === 'blocked' ? 'Blocked' : 'Stopped'}: ${reason}. Completed rounds and their records stay; nothing is refunded or resumed.`,
    { ...exertionSummary(j), cause },
    j.id,
  );
}

/** One paid effort round. The hook in the body update adds its heat and settles the record. */
function effort(c: V7ActionContext, j: Job, first: boolean): V7HandlerResult {
  const cost = round(X.effort * (j.intensity ?? 1));
  if (!workPay(c, j, cost))
    throw new Error('Energy changed before the effort round.');
  c.actor.vitals.energy = round(c.actor.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  j.x = c.actor.position.x;
  j.y = c.actor.position.y;
  j.effortTick = c.world.tick;
  j.effortEnergy = cost;
  j.bodyBefore = c.actor.vitals.temperature;
  j.status = 'active';
  exertionSync(c.actor, j);
  exertionEvent(
    c.world,
    c.actor,
    first ? EVENTS.started : EVENTS.continued,
    `${first ? 'Started' : 'Continued'} gentle ${MOVED[j.mode === 'stepping' ? 'stepping' : 'limbs']} in place: effort round ${String(j.completedWork)} of ${String(j.initialWork)}, ${shown(cost)} energy spent. Its measurement follows this round's body update.`,
    exertionSummary(j),
    j.id,
  );
  return { complete: true, writes: [j.id] };
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  if (a.vitals.energy + 1e-8 < X.observe)
    throw new Error(
      `Assessment is an observation at 0.2 energy, as probe; you have ${shown(a.vitals.energy)}. Nothing was spent.`,
    );
  v7Spend(a, X.observe);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    insulation = Math.max(
      0,
      Number(a.extensionState.insulation ?? 0),
      ...inside.map((o) => Number(o.data.insulation ?? 0)),
    ),
    limbs = unsafe(w, a, 'limbs'),
    stepping = unsafe(w, a, 'stepping');
  const findings: V7Data = {
    unit: EXERTION_UNIT,
    body: a.vitals.temperature,
    energy: a.vitals.energy,
    satiety: a.vitals.satiety,
    health: a.vitals.health,
    air: climate.temperature,
    indoor: climate.indoor,
    enclosure: inside[0]?.id ?? null,
    insulation,
    limits: { cold: X.cold, hot: X.hot, minimumEnergy: X.reserve + X.effort },
    limbs: limbs ?? 'allowed now',
    stepping: stepping ?? 'allowed now',
  };
  openRemember(c, {
    key: `${ID}:assessment`,
    subject: ID,
    property: 'exertion safety checks',
    value: v7Json(findings),
    method:
      'own body state and the space around the body, observed without exertion',
    condition: `${climate.indoor ? 'inside' : 'outside'}, air ${shown(climate.temperature)}; no exertion performed`,
    verified: false,
  });
  exertionEvent(
    w,
    a,
    EVENTS.assessed,
    `Self-check without exertion (0.2 energy): body ${shown(a.vitals.temperature)}, energy ${shown(a.vitals.energy)}, air ${shown(climate.temperature)}${inside[0] ? ` inside ${inside[0].id}` : ''}. Limb movement: ${limbs ?? 'allowed now'}. Stepping: ${stepping ?? 'allowed now'}. Nothing here is a warming result.`,
    {
      operation: ID,
      actor: a.id,
      status: 'assessed',
      position: { ...a.position },
      ...findings,
      visual: { component: ID, state: 'assessed', animate: false },
    },
    a.id,
  );
  return { complete: true, writes: [] };
}

function trial(c: V7ActionContext): V7HandlerResult {
  const existing = workFind(c);
  if (existing)
    throw new Error(
      `Your exertion ${existing.id} is still open: continue or stop it first. Nothing was spent.`,
    );
  const movement = movementOf(c),
    args = c.action.args,
    intensity =
      args.intensity === undefined
        ? 1
        : v7Number(args.intensity, 'intensity', 0.25, 1),
    allowance =
      args.maxRounds === undefined
        ? 1
        : v7Number(args.maxRounds, 'maxRounds', 1, X.allowance);
  const why = unsafe(c.world, c.actor, movement);
  if (why) throw new Error(`No effort round: ${why}. Nothing was spent.`);
  const j: Job = workCreate(c, movement, allowance);
  j.intensity = intensity;
  j.measurements = [];
  j.stopReason = null;
  return effort(c, j, true);
}

function proceed(c: V7ActionContext): V7HandlerResult {
  const j = workFind(c) as Job | undefined;
  if (!j || j.status !== 'paused')
    throw new Error(
      'No paused exertion of yours to continue. Nothing was spent.',
    );
  const why = unsafe(
    c.world,
    c.actor,
    j.mode === 'stepping' ? 'stepping' : 'limbs',
  );
  if (why) {
    settle(
      c.world,
      c.actor,
      j,
      'blocked',
      `fresh check failed: ${why}`,
      'check',
    );
    return { complete: true, writes: [j.id] };
  }
  return effort(c, j, false);
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'trial') return trial(c);
  if (mode === 'continue') return proceed(c);
  if (mode !== 'stop') throw new Error('Unknown exertion mode.');
  const j = workFind(c) as Job | undefined;
  if (!j)
    throw new Error('No open exertion of yours to stop. Nothing was spent.');
  settle(c.world, c.actor, j, 'stopped', 'stopped by you', 'stop');
  return { complete: true, writes: [j.id] };
}

export const LONG_EX27_EXERTION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Controlled exertion: gentle limb movement or stepping in place, checked before every effort round; the energy it spends warms the body after the ordinary body update, measured against the same round at rest.',
  reuse: {
    experiment:
      'active-warming@1 (its exertion heat rate, 0.35 per 3 energy; that package has no scope and is not installable here); open foundation probe (open-baseline:probe:1, the 0.2 observation effort); ex27 prepare-food-portions@1 and assemble-weather-shelter@1 (work record, pause, stop and death pattern; the lean-to occupant record); foundation-forest@1 body update (forestPhysiology, shelterTemperature) unchanged',
    source:
      'forest-warming.ts (rate only, unchanged); collective-work.ts (workCreate, workFind, workPay, workStop, collectiveJobs); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Obstacles, v7ShapesOverlap, v7Inside, v7Interior, v7Distance); forest-environment.ts (exchange, insulation and the 7 and 34 damage lines); long-ex27-lean-to-physics.ts (LEAN_TO_KIND)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the safety checks, the work record of effort rounds, and the heat of spent energy added after the ordinary body update by a hook gated on this revision.',
  },
  abilities: [
    {
      id: ID,
      name: 'Controlled exertion',
      function:
        'Gentle limb movement or stepping in place that turns your own energy into body heat, checked before every effort round and measured against the same round at rest.',
      equivalence: 'body:controlled-exertion:gentle-in-place:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          movement: { type: 'string', enum: [...MOVEMENTS] },
          intensity: { type: 'number', minimum: 0.25, maximum: 1 },
          maxRounds: { type: 'integer', minimum: 1, maximum: X.allowance },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Every mode takes one round. assess: 0.2 energy, an observation as probe of your body temperature, energy, satiety, health, the air, enclosure and insulation where you stand, and room for each movement; no exertion, no warming claimed. trial: opens an action with movement (limbs or stepping), intensity 0.25 to 1 of gentle effort (default 1) and maxRounds 1 or 2 (default 1), its allowance of effort rounds, and performs its first effort round at intensity x 1 energy. continue: the next effort round of your paused action, after fresh checks, with its own settings; never beyond its allowance. stop: ends your open action, no energy. Before every effort round, in code: alive; body temperature at least 7 (below it cold damage has begun in this world, so exertion is refused: it cannot replace shelter, insulation or heat) and below 34; satiety above 0; energy at least 11, keeping a 10 reserve; free room of 0.15 m (limbs) or 0.3 m (stepping) around your body with no wall, solid object, water or person in it; no stepping while lying in a lean-to. A failed check refuses trial before any cost and, on continue, ends the action at no cost. Study: 1 round, no energy.',
      effects:
        "An effort round spends its energy once (never below 0, never refunded). This round's ordinary body update (air, shelter, insulation, fire) goes on as at rest; then the spent energy warms the body by 0.1167 degrees per energy unit (the existing active-warming rate, 0.35 for 3 energy), never above 34. A measurement event gives body before, this round at rest and with the effort, heat versus rest, net change (measured warming, measured cooling or no resolved change within 0.001), air, insulation, the 34 limit and units. You do not move. The heat is then lost by the ordinary exchange; nothing warms after stopping. Hunger keeps its ordinary rate: this world has no energy-to-satiety coupling, so none is added. After the round the action completes when its allowance is used, stops at 34 or below 11 energy, and otherwise pauses until you continue or stop; nothing continues by itself. Death ends it. Records stay; no item, health, energy or reward is produced.",
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completion event never carries a qualified flag: exertion earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. trial performs effort round 1 of maxRounds; each continue performs the next after fresh checks. The action keeps its movement, intensity, allowance, rounds, paid energy, position and every measurement; it pauses between rounds, and completion, a limit, stop, a failed check or death close it once.',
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
    for (const j of collectiveJobs(w, ID).filter(
      (j) => j.owner === a.id && open(j),
    ) as Job[])
      settle(w, a, j, 'stopped', 'ended by death', 'death');
  },
};
