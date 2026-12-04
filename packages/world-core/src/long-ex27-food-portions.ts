import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Package,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema } from './continuous-base.js';
import {
  v7Id,
  v7Json,
  v7Number,
  v7Record,
  v7RoundNumber,
  v7String,
} from './continuous-data.js';
import { collectiveFoodProfile } from './collective-food-profile.js';
import { foodTenths } from './forest-food-accounting.js';
import { forestEvent } from './forest-climate.js';
import { forestResolveReference } from './forest-references.js';
import {
  materialLots,
  materialPortion,
  materialRefresh,
  materialValidate,
} from './material-lots.js';
import {
  collectiveJobs,
  workCreate,
  workFind,
  workPay,
  workReserve,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import {
  FOOD_PORTION_COLOR,
  FOOD_PORTION_NAME,
  FOOD_PORTION_RESOURCE,
  FOOD_PORTION_REVISION,
  foodPortionMixed,
} from './long-ex27-food-portions-physics.js';

/** ex27: prepare edible portions. A general no-heat hand operation: portion one owned food or
 * combine several into one raw food portion of at most two food units. Start checks everything
 * and sets the exact quantities aside (the ex15 escrow); the next round is the one round of hand
 * assembly at 1 energy, and completion replaces the set-aside food with one owned stack whose flat
 * component lots keep each constituent as it was (the ex12 ledger). The shared hooks that let
 * such a stack validate, weigh and be eaten by its constituents are in
 * long-ex27-food-portions-physics.ts. Nothing is cooked, cleaned, preserved or rewarded. */

const ID = 'prepare-food-portions';
const HANDLER = `long.${ID}`;
/** The record of this operation on a portion it made (`processing.foodPortion`). */
const KEY = 'foodPortion';
/** World Agent specification: one round of active work and 1 energy per batch. */
const WORK_ENERGY = 1;
/** At most two food units per batch; a batch is whole units so eat can eat all of it. */
const BATCH_TENTHS = [10, 20];
const EVENTS = {
  started: 'food-portion-started',
  paused: 'food-portion-paused',
  resumed: 'food-portion-resumed',
  cancelled: 'food-portion-cancelled',
  failed: 'food-portion-failed',
  completed: 'food-portion-completed',
} as const;
/** Represented treatments without a portioning law here (as ex15 food-preparation@1). */
const TREATED = [
  'physical',
  'materialLayer',
  'canopyDrying',
  'frictionKit',
  'waterCup',
  'mantle',
  'fuelMoisture',
] as const;

type Job = CollectiveWork & { handled?: number; quantityTenths?: number };
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const total = (j: Job) => j.quantityTenths ?? 0;
const setAside = (w: V7World, j: CollectiveWork) =>
  j.escrow.map((id) =>
    w.stacks.find((s) => s.id === id && s.reservedFor === j.id),
  );

/** The constituent foods and quantities of the set-aside food, from its actual lots. */
function recipe(w: V7World, j: CollectiveWork): V7Data[] {
  const tenths: Record<string, number> = {};
  for (const s of setAside(w, j))
    for (const lot of s ? materialLots(s) : [])
      tenths[lot.resource] =
        (tenths[lot.resource] ?? 0) + foodTenths(lot.quantity);
  return Object.entries(tenths).map(([resource, t]) => ({
    resource,
    quantity: t / 10,
  }));
}
const recipeOf = (j: CollectiveWork) =>
  (Array.isArray(j.recipe) ? j.recipe : []) as {
    resource: string;
    quantity: number;
  }[];

/** Reusable drawing metadata; it confers no safety, nutrition, experience or mastery. */
function view(w: V7World, j: CollectiveWork): V7Data {
  return {
    component: FOOD_PORTION_RESOURCE,
    state:
      j.status === 'completed'
        ? 'portion'
        : j.status === 'active'
          ? 'hand-assembly'
          : j.status,
    label: 'raw assembled food',
    cooked: false,
    progress: j.initialWork ? j.completedWork / j.initialWork : 0,
    palette: recipeOf(j).map(
      (r) =>
        w.resources.find((x) => x.id === r.resource)?.color ??
        FOOD_PORTION_COLOR,
    ),
  };
}
function summary(w: V7World, j: Job): V7Data {
  return {
    operation: ID,
    workId: j.id,
    actor: j.owner,
    mode: j.mode,
    status: j.status,
    inputs: v7Json(j.sources),
    recipe: v7Json(recipeOf(j)),
    quantity: total(j) / 10,
    position: { x: j.x, y: j.y },
    workRounds: j.initialWork,
    completedRounds: j.completedWork,
    remainingRounds: j.remainingWork,
    paidEnergy: v7RoundNumber(j.paidEnergy),
    output: j.status === 'completed' ? (j.outputs[0] ?? null) : null,
    reason: typeof j.reason === 'string' ? j.reason : null,
    visual: view(w, j),
  };
}
function event(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string,
) {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
}

/** Why this exact part of a stack cannot go into a portion, or null. Edibility is the eat test
 * plus the person's own eating record of that food; nothing hidden is consulted. */
function unsuitable(
  w: V7World,
  a: V7Actor,
  s: V7Stack,
  tenths: number,
): string | null {
  const portion = foodPortionMixed(w, s);
  if (
    TREATED.some((k) => s[k] !== undefined) ||
    (s.componentLots && !portion) ||
    Object.keys(s.processing ?? {}).some((k) => !(portion && k === KEY))
  )
    return `${s.id} carries another represented treatment (water, drying, layers, equipment or another combination), which has no portioning law here.`;
  for (const lot of materialLots(materialPortion(s, tenths))) {
    if (
      TREATED.some((k) => lot[k] !== undefined) ||
      lot.componentLots ||
      Object.keys(lot.processing ?? {}).length
    )
      return `${s.id} carries another represented treatment, which has no portioning law here.`;
    const r = collectiveFoodProfile(w, lot);
    if (!r || r.nutrition <= 0)
      return `${lot.resource} in ${s.id} is not food that eat accepts.`;
    const known = a.memory.discoveries?.[r.id];
    if (!known || !(Number(known.nutrition) > 0))
      return `You have no record of your own that eating ${r.id} gave nutrition, so it is not established as edible for you.`;
    const life = r.properties?.decay ?? 0;
    if (life && (lot.decay ?? 0) >= life)
      return `${r.id} in ${s.id} is spoiled.`;
  }
  return null;
}

/** Why the set-aside food can no longer be assembled, or null. */
function recheck(w: V7World, a: V7Actor, j: Job): string | null {
  if (a.vitals.health <= 0) return 'The person is not alive.';
  const parts = setAside(w, j);
  for (const [i, s] of parts.entries()) {
    const source = j.sources[i];
    if (!s || !source)
      return 'A set-aside ingredient is gone (spoiled or lost).';
    if (s.owner !== a.id) return 'A set-aside ingredient is no longer yours.';
    if (foodTenths(s.quantity) !== foodTenths(Number(source.quantity)))
      return 'A set-aside ingredient changed (part of it spoiled or was lost).';
    const why = unsuitable(w, a, s, foodTenths(s.quantity));
    if (why) return why;
  }
  return null;
}

/** The set-aside food becomes ordinary owned food again, once; nothing is refunded. */
function settle(
  w: V7World,
  a: V7Actor,
  j: Job,
  status: 'cancelled' | 'failed',
  reason: string,
  ground: boolean,
): V7Data {
  j.x = a.position.x;
  j.y = a.position.y;
  workStop(w, a, j, reason, ground);
  j.status = status;
  return {
    ...summary(w, j),
    returned: j.escrow.flatMap((id) => {
      const s = w.stacks.find((s) => s.id === id);
      return s
        ? [
            {
              item: s.id,
              resource: s.resource,
              quantity: s.quantity,
              owner: s.owner,
              decay: v7RoundNumber(s.decay ?? 0),
            },
          ]
        : [];
    }),
  };
}
function fail(c: V7ActionContext, j: Job, reason: string): V7HandlerResult {
  const data = settle(c.world, c.actor, j, 'failed', reason, false);
  c.emit(
    EVENTS.failed,
    `${reason} No portion was made; the surviving set-aside food was returned as it is now. Spent energy and time are not refunded.`,
    data,
    j.id,
  );
  return { complete: true, writes: [j.id, ...j.escrow] };
}

/** Completion replaces the set-aside food with one owned portion holding exactly its lots. */
function complete(c: V7ActionContext, j: Job): V7HandlerResult {
  const parts = setAside(c.world, j).filter((s) => s !== undefined);
  const output: V7Stack = {
    id: v7Id(c.world, 'item'),
    resource: FOOD_PORTION_RESOURCE,
    quantity: total(j) / 10,
    quantityTenths: total(j),
    position: { ...c.actor.position },
    owner: c.actor.id,
    origin: j.id,
    // Flat original lots keep their own food, origin, harvest time and decay.
    componentLots: parts.flatMap(materialLots).map((lot) => {
      delete lot.reservedFor;
      return lot;
    }),
  };
  // Refresh keeps the oldest harvest time and the largest lot decay: no shelf-life reset.
  materialRefresh(output);
  materialValidate(output, foodPortionMixed(c.world, output));
  if (output.quantityTenths !== total(j))
    throw new Error('A portion must conserve the set-aside quantity.');
  j.status = 'completed';
  j.outputs = [output.id];
  output.processing = {
    [KEY]: {
      workId: j.id,
      mode: j.mode,
      preparedBy: c.actor.id,
      preparedAt: c.world.tick,
      recipe: v7Json(recipeOf(j)),
      raw: true,
      heated: false,
    },
  };
  c.world.stacks = c.world.stacks.filter((s) => !j.escrow.includes(s.id));
  c.world.stacks.push(output);
  const r = collectiveFoodProfile(c.world, output);
  c.emit(
    EVENTS.completed,
    'One raw assembled food portion was made by hand from the set-aside food, with the same constituents, quantity, mass, nutrition, toxicity and age. It is not cooked, cleaned or preserved, and preparing feeds no one: eat it separately.',
    {
      ...summary(c.world, j),
      nominalNutrition: v7RoundNumber((r?.nutrition ?? 0) * output.quantity),
      toxicity: v7RoundNumber((r?.toxicity ?? 0) * output.quantity),
      mass: v7RoundNumber((r?.mass ?? 0) * output.quantity),
      componentLots: v7Json(output.componentLots),
    },
    output.id,
  );
  return {
    complete: true,
    remaining: 0,
    writes: [...j.escrow, output.id, j.id],
  };
}

/** The one paid round of hand assembly, after rechecking the person and the set-aside food. */
function work(c: V7ActionContext, j: Job): V7HandlerResult {
  if (!open(j)) throw new Error('This preparation is already settled.');
  const resumed = j.status === 'paused';
  j.x = c.actor.position.x;
  j.y = c.actor.position.y;
  const why = recheck(c.world, c.actor, j);
  if (why) return fail(c, j, why);
  j.handled = c.world.tick;
  if (c.actor.vitals.energy < WORK_ENERGY) {
    j.status = 'paused';
    j.reason = 'Less than 1 energy for the assembly round; nothing was spent.';
    c.emit(
      EVENTS.paused,
      'Paused before the assembly round: less than 1 energy. The food stays set aside, owned and ageing; nothing was spent.',
      summary(c.world, j),
      j.id,
    );
    return { complete: true, writes: [j.id] };
  }
  if (!workPay(c, j, WORK_ENERGY))
    throw new Error('Energy changed before the paid round.');
  c.actor.vitals.energy = v7RoundNumber(c.actor.vitals.energy);
  j.paidEnergy = v7RoundNumber(j.paidEnergy);
  if (resumed)
    c.emit(
      EVENTS.resumed,
      'The unfinished preparation resumed after rechecking the person and the set-aside food.',
      summary(c.world, j),
      j.id,
    );
  return complete(c, j);
}

function allocations(c: V7ActionContext) {
  const raw = c.action.args.ingredients;
  if (!Array.isArray(raw) || !raw.length)
    throw new Error(
      'List at least one ingredient as {target, quantity}; nothing was set aside.',
    );
  const used = new Set<string>();
  return raw.map((entry) => {
    const r = v7Record(entry),
      quantity = v7Number(r.quantity, 'ingredient quantity', 0.1);
    foodTenths(quantity);
    const id = forestResolveReference(
      c.world,
      c.actor,
      v7String(r.target, 'ingredient target'),
      'owned',
      quantity,
    );
    if (used.has(id))
      throw new Error(
        'Each ingredient entry needs a different stack; nothing was set aside.',
      );
    used.add(id);
    const stack = c.world.stacks.find(
      (s) => s.id === id && s.owner === c.actor.id && !s.reservedFor,
    );
    if (!stack)
      throw new Error(
        'The ingredient is not your own available food; nothing was set aside.',
      );
    return { stack, quantity };
  });
}

function start(c: V7ActionContext, mode: string): V7HandlerResult {
  const existing = workFind(c) as Job | undefined;
  // The kernel continues the same bound request: its next round is the assembly round.
  if (existing && c.operation?.first === false && open(existing))
    return work(c, existing);
  if (existing && open(existing))
    throw new Error(
      `Unfinished preparation ${existing.id} exists; resume or cancel it first. Nothing was set aside.`,
    );
  if (c.operation?.first === false)
    throw new Error('This bound preparation is already settled.');
  const parts = allocations(c);
  if (mode === 'portion' && parts.length !== 1)
    throw new Error(
      'portion takes exactly one ingredient entry; combine takes two or more. Nothing was set aside.',
    );
  if (mode === 'combine' && parts.length < 2)
    throw new Error(
      'combine takes two or more entries from different stacks; portion takes one. Nothing was set aside.',
    );
  const tenths = parts.reduce((n, p) => n + foodTenths(p.quantity), 0);
  if (!BATCH_TENTHS.includes(tenths))
    throw new Error(
      `A batch holds exactly 1 or 2 food units in total (entries in 0.1 steps), not ${String(tenths / 10)}; larger amounts take further batches. Nothing was set aside.`,
    );
  for (const p of parts) {
    const why = unsuitable(c.world, c.actor, p.stack, foodTenths(p.quantity));
    if (why) throw new Error(`${why} Nothing was set aside.`);
  }
  if (c.actor.vitals.energy < WORK_ENERGY)
    throw new Error(
      `The assembly round needs 1 energy; you have ${String(c.actor.vitals.energy)}. Nothing was set aside.`,
    );
  const j: Job = workCreate(c, mode, 1);
  j.quantityTenths = tenths;
  j.handled = c.world.tick;
  workReserve(c, j, parts);
  j.recipe = recipe(c.world, j);
  c.emit(
    EVENTS.started,
    'The exact ingredients were set aside in hand for one round of assembly; they stay owned, carried and ageing. No energy was spent.',
    summary(c.world, j),
    j.id,
  );
  return {
    complete: false,
    remaining: 1,
    writes: [j.id, ...j.escrow, ...parts.map((p) => p.stack.id)],
  };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'portion' || mode === 'combine') return start(c, mode);
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j))
    throw new Error(`No unfinished preparation of yours to ${mode}.`);
  if (mode === 'resume') return work(c, j);
  if (mode !== 'cancel') throw new Error('Unknown preparation mode.');
  const data = settle(
    c.world,
    c.actor,
    j,
    'cancelled',
    'Cancelled; the set-aside food was returned as it is now. Spent energy and time are not refunded.',
    false,
  );
  c.emit(
    EVENTS.cancelled,
    'Preparation cancelled: the surviving set-aside food is ordinary owned food again, once, never a fresh replacement. Nothing was refunded.',
    data,
    j.id,
  );
  return { complete: true, writes: [j.id, ...j.escrow] };
}

