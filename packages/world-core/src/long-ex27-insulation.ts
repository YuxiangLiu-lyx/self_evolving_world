import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Spatial,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import {
  v7Id,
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
  v7Reach,
  v7ShapesOverlap,
} from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { shelterTemperature } from './forest-thermal.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { materialPortion } from './material-lots.js';
import { openRemember } from './open-foundation.js';
import {
  collectiveJobs,
  workAllocations,
  workCreate,
  workFind,
  workPay,
  workReserve,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import {
  LAYER,
  LAYER_EVENTS as EVENTS,
  LAYER_ID as ID,
  LAYER_KIND,
  LAYER_MEASURE,
  LAYER_PLACEMENTS,
  LAYER_REVISION as REVISION,
  LAYER_STATE,
  LAYER_UNIT,
  insulationLayerEnvironment,
  layerComposition,
  layerEvent,
  layerInsulation,
  layerObjects,
  layerOccupant,
  layerPlacement,
  layerRefresh,
  layerStacks,
  layerSummary,
  layerThermal,
  layerUnsuitable,
} from './long-ex27-insulation-physics.js';
import type { LayerPlacement } from './long-ex27-insulation-physics.js';

/** ex27: place loose thermal insulation. A general operation for one's own body: lay owned dry
 * loose plant fibre as a ground pad where you lie or as a loose cover over you, in paid
 * increments of at most one unit a round; measure the result against the same round without the
 * layers; remove it again. The thermal adapter, the ongoing physics and the gated physiology hook
 * are in long-ex27-insulation-physics.ts. */

const HANDLER = `long.${ID}`;
const MODES = [
  'inspect',
  'place',
  'measure',
  'remove',
  'resume',
  'cancel',
] as const;
/** A pad's footprint: a disc of the contact area (0.36 m2), radius 0.34 m. */
const PAD_RADIUS = v7RoundNumber(Math.sqrt(LAYER.area.pad / Math.PI));
/** A cover is drawn as the body disc and a little more. */
const COVER_MARGIN = 0.05;

interface LayerFields {
  placement?: string;
  item?: string;
  requested?: number;
  placed?: number;
  layer?: string | null;
  layers?: string[];
  increments?: V7Data[];
  healthAtLast?: number;
  stopReason?: string | null;
}
type Job = CollectiveWork & LayerFields;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const jobs = (w: V7World) => collectiveJobs(w, ID) as Job[];
const tenthsOf = (lots: V7Stack[]) =>
  lots.reduce((n, s) => n + foodTenths(s.quantity), 0);

/** The person's record of the current or last placement; it confers nothing. */
function summary(w: V7World, j: Job): V7Data {
  const o = w.objects.find((o) => o.id === j.layer);
  return {
    operation: ID,
    actionId: j.id,
    actor: j.owner,
    placement: j.placement ?? null,
    status: j.status,
    requested: j.requested ?? 0,
    placed: j.placed ?? 0,
    remaining: round((j.requested ?? 0) - (j.placed ?? 0)),
    rounds: j.completedWork,
    paidEnergy: round(j.paidEnergy),
    setAside: tenthsOf(
      w.stacks.filter((s) => s.reservedFor === j.id && s.quantity > 0),
    ),
    layer: j.layer ?? null,
    layers: j.layers ?? [],
    layerStatus: o ? (o.data.status ?? null) : null,
    stopReason: j.stopReason ?? null,
    visual: {
      component: 'loose-material',
      state: j.status,
      placement: j.placement ?? null,
      completed: j.placed ?? 0,
      remaining: round((j.requested ?? 0) - (j.placed ?? 0)),
    },
  };
}
function sync(w: V7World, a: V7Actor, j: Job): void {
  a.extensionState[LAYER_STATE] = summary(w, j);
}

/** Why this body cannot do the hand work now, or null. */
function incapable(a: V7Actor): string | null {
  if (a.vitals.health <= 0) return 'you are not alive';
  if (a.vitals.health < LAYER.collapse)
    return `your health ${shown(a.vitals.health)} is below 20: the body has collapsed and cannot do hand work`;
  return null;
}

/** Your own placed layer of this kind where you are now: the pad you lie on or the cover on you. */
function yours(w: V7World, a: V7Actor, placement: LayerPlacement) {
  return (
    layerObjects(w)
      .filter(
        (o) =>
          o.createdBy === a.id &&
          layerPlacement(o) === placement &&
          o.data.status === 'placed' &&
          (placement === 'cover'
            ? o.data.person === a.id &&
              v7Distance(a.position, o.spatial) <= LAYER.shift + 1e-9
            : v7Distance(a.position, o.spatial) <= PAD_RADIUS + 1e-9),
      )
      .sort(
        (x, y) =>
          v7Distance(a.position, x.spatial) - v7Distance(a.position, y.spatial),
      )[0] ?? null
  );
}

/** Why a new pad cannot be laid where you are, or null. */
function padSite(w: V7World, a: V7Actor): string | null {
  if (!v7Inside(w, a.position, PAD_RADIUS))
    return 'the pad footprint (0.34 m radius) does not fit at the edge of the land';
  const disc: V7Spatial = {
    x: a.position.x,
    y: a.position.y,
    angle: 0,
    shape: { kind: 'circle', radius: PAD_RADIUS },
    solid: true,
    interaction: 0,
    entrances: [],
  };
  if (v7Obstacles(w).some((o) => v7ShapesOverlap(disc, o)))
    return 'a wall, solid object or water lies within the pad footprint';
  const other = w.actors.find(
    (o) =>
      o.id !== a.id &&
      o.vitals.health > 0 &&
      v7Distance(o.position, a.position) < PAD_RADIUS + o.radius - 1e-9,
  );
  if (other) return `${other.name}'s body overlaps the pad footprint`;
  const pad = layerObjects(w).find(
    (o) =>
      layerPlacement(o) === 'pad' &&
      v7Distance(o.spatial, a.position) < 2 * PAD_RADIUS,
  );
  if (pad)
    return `the pad ${pad.id} lies here${pad.createdBy === a.id ? '; lie on its centre to add to it' : ''}`;
  return null;
}

/** Loose depth a layer would have with this much more fibre volume (m3). */
function depthWith(
  w: V7World,
  placement: LayerPlacement,
  o: V7Object | null,
  volume: number,
) {
  const now = o ? layerComposition(w, layerStacks(w, o)).volume : 0;
  return (now + volume) / LAYER.area[placement];
}

function newLayer(
  w: V7World,
  a: V7Actor,
  placement: LayerPlacement,
  resource: string,
): V7Object {
  const color = w.resources.find((r) => r.id === resource)?.color ?? '#c4b679';
  const o: V7Object = {
    id: v7Id(w, 'thermal-layer'),
    kind: LAYER_KIND,
    name: placement === 'pad' ? 'Loose fibre pad' : 'Loose fibre cover',
    spatial: {
      x: a.position.x,
      y: a.position.y,
      angle: 0,
      shape: {
        kind: 'circle',
        radius: placement === 'pad' ? PAD_RADIUS : a.radius + COVER_MARGIN,
      },
      solid: false,
      interaction: 0.65,
      entrances: [],
    },
    visual: {
      component: 'loose-material',
      color,
      accent: '#8a7d52',
      label: placement === 'pad' ? 'Loose fibre pad' : 'Loose fibre cover',
      state: 'placed',
    },
    data: {
      placement,
      status: 'placed',
      person: placement === 'cover' ? a.id : null,
      drifting: 0,
    },
    createdBy: a.id,
    createdAt: w.tick,
    revision: REVISION,
  };
  w.objects.push(o);
  return o;
}

/** The first reason the next increment of this job cannot be done now, or null. */
function blocked(w: V7World, a: V7Actor, j: Job): string | null {
  const why = incapable(a);
  if (why) return why;
  const escrow = w.stacks.filter(
      (s) => s.reservedFor === j.id && s.quantity > 0,
    ),
    left = foodTenths((j.requested ?? 0) - (j.placed ?? 0));
  if (tenthsOf(escrow) < left)
    return 'part of the set-aside fibre is gone; cancel to take back what is left';
  const unsuitable = escrow
    .map((s) => layerUnsuitable(w, s))
    .find((x) => x !== null);
  if (unsuitable) return `the set-aside fibre is unsuitable now: ${unsuitable}`;
  const cost = (Math.min(LAYER.perRound, left) / 10) * LAYER.perUnit;
  if (a.vitals.energy + 1e-8 < cost)
    return `energy ${shown(a.vitals.energy)} is below the ${shown(cost)} this increment costs`;
  const placement: LayerPlacement = j.placement === 'cover' ? 'cover' : 'pad';
  const o = w.objects.find((o) => o.id === j.layer);
  if (!o) return `your ${placement} is gone; cancel, then place again`;
  if (yours(w, a, placement) !== o)
    return placement === 'pad'
      ? `you are not lying on your pad ${o.id}; return to its centre`
      : `your cover ${o.id} is no longer on your body; remove it or cancel, then place again`;
  return null;
}

/** One paid increment: at most one unit of the set-aside fibre moves into the layer. */
function increment(c: V7ActionContext, j: Job): V7HandlerResult {
  const { world: w, actor: a } = c;
  const placement: LayerPlacement = j.placement === 'cover' ? 'cover' : 'pad',
    left = foodTenths((j.requested ?? 0) - (j.placed ?? 0)),
    take = Math.min(LAYER.perRound, left),
    cost = round((take / 10) * LAYER.perUnit),
    healthBefore = j.healthAtLast;
  const escrow = w.stacks.filter(
    (s) => s.reservedFor === j.id && s.quantity > 0,
  );
  const o =
    w.objects.find((o) => o.id === j.layer) ??
    newLayer(w, a, placement, escrow[0]?.resource ?? 'dry-grass');
  if (!workPay(c, j, cost))
    throw new Error('Energy changed before the increment.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  const moved: V7Data[] = [];
  let rest = take;
  for (const s of escrow) {
    const n = Math.min(rest, foodTenths(s.quantity));
    if (!n) continue;
    const part: V7Stack = {
      ...materialPortion(s, n),
      id: v7Id(w, 'item'),
      owner: null,
      position: { x: o.spatial.x, y: o.spatial.y },
      reservedFor: o.id,
    };
    foodSetQuantity(s, foodTenths(s.quantity) - n);
    w.stacks.push(part);
    const comp = layerComposition(w, [part]);
    moved.push({
      item: part.id,
      from: s.id,
      resource: part.resource,
      origin: part.origin,
      quantity: n / 10,
      massKg: comp.mass,
      waterShare: comp.waterShare,
    });
    rest -= n;
    if (!rest) break;
  }
  j.layer = o.id;
  j.target = o.id;
  j.layers = [...new Set([...(j.layers ?? []), o.id])];
  j.outputs = j.layers;
  j.placed = round((j.placed ?? 0) + take / 10);
  j.x = a.position.x;
  j.y = a.position.y;
  j.healthAtLast = a.vitals.health;
  j.increments = [
    ...(j.increments ?? []),
    { tick: w.tick, quantity: take / 10, energy: cost, layer: o.id },
  ].slice(-12);
  const layer = layerRefresh(w, o),
    done = j.placed >= (j.requested ?? 0) - 1e-9;
  j.status = done ? 'completed' : 'paused';
  j.stopReason = null;
  sync(w, a, j);
  layerEvent(
    w,
    a.id,
    EVENTS.transferred,
    `Moved ${String(take / 10)} of your set-aside fibre into ${o.id} (${placement}); mass, water and origin are kept.`,
    { operation: ID, actionId: j.id, layer: o.id, moved, energy: cost },
    o.id,
    a.position,
  );
  const injury =
    healthBefore !== undefined &&
    a.vitals.health < healthBefore - 1e-9 &&
    a.vitals.temperature < 7
      ? `Warning: cold damage continues (health ${shown(healthBefore)} to ${shown(a.vitals.health)} since the last increment).`
      : '';
  layerEvent(
    w,
    a.id,
    done ? EVENTS.completed : EVENTS.progress,
    `${done ? 'Placement done' : 'Placement paused'}: ${shown(j.placed)} of ${shown(j.requested ?? 0)} placed, ${shown(cost)} energy this round. ${o.id} has coverage ${shown(Number(layer.coverage))} and loose depth ${(Number(layer.looseThickness) * 100).toFixed(1)} cm. ${done ? '' : 'resume places the next part after fresh checks. '}Placing shows no effect: only measure does.${injury ? ` ${injury}` : ''}`,
    {
      ...summary(w, j),
      layerRecord: layer,
      ...(injury ? { warning: injury } : {}),
    },
    o.id,
    a.position,
  );
  return { complete: true, writes: [j.id, o.id] };
}

function place(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(
      `Your placement ${existing.id} is still open: resume or cancel it first.`,
    );
  const why = incapable(a);
  if (why) throw nothing(`No placement: ${why}.`);
  const raw = v7String(action.args.placement, 'placement (pad or cover)'),
    placement = LAYER_PLACEMENTS.find((p) => p === raw);
  if (!placement) throw nothing('placement is pad or cover.');
  const quantity = v7Number(action.args.quantity, 'quantity', 0.1);
  const item =
    typeof action.args.item === 'string' && action.args.item
      ? action.args.item
      : null;
  if (!item)
    throw nothing(
      'Name your own dry loose fibre (item): gather or pick it up first.',
    );
  const allocation = workAllocations(c, [{ itemId: item, quantity }]),
    stack = allocation[0]?.stack;
  if (!stack) throw nothing('The named fibre is not yours.');
  const unsuitable = layerUnsuitable(w, stack);
  if (unsuitable) throw nothing(`Not usable: ${unsuitable}.`);
  const target = yours(w, a, placement);
  if (!target && placement === 'pad') {
    const site = padSite(w, a);
    if (site) throw nothing(`No room for a pad here: ${site}.`);
  }
  const volume = layerComposition(w, [
      { ...stack, quantity, quantityTenths: foodTenths(quantity) },
    ]).volume,
    depth = depthWith(w, placement, target, volume);
  if (depth > LAYER.depth[placement] + 1e-9)
    throw nothing(
      `That would make the ${placement} ${(depth * 100).toFixed(1)} cm deep; at most ${String(LAYER.depth[placement] * 100)} cm is supported.`,
    );
  const first =
    (Math.min(LAYER.perRound, foodTenths(quantity)) / 10) * LAYER.perUnit;
  if (a.vitals.energy + 1e-8 < first)
    throw nothing(
      `Energy ${shown(a.vitals.energy)} is below the ${shown(first)} the first increment costs.`,
    );
  const j: Job = workCreate(c, placement, Math.ceil(foodTenths(quantity) / 10));
  workReserve(c, j, allocation, false);
  j.placement = placement;
  j.item = stack.id;
  j.requested = quantity;
  j.placed = 0;
  j.layer = target?.id ?? null;
  j.layers = [];
  j.increments = [];
  j.stopReason = null;
  return increment(c, j);
}

function resume(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const j = workFind(c) as Job | undefined;
  if (!j || j.status !== 'paused')
    throw nothing('No paused placement of yours to resume.');
  const why = blocked(w, a, j);
  if (!why) return increment(c, j);
  j.stopReason = why;
  sync(w, a, j);
  layerEvent(
    w,
    a.id,
    EVENTS.refused,
    `Resume refused after fresh checks: ${why}. Nothing moved and no energy was spent; the placement stays paused.`,
    { ...summary(w, j), cause: 'check' },
    j.id,
    a.position,
  );
  return { complete: true, writes: [j.id] };
}

/** Ends an open placement once: the set-aside rest returns to you; placed layers stay. */
function settle(w: V7World, a: V7Actor, j: Job, reason: string, cause: string) {
  j.x = a.position.x;
  j.y = a.position.y;
  const released = tenthsOf(
    w.stacks.filter((s) => s.reservedFor === j.id && s.quantity > 0),
  );
  workStop(w, a, j, reason, false);
  j.stopReason = reason;
  sync(w, a, j);
  layerEvent(
    w,
    a.id,
    EVENTS.interrupted,
    `Placement ended: ${reason}. ${String(released / 10)} of set-aside fibre is released once${cause === 'death' ? ' under the ordinary rules' : ' to you'}; placed layers stay where they are. Nothing is refunded.`,
    { ...summary(w, j), cause, released: released / 10 },
    j.id,
    a.position,
  );
}

function remove(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const id =
    typeof action.args.layer === 'string' && action.args.layer
      ? action.args.layer
      : null;
  const o = layerObjects(w).find((o) => o.id === id);
  if (!o) throw nothing('Name one of your layers (layer) to remove.');
  if (o.createdBy !== a.id)
    throw nothing(`${o.id} was laid by someone else; only they remove it.`);
  const why = incapable(a);
  if (why) throw nothing(`No removal: ${why}.`);
  if (!v7Reach(a, o.spatial))
    throw nothing(`${o.id} is out of reach: come within arm's length.`);
  const occupant = layerOccupant(w, o);
  if (occupant && occupant.id !== a.id)
    throw nothing(`${occupant.name} is lying on ${o.id}.`);
  const lots = layerStacks(w, o),
    total = tenthsOf(lots),
    take =
      action.args.quantity === undefined
        ? Math.min(LAYER.perRound, total)
        : foodTenths(v7Number(action.args.quantity, 'quantity', 0.1, 1));
  if (!total || take > total)
    throw nothing(
      `${o.id} holds ${String(total / 10)}; remove at most that, at most 1 a round.`,
    );
  const cost = round((take / 10) * LAYER.perUnit);
  if (a.vitals.energy + 1e-8 < cost)
    throw nothing(
      `Energy ${shown(a.vitals.energy)} is below the ${shown(cost)} this removal costs.`,
    );
  v7Spend(a, cost);
  const returned: V7Data[] = [],
    ids: string[] = [];
  let rest = take;
  for (const s of lots) {
    const n = Math.min(rest, foodTenths(s.quantity));
    if (!n) continue;
    const part: V7Stack = {
      ...materialPortion(s, n),
      id: v7Id(w, 'item'),
      owner: a.id,
      position: { ...a.position },
    };
    delete part.reservedFor;
    foodSetQuantity(s, foodTenths(s.quantity) - n);
    w.stacks.push(part);
    ids.push(part.id);
    returned.push({
      item: part.id,
      from: s.id,
      resource: part.resource,
      origin: part.origin,
      quantity: n / 10,
    });
    rest -= n;
    if (!rest) break;
  }
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  const left = layerRefresh(w, o),
    emptied = Number(left.quantity) <= 0;
  if (emptied) w.objects = w.objects.filter((x) => x.id !== o.id);
  layerEvent(
    w,
    a.id,
    EVENTS.removed,
    `Took ${String(take / 10)} of fibre back from ${o.id} into your hands (${shown(cost)} energy); ${emptied ? 'the layer is gone' : `${String(Number(left.quantity))} remains placed`}.`,
    {
      operation: ID,
      layer: o.id,
      returned,
      energy: cost,
      remaining: Number(left.quantity),
      layerRecord: left,
    },
    o.id,
    a.position,
  );
  return {
    complete: true,
    writes: [o.id, ...ids],
  };
}

function measure(c: V7ActionContext): V7HandlerResult {
  const { actor: a } = c;
  if (a.vitals.energy + 1e-8 < LAYER.observe)
    throw nothing(
      `A measurement takes 0.2 energy; you have ${shown(a.vitals.energy)}.`,
    );
  v7Spend(a, LAYER.observe);
  a.extensionState[LAYER_MEASURE] = {
    tick: c.world.tick,
    energy: LAYER.observe,
  };
  return { complete: true, writes: [] };
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  if (a.vitals.energy + 1e-8 < LAYER.observe)
    throw nothing(
      `Inspection is an observation at 0.2 energy, as probe; you have ${shown(a.vitals.energy)}.`,
    );
  const named =
    typeof action.args.layer === 'string' && action.args.layer
      ? layerObjects(w).find((o) => o.id === action.args.layer)
      : undefined;
  if (typeof action.args.layer === 'string' && action.args.layer && !named)
    throw nothing('That is not a loose thermal layer.');
  if (named && !v7Reach(a, named.spatial))
    throw nothing(`${named.id} is out of reach: come within arm's length.`);
  const items = w.stacks
    .filter(
      (s) =>
        s.owner === a.id &&
        !s.reservedFor &&
        s.quantity > 0 &&
        (typeof action.args.item === 'string' && action.args.item
          ? s.id === action.args.item
          : true),
    )
    .slice(0, 4);
  v7Spend(a, LAYER.observe);
  const climate = forestClimate(w, a.position),
    inside = w.objects.filter((o) => v7Interior(a.position, o.spatial)),
    insulation = Math.max(
      0,
      Number(a.extensionState.insulation ?? 0),
      ...inside.map((o) => Number(o.data.insulation ?? 0)),
    ),
    body = a.vitals.temperature,
    air = climate.temperature,
    step = (layers: ReturnType<typeof layerThermal>[]) =>
      round(
        shelterTemperature(
          body,
          air,
          layerInsulation(insulation, layers),
          false,
        ).temperature - body,
      );
  const materials = items.map((s) => {
    const comp = layerComposition(w, [s]),
      unsuitable = layerUnsuitable(w, s),
      pad = layerThermal('pad', comp, true),
      cover = layerThermal('cover', comp, false);
    return {
      item: s.id,
      resource: s.resource,
      quantity: s.quantity,
      massKg: comp.mass,
      waterShare: comp.waterShare,
      condition: pad.condition,
      usable: unsuitable ?? 'yes',
      volumeM3: comp.volume,
      ...(unsuitable
        ? {}
        : {
            asPad: {
              coverage: pad.coverage,
              looseThickness: pad.looseThickness,
              thickness: pad.thickness,
              resistance: pad.resistance,
            },
            asCover: {
              coverage: cover.coverage,
              thickness: cover.thickness,
              resistance: cover.resistance,
            },
            modelledRound: {
              without: step([]),
              withPad: step([pad]),
              withCover: step([cover]),
            },
          }),
    };
  });
  const layers = (
    named
      ? [named]
      : layerObjects(w).filter(
          (o) => o.createdBy === a.id && v7Reach(a, o.spatial),
        )
  )
    .slice(0, 4)
    .map((o) => layerSummary(w, o));
  const direction =
    air < body
      ? 'air colder than your body: a layer would reduce cooling'
      : 'air not colder than your body: a layer would slow warming, not add heat';
  const findings: V7Data = {
    unit: LAYER_UNIT,
    body,
    health: a.vitals.health,
    energy: a.vitals.energy,
    air,
    indoor: climate.indoor,
    enclosure: inside[0]?.id ?? null,
    insulation,
    direction,
    materials: v7Json(materials),
    layers: v7Json(layers),
  };
  openRemember(c, {
    key: `${ID}:inspection`,
    subject: ID,
    property: 'body, air, fibre and loose layers in reach',
    value: v7Json(findings),
    method:
      'own body, the air where you are and fibre and layers within reach, observed; round changes are modelled',
    condition: `${climate.indoor ? 'inside' : 'outside'}, air ${shown(air)}`,
    verified: false,
  });
  layerEvent(
    w,
    a.id,
    EVENTS.inspected,
    `Inspected (0.2 energy): body ${shown(body)}, air ${shown(air)}${inside[0] ? ` inside ${inside[0].id}` : ''}; ${String(materials.length)} owned item(s) and ${String(layers.length)} layer(s) in reach. ${direction}. Nothing here is a thermal result.`,
    { operation: ID, actor: a.id, status: 'inspected', ...findings },
    named?.id ?? a.id,
    a.position,
  );
  return { complete: true, writes: [] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'inspect') return inspect(c);
  if (mode === 'place') return place(c);
  if (mode === 'measure') return measure(c);
  if (mode === 'remove') return remove(c);
  if (mode === 'resume') return resume(c);
  if (mode !== 'cancel') throw nothing(`mode is one of ${MODES.join(', ')}.`);
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j)) throw nothing('No open placement of yours to cancel.');
  settle(c.world, c.actor, j, 'cancelled by you', 'cancel');
  return { complete: true, writes: [j.id] };
}

export const LONG_EX27_INSULATION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Place loose thermal insulation: lay owned dry loose plant fibre as a ground pad or a loose cover on your own body in paid increments; its resistance joins the existing body exchange and a measurement compares the same round without it.',
  reuse: {
    experiment:
      'foundation-forest@1 body exchange (forestPhysiology, shelterTemperature) and the cave insulation, unchanged; hearth-food-preparation@1 (ex17 still-air coefficient); construct-weather-shelter@1 (ex24 rain amount, drying limit, water held up to dry mass); assemble-weather-shelter@1 (standing-water limit); small-combustion-source@1 (represented composition); probe (0.2 observation effort); arrange-resting-material@1 (ex14 loose ground patch pattern); prepare-food-portions@1, controlled-exertion@1 (work record and measurement pattern)',
    source:
      'forest-thermal.ts (shelterTemperature); long-thermal-physics.ts (HEAT.airContact); long-ex24-weather-shelter-physics.ts (SHELTER_RAIN_KG, shelterDrying); long-ex27-lean-to-physics.ts (LEAN_TO.hold, LEAN_TO.waterlogging); long-ex21-small-combustion-physics.ts (smallFireComposition); collective-work.ts (workAllocations, workReserve, workCreate, workFind, workPay, workStop, collectiveJobs); material-lots.ts (materialPortion); forest-food-accounting.ts (foodTenths, foodSetQuantity); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); open-physical.ts (openConditions); continuous-geometry.ts (v7Reach, v7Distance, v7Inside, v7Interior, v7Obstacles, v7ShapesOverlap)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the fibre-to-resistance adapter, the body-path shares, the layers and their wetting, drying and displacement, and the exchange hook gated on this revision.',
  },
  abilities: [
    {
      id: ID,
      name: 'Place loose thermal insulation',
      function:
        'Lay your own dry loose plant fibre as a pad you lie on or a loose cover over your body, measure it against the same round without it, and take it back.',
      equivalence: 'thermal:loose-fibre-layer:pad-cover:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          placement: { type: 'string', enum: [...LAYER_PLACEMENTS] },
          item: { type: 'string' },
          quantity: { type: 'number', minimum: 0.1 },
          layer: { type: 'string' },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: { item: 'optional-owned', layer: 'optional-exact-visible' },
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round. Each mode takes 1 round. inspect: 0.2 energy; your body, the air, owned fibre (item) and your layers in reach (layer), with modelled pad and cover values. place: placement pad or cover, item (owned dry-grass or moss, water share at most 0.5, unworked), quantity in 0.1 steps; sets it aside and moves at most 1 unit a round at 1 energy a unit, then pauses; resume moves the next part after fresh checks. A pad is laid where you stand (0.34 m radius, clear of walls, objects, water, people and other pads); a cover lies on you. measure: 0.2 energy. remove: your layer in reach, nobody else on it, at most 1 unit a round at 1 energy a unit. cancel: free. Refused before any cost: health under 20 or dead, an open placement, unowned, reserved, damp, wet or unsuitable fibre, out of reach, too deep, too little energy.',
      effects:
        'Model: volume = dry matter / bulk density (dry-grass 60, moss 40 kg/m3); under 1 cm deep fibre lies in patches (coverage = volume / (area x 0.01 m)); depth = volume / covered area; a lying body presses a pad to 35%. Resistance = depth / 0.07 W/mK, falling to 0 as water share goes from 0.5 to 0.8; unit 0.1 m2K/W, the bare skin path (still air, 10 W/m2K). Body path: ground contact 0.2 (pad, 0.36 m2), upper body 0.7 (cover, 1.26 m2), head 0.1 never covered. Each share conducts share / (1 + insulation + layer), in series with existing insulation such as a cave; the sum replaces 1 / (1 + insulation) in the existing exchange. No heat is added: with air warmer than the body a layer slows warming. A pad acts on the one body lying on it; a cover only while you stay within 0.1 m. measure gives body before and after this round, the same round without the layers (modelled), coverage and condition. Placed fibre keeps mass, water and origin; outdoors rain wets it up to its dry mass, standing water wets pads, air dries it; wind moves 10% x wind a round off a cover or empty pad; moving off slides a cover. remove returns surviving fibre. Death drops set-aside fibre; layers stay. No heat, healing, reward or refund.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completion event never carries a qualified flag: placing earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. place sets the quantity aside and does its first increment; each resume does the next after fresh checks. The record keeps placement, layer, placed and set-aside quantity, rounds and paid energy; completion, cancel and death settle it once.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
  afterEnvironment(w) {
    insulationLayerEnvironment(w);
    for (const j of jobs(w).filter(open)) {
      const a = w.actors.find((a) => a.id === j.owner);
      if (a) sync(w, a, j);
    }
  },
  onDeath(w, a) {
    for (const j of jobs(w).filter((j) => j.owner === a.id && open(j)))
      settle(w, a, j, 'ended by death', 'death');
  },
};