export const LONG_EX27_FOOD_PORTIONS: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Prepare edible portions: portion or combine owned food you have eaten before into one raw portion by hand, conserving every constituent; eat eats it by its constituents.',
  reuse: {
    experiment:
      'ex15 food-preparation@1 work and escrow; ex12 conserved component lots; the foundation eat path',
    source:
      'collective-work.ts (workCreate, workFind, workReserve, workPay, workStop, collectiveJobs); material-lots.ts (materialLots, materialPortion, materialSlice, materialRefresh, materialValidate); forest-food-accounting.ts (foodTenths, foodUnitMass); collective-food-profile.ts; forest-references.ts (owned references); forest-environment.ts (per-lot ageing, unchanged); continuous-base.ts and forest-foundation.ts (eat: v7Owned, v7FoodEffect, forestMeal, the eating record)',
    description:
      'Implementation reuse only; no item, record or mastery is inherited. Gated hooks (long-ex27-food-portions-physics.ts) let a portion of mixed foods validate, weigh and be eaten by its constituents only where this revision is installed.',
  },
  abilities: [
    {
      id: ID,
      name: 'Prepare edible portions',
      function:
        'By hand, without heat, water or tools, portion one owned food or combine several into one raw food portion that keeps every constituent as it was.',
      equivalence: 'food:edible-portions:raw-hand-assembly:1',
      parameters: {
        ...v7ObjectSchema({
          mode: {
            type: 'string',
            enum: ['portion', 'combine', 'resume', 'cancel'],
          },
          ingredients: {
            type: 'array',
            items: v7ObjectSchema({
              target: { type: 'string' },
              quantity: { type: 'number', minimum: 0.1 },
            }),
          },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: { ingredients: 'owned' },
      prerequisites: [],
      learning: 1,
      costs:
        'portion: one ingredients entry; combine: two or more from different stacks. Each entry is an exact owned unreserved item and a quantity in 0.1 steps; a batch totals exactly 1 or 2 food units (more takes further batches). The first round checks everything and sets the exact food aside, at no energy; the next round of the same action is the one round of hand assembly at 1 energy and completes. resume: that round and energy for a paused batch. cancel: one round, no energy. Refused before any cost: food without your own eating record showing nutrition, spoiled or otherwise treated food, a missing, foreign or reserved stack, a wrong total, less than 1 energy, or an unfinished batch.',
      effects:
        'Completion replaces the set-aside food with one owned raw food portion (raw-food-portion) where you are, holding the same constituents with their own quantity, origin, harvest time, decay, mass, nutrition and toxicity: nothing is created or lost. Each constituent keeps ageing by its own rule; a spoiled one leaves the portion. eat eats a portion by its constituents, a part in listed order, once, with the ordinary eat cost, nutrition, toxicity and satiety cap. No cooking, washing, cutting, preservation, safety, taste or reward; preparing feeds no one. A round without the assembly pauses the batch with the food still set aside and ageing; resume rechecks it. Lost or spoiled set-aside food fails the batch and returns the rest. Cancel or death returns the surviving food once (death: on the ground where you died); spent energy and time are never refunded.',
      handler: HANDLER,
      revision: FOOD_PORTION_REVISION,
      authored: false,
      // The completion event never carries a qualified flag: making a portion earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: null,
        interruption: 'cancel',
        progress:
          'Set-aside round (0 of 1 work rounds), then the paid assembly round completes. The batch keeps its exact inputs, quantities, paid energy and position while paused; resume, cancel, failure and death close it once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [
    {
      id: FOOD_PORTION_RESOURCE,
      name: FOOD_PORTION_NAME,
      // Per-unit values come from each portion's own constituents (collective-food-profile.ts).
      mass: 0,
      nutrition: 0,
      toxicity: 0,
      color: FOOD_PORTION_COLOR,
    },
  ],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment(w) {
    for (const j of collectiveJobs(w, ID).filter(open) as Job[]) {
      const a = w.actors.find((a) => a.id === j.owner);
      if (!a || a.vitals.health <= 0) continue;
      j.x = a.position.x;
      j.y = a.position.y;
      for (const s of setAside(w, j)) if (s) s.position = { ...a.position };
      // Ageing this round may have spoiled set-aside food: the batch fails at once.
      const why = recheck(w, a, j);
      if (why) {
        event(
          w,
          a,
          EVENTS.failed,
          `${why} No portion was made; the surviving set-aside food was returned as it is now. Nothing was refunded.`,
          settle(w, a, j, 'failed', why, false),
          j.id,
        );
        continue;
      }
      // No unattended work: a round without the assembly leaves the batch paused.
      if (j.status === 'active' && (j.handled ?? -1) < w.tick) {
        j.status = 'paused';
        j.reason =
          'Not worked this round; the food stays set aside, owned and ageing.';
        event(
          w,
          a,
          EVENTS.paused,
          'Preparation paused because the assembly round was not worked; the food stays set aside and keeps ageing.',
          summary(w, j),
          j.id,
        );
      }
    }
  },
  onDeath(w, a) {
    for (const j of collectiveJobs(w, ID).filter(
      (j) => j.owner === a.id && open(j),
    ) as Job[])
      event(
        w,
        a,
        EVENTS.cancelled,
        'Preparation ended by death: the surviving set-aside food lies on the ground where the person died, once. Nothing was assembled or refunded.',
        {
          ...settle(
            w,
            a,
            j,
            'cancelled',
            'Performer died; the set-aside food was left on the ground where they died.',
            true,
          ),
          cause: 'death',
        },
        j.id,
      );
  },
};
