import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Json,
  V7Object,
  V7Package,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema, v7Spend } from './continuous-base.js';
import { v7Id, v7Json, v7RoundNumber, v7Signature } from './continuous-data.js';
import { v7Reach, v7ShapeDistance } from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';
import { forestEvent } from './forest-climate.js';
import { FOREST_BASE } from './forest-foundation.js';
import { COLD_RESPONSE } from './long-ex27-cold-response-physics.js';
import {
  FOOD_ASSESSMENT_REVISION,
  foodAssessmentRehearse,
  foodAssessmentTravel,
} from './long-ex27-food-assessment.js';

/** ex27: inspect and acquire represented plant tissue. inspect is a stationary one-round look
 * (0.2 energy) at plants in sight: their observed harvest ledger (resource, stock, capacity,
 * stage, soil) and the person's own eating records. In this world every plant carries exactly one
 * harvest ledger; berry plants carry only fruit, so no root, tuber, stem, leaf or bark ledger is
 * represented on them. Root and tuber tissue exists only as separate root plants whose stock is
 * that tissue. extract detaches one whole unit of such a ledger through the existing harvest
 * transfer (forest.gather, its own 2 energy a unit) after free checks; eat consumes such a
 * detached item through forest.eat. Nothing is created, fruit is never subtracted for another
 * tissue, nothing moves and no reward is given. */

const ID = 'inspect-plant-tissue';
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const REPORTS = `long:${ID}:reports`;
const DETACHED = `long:${ID}:detached`;
const KNOWLEDGE = `${ID}:report`;
const MODES = ['inspect', 'extract', 'eat'] as const;
const KINDS = ['root', 'tuber', 'stem', 'leaf', 'bark'] as const;
type Kind = (typeof KINDS)[number];
/** The plant part each catalogued resource is (a modelling map of the resource catalogue). */
const PART: Record<string, Kind | 'fruit' | 'wood'> = {
  berry: 'fruit',
  apple: 'fruit',
  plum: 'fruit',
  hazelnut: 'fruit',
  walnut: 'fruit',
  acorn: 'fruit',
  root: 'root',
  'fern-root': 'root',
  tuber: 'tuber',
  vine: 'stem',
  reed: 'stem',
  'dry-grass': 'leaf',
  moss: 'leaf',
  bark: 'bark',
  branch: 'wood',
  willow: 'wood',
  oak: 'wood',
  birch: 'wood',
};
export const PLANT_TISSUE = {
  observe: COLD_RESPONSE.observe,
  reserve: COLD_RESPONSE.reserve,
  collapse: COLD_RESPONSE.collapse,
  cold: COLD_RESPONSE.cold,
  /** forest.gather: 2 energy a unit; extraction is one whole unit. */
  gather: 2,
  unit: 1,
  keep: 6,
  list: 8,
} as const;
const P = PLANT_TISSUE;
export const PLANT_TISSUE_EVENTS = {
  inspected: 'tissue-inspection',
  inspectRefused: 'tissue-inspection-refused',
  refused: 'extraction-refused',
  detached: 'tissue-detached',
  consumed: 'food-consumed',
  eatRefused: 'consumption-refused',
} as const;
const EVENTS = PLANT_TISSUE_EVENTS;
export const PLANT_TISSUE_REPRESENTATION =
  'each plant carries one harvest ledger: its resource and whole-unit stock, with capacity, stage and soil describing its growth; no plant carries a second tissue ledger. Root and tuber tissue exists only as separate root plants whose stock is that tissue, detached by the harvest transfer of gather';

const round = (x: number) => v7RoundNumber(x);
const two = (x: number) => x.toFixed(2);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const stored = (a: V7Actor, key: string): V7Data[] => {
  const raw = a.extensionState[key];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
};
const partOf = (resource: string) => PART[resource] ?? null;

/** Plants in actual sight now: observed objects with a harvest ledger of a plant part. */
function inSight(w: V7World, a: V7Actor): V7Object[] {
  return v7Observe(w, a.id).objects.filter(
    (o) =>
      typeof o.data.resource === 'string' &&
      typeof o.data.stock === 'number' &&
      partOf(o.data.resource) !== null,
  );
}
interface Identity extends V7Data {
  status: 'identified-safe' | 'identified-unsafe' | 'unidentified';
  note: string | null;
  nutrition: number | null;
  toxicity: number | null;
  recordedAt: number | null;
}
interface Ledger extends V7Data {
  resource: string;
  name: string;
  part: string | null;
  stock: number;
  capacity: V7Json;
  stage: V7Json;
  soil: V7Json;
}
interface TissueStatus extends V7Data {
  kind: string;
  status: string;
}
export interface PlantTissueEntry extends V7Data {
  plant: string;
  revision: string;
  ledger: Ledger;
  fruit: string | null;
  tissues: TissueStatus[];
  identity: Identity;
  inReach: boolean;
  distanceToReach: number;
  edibleNonFruit: boolean;
}
/** The person's own eating record of a resource: identity and safety evidence, never taste. */
function identity(a: V7Actor, resource: string): Identity {
  const r = a.memory.discoveries?.[resource];
  if (!r)
    return {
      status: 'unidentified',
      note: 'no own eating record; edibility and safety unknown (no taste-based inference)',
      nutrition: null,
      toxicity: null,
      recordedAt: null,
    };
  const nutrition = Number(r.nutrition),
    toxicity = Number(r.toxicity ?? 0);
  return {
    status:
      nutrition > 0 && toxicity === 0 ? 'identified-safe' : 'identified-unsafe',
    note: null,
    nutrition,
    toxicity,
    recordedAt: typeof r.observedAt === 'number' ? r.observedAt : null,
  };
}
/** Distance from the person's body to the plant's reachable boundary. */
const gap = (a: V7Actor, o: V7Object) =>
  round(
    Math.max(
      0,
      v7ShapeDistance(a.position, o.spatial) -
        (a.radius + o.spatial.interaction),
    ),
  );

/** One plant's observed ledger and the status of each requested tissue kind on it. */
export function plantTissueEntry(
  w: V7World,
  a: V7Actor,
  o: V7Object,
  kinds: readonly Kind[] = KINDS,
): PlantTissueEntry {
  const resource = text(o.data.resource),
    part = partOf(resource),
    stock = Number(o.data.stock),
    reach = v7Reach(a, o.spatial),
    id = identity(a, resource);
  const tissues = kinds.map((kind): TissueStatus => ({
    kind,
    status:
      part !== kind
        ? 'not represented'
        : stock < P.unit
          ? 'observed empty: no whole unit now'
          : id.status === 'identified-safe'
            ? reach
              ? 'available'
              : 'inaccessible: out of reach'
            : id.status === 'unidentified'
              ? 'unidentified'
              : 'unsafe by your own record',
  }));
  return {
    plant: o.id,
    revision: o.revision,
    ledger: {
      resource,
      name: w.resources.find((r) => r.id === resource)?.name ?? resource,
      part,
      stock,
      capacity: o.data.capacity ?? null,
      stage: o.data.stage ?? null,
      soil: o.data.soil ?? null,
    },
    fruit:
      part === 'fruit'
        ? stock >= P.unit
          ? 'exposed fruit units (gather, not tissue extraction)'
          : 'fruit stock observed depleted'
        : null,
    tissues,
    identity: id,
    inReach: reach,
    distanceToReach: gap(a, o),
    edibleNonFruit: tissues.some((t) => t.status === 'available'),
  };
}

/** Root or tuber plants in the person's own records but not in sight: dated leads only. */
function leads(a: V7Actor, seen: Set<string>): V7Data[] {
  return a.memory.objects
    .filter((m) => {
      const p = partOf(text(m.object.data.resource));
      return !seen.has(m.object.id) && (p === 'root' || p === 'tuber');
    })
    .sort((m, n) => n.seenAt - m.seenAt || (m.object.id < n.object.id ? -1 : 1))
    .slice(0, P.list)
    .map((m) => ({
      id: m.object.id,
      resource: text(m.object.data.resource),
      lastSeen: m.seenAt,
      stockThen: Number(m.object.data.stock ?? 0),
      distance: round(gap(a, m.object)),
      status:
        'dated lead out of sight: stock now unknown; a separate root plant gathered with gather',
    }));
}

function visual(state: string, success: boolean): V7Data {
  return {
    component: 'plant-tissue',
    state,
    success,
    animate: false,
    foliageShown: false,
    harvestShown: state === 'detached',
    mealShown: state === 'consumed',
    healingShown: false,
  };
}
function say(
  c: V7ActionContext,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
): void {
  const { world: w, actor: a } = c;
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
}
function base(
  c: V7ActionContext,
  actionId: string,
  mode: string,
  source: string | null,
  revision: string | null,
  tissue: string | null,
  quantity: number,
  outcome: string,
): V7Data {
  const { world: w, actor: a } = c;
  return {
    operation: ID,
    revision: REVISION,
    actor: a.id,
    actionId,
    mode,
    source,
    sourceRevision: revision,
    tissue,
    quantity,
    position: { x: round(a.position.x), y: round(a.position.y) },
    tick: w.tick,
    verifiedOutcome: outcome,
    reward: 'none',
  };
}
function refuse(
  c: V7ActionContext,
  type: string,
  mode: string,
  why: string[],
  extra: V7Data = {},
): V7HandlerResult {
  const actionId = v7Id(c.world, 'tissue'),
    plant = text(c.action.args.plant) || text(c.action.args.item) || null;
  say(
    c,
    type,
    `${mode} refused before any cost: ${why.join('; ')}. Nothing was spent, detached, created or eaten.`,
    {
      ...base(
        c,
        actionId,
        mode,
        plant,
        null,
        text(c.action.args.tissue) || null,
        0,
        'refused',
      ),
      failedChecks: why,
      paid: { energy: 0, rounds: 0 },
      ...extra,
      visual: visual('refused', false),
    },
    plant,
  );
  return { complete: true, writes: [] };
}

function inspect(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    v = a.vitals,
    named = text(c.action.args.plant),
    tissue = text(c.action.args.tissue) || 'any';
  const kinds = tissue === 'any' ? KINDS : KINDS.filter((k) => k === tissue);
  const no = (why: string) =>
    refuse(c, EVENTS.inspectRefused, 'inspect', [why]);
  if (v.health < P.collapse) return no(`health ${two(v.health)} is below 20`);
  if (v.energy + 1e-8 < P.observe + P.reserve)
    return no(
      `energy ${two(v.energy)} is below 10.2: inspect costs 0.2 and keeps 10`,
    );
  if (!kinds.length) return no(`tissue is any or one of ${KINDS.join(', ')}`);
  const sight = inSight(w, a),
    plants = named ? sight.filter((o) => o.id === named) : sight;
  if (named && !plants.length)
    return no(`${named} is not a plant in your sight now`);
  if (!plants.length) return no('no plant is in your sight now');
  const entries = plants
    .slice(0, P.list)
    .map((o) => plantTissueEntry(w, a, o, kinds));
  const lead = leads(a, new Set(sight.map((o) => o.id)));
  // A repeat is refused free when an earlier report already covers every plant here with the
  // same revision, observed ledger, reach and your own records, for this tissue, with the same leads.
  const key = (e: PlantTissueEntry) =>
      v7Signature([e.plant, e.revision, e.ledger, e.identity, e.inReach]),
    covered = entries.map(key),
    leadsKey = v7Signature(lead.map((l) => [l.id, l.lastSeen, l.stockThen])),
    fingerprint = v7Signature({ tissue, covered, leadsKey });
  const earlier = stored(a, REPORTS).find(
    (r) =>
      (r.tissue === 'any' || r.tissue === tissue) &&
      r.leadsKey === leadsKey &&
      Array.isArray(r.covered) &&
      covered.every((k) => (r.covered as unknown[]).includes(k)),
  );
  if (earlier)
    return no(
      `unchanged: report ${text(earlier.report)} of round ${String(Number(earlier.observedAt))} already covers these plants, revisions and your evidence; a repeat is not charged`,
    );
  const actionId = v7Id(w, 'tissue');
  v7Spend(a, P.observe);
  const found = entries.filter((e) => e.edibleNonFruit);
  const statement = entries.map(
    ({ plant, revision, ledger: l, edibleNonFruit }) =>
      edibleNonFruit
        ? `${plant} (${revision}): ${l.resource} ledger, ${String(l.stock)} whole unit(s), identified by your own record`
        : `${plant} (${revision}): only a ${l.resource} ledger (${l.part ?? 'unknown'}), stock ${String(l.stock)}; no separately represented accessible edible non-fruit tissue is established`,
  );
  const report = v7Json({
    report: actionId,
    observedAt: w.tick,
    tissue,
    representation: PLANT_TISSUE_REPRESENTATION,
    plants: entries,
    statement,
    leads: lead,
    covered,
    leadsKey,
    assumptions: [
      'only plants in actual sight and your own eating records are evidence; hidden properties are not read',
      'the plant part of each resource is a fixed map of the resource catalogue',
      'not represented is not verified absence; observed empty is',
    ],
    fingerprint,
  }) as V7Data;
  say(
    c,
    EVENTS.inspected,
    `Inspected plant tissue (0.2 energy, stationary): ${statement.join('. ')}. Nothing was detached, created or eaten.`,
    {
      ...base(
        c,
        actionId,
        'inspect',
        named || null,
        named ? (plants[0]?.revision ?? null) : null,
        tissue,
        0,
        found.length
          ? 'edible tissue identified'
          : 'no edible non-fruit tissue established',
      ),
      report,
      paid: { energy: P.observe, rounds: 1 },
      visual: visual(found.length ? 'identified' : 'none-established', false),
    },
    named || a.id,
  );
  a.extensionState[REPORTS] = v7Json(
    [...stored(a, REPORTS), report].slice(-P.keep),
  );
  a.memory.knowledge ??= {};
  a.memory.knowledge[KNOWLEDGE] = {
    key: KNOWLEDGE,
    subject: ID,
    property: 'represented plant tissue',
    value: v7Json({ report: actionId, statement }),
    method: 'stationary sight and own eating records; nothing detached',
    condition: `round ${String(w.tick)}`,
    evidence: w.events.at(-1)?.id ?? '',
    tick: w.tick,
    verified: false,
  };
  return { complete: true, writes: [] };
}

function extract(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    v = a.vitals,
    plant = text(c.action.args.plant),
    tissue = text(c.action.args.tissue),
    quantity = c.action.args.quantity ?? P.unit,
    expected = text(c.action.args.revision);
  const no = (why: string[], extra: V7Data = {}) =>
    refuse(c, EVENTS.refused, 'extract', why, extra);
  if (!plant) return no(['plant names a plant in your sight']);
  if (!(KINDS as readonly string[]).includes(tissue))
    return no([`tissue is one of ${KINDS.join(', ')}`]);
  if (quantity !== P.unit)
    return no(['quantity is one whole unit at most (1)']);
  const cost = P.gather * P.unit;
  const failed = [
    ...(v.health >= P.collapse ? [] : [`health ${two(v.health)} is below 20`]),
    ...(v.temperature >= P.cold
      ? []
      : [`body ${two(v.temperature)} is below 7: no physical work`]),
    ...(v.energy + 1e-8 >= cost + P.reserve
      ? []
      : [
          `energy ${two(v.energy)} is below 12: detaching costs 2 and keeps 10`,
        ]),
  ];
  const o = inSight(w, a).find((x) => x.id === plant) ?? null;
  if (!o) return no([...failed, `${plant} is not a plant in your sight now`]);
  const e = plantTissueEntry(w, a, o, [tissue as Kind]),
    l = e.ledger,
    status = e.tissues[0]?.status ?? 'not represented';
  if (expected && expected !== o.revision)
    failed.push(`revision ${o.revision} differs from the expected ${expected}`);
  if (status === 'not represented')
    failed.push(
      `no ${tissue} ledger is represented on ${plant}: it carries only its ${l.resource} (${l.part ?? 'unknown'}) stock ${String(l.stock)}; fruit is never subtracted to make another tissue`,
    );
  else if (status !== 'available' && status !== 'inaccessible: out of reach')
    failed.push(`${tissue} on ${plant}: ${status}`);
  let travel: V7Data | null = null;
  if (!e.inReach) {
    const t = foodAssessmentTravel(c, o);
    travel = {
      distanceToReach: gap(a, o),
      navigate: t.verified
        ? { distance: t.distance, rounds: t.rounds, energy: t.energy }
        : null,
      note: `${t.note}; not performed: travel is a separate navigate`,
    };
    failed.push(
      `out of reach: ${String(e.distanceToReach)} to the reachable boundary${t.verified ? ` (navigate ${String(t.rounds)} round(s), ${String(t.energy)} energy)` : `; ${t.note}`}`,
    );
  }
  if (!failed.length) {
    const run = foodAssessmentRehearse(w, a, a.position, [
      () => ({
        ability: 'gather',
        handler: 'forest.gather',
        args: { target: o.id, quantity: P.unit },
      }),
    ]);
    if (!run.passed) failed.push(run.failure ?? 'the harvest transfer fails');
  }
  if (failed.length)
    return no(failed, { plantEntry: e, ...(travel ? { travel } : {}) });
  // Commit: the existing harvest transfer, once, for one whole unit.
  const source = w.objects.find((x) => x.id === o.id),
    gather = FOREST_BASE.handlers['forest.gather'];
  if (!source || !gather) return no(['the harvest transfer is not available']);
  const before = Number(source.data.stock),
    energy = v.energy;
  gather({
    world: w,
    actor: a,
    action: { interface: 'gather', args: { target: o.id, quantity: P.unit } },
    work: c.work,
    emit: c.emit,
  });
  const item = [...w.stacks]
      .reverse()
      .find((s) => s.owner === a.id && s.origin === o.id),
    r = w.resources.find((x) => x.id === l.resource),
    actionId = v7Id(w, 'tissue');
  a.extensionState[DETACHED] = v7Json(
    [
      ...stored(a, DETACHED),
      { item: item?.id ?? null, plant: o.id, tick: w.tick },
    ].slice(-P.list),
  );
  say(
    c,
    EVENTS.detached,
    `Detached 1 ${l.name} from ${o.id} (${String(before)} to ${String(Number(source.data.stock))}) as your item ${item?.id ?? 'unknown'}; ${two(energy - a.vitals.energy)} energy. Not eaten: eating is separate.`,
    {
      ...base(
        c,
        actionId,
        'extract',
        o.id,
        o.revision,
        tissue,
        P.unit,
        'detached',
      ),
      ledger: {
        before,
        after: Number(source.data.stock),
        resource: l.resource,
      },
      item: item
        ? {
            id: item.id,
            origin: item.origin,
            resource: item.resource,
            quantity: item.quantity,
            mass: round((r?.mass ?? 0) * P.unit),
            nutrition: r?.nutrition ?? null,
            toxicity: r?.toxicity ?? null,
            spoilage: r?.properties?.decay ?? null,
          }
        : null,
      paid: { energy: round(energy - a.vitals.energy), rounds: 1 },
      visual: visual('detached', true),
    },
    o.id,
  );
  return { complete: true, writes: [o.id] };
}

function eat(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c,
    id = text(c.action.args.item);
  const no = (why: string[]) => refuse(c, EVENTS.eatRefused, 'eat', why);
  const s = w.stacks.find(
    (x) => x.id === id && x.owner === a.id && !x.reservedFor,
  );
  if (!s)
    return no([`${id || 'item'} is not one of your own unreserved items`]);
  if (!stored(a, DETACHED).some((d) => d.item === s.id))
    return no([`${s.id} was not detached by this operation; use eat`]);
  if (s.quantity < P.unit)
    return no([`${s.id} holds less than one whole unit`]);
  const known = identity(a, s.resource);
  if (known.status !== 'identified-safe')
    return no([
      `your own record does not establish ${s.resource} as safe food`,
    ]);
  const handler = FOREST_BASE.handlers['forest.eat'];
  if (!handler) return no(['forest.eat is not available']);
  const pre = { ...a.vitals };
  handler({
    world: w,
    actor: a,
    action: { interface: 'eat', args: { target: s.id, quantity: P.unit } },
    work: c.work,
    emit: c.emit,
  });
  const post = { ...a.vitals },
    actionId = v7Id(w, 'tissue');
  say(
    c,
    EVENTS.consumed,
    `Ate 1 ${s.resource} from ${s.origin}: satiety ${two(pre.satiety)} to ${two(post.satiety)}, health ${two(pre.health)} to ${two(post.health)}. No healing beyond the food's own effect.`,
    {
      ...base(
        c,
        actionId,
        'eat',
        s.origin,
        null,
        s.resource,
        P.unit,
        'consumed',
      ),
      item: s.id,
      measured: { pre, post },
      paid: { energy: round(pre.energy - post.energy), rounds: 1 },
      visual: visual('consumed', true),
    },
    s.id,
  );
  return { complete: true, writes: [s.id] };
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode),
    type =
      mode === 'extract'
        ? EVENTS.refused
        : mode === 'eat'
          ? EVENTS.eatRefused
          : EVENTS.inspectRefused;
  if (c.actor.vitals.health <= 0)
    return refuse(c, type, mode, ['you are not alive']);
  if (mode === 'inspect') return inspect(c);
  if (mode === 'extract') return extract(c);
  if (mode === 'eat') return eat(c);
  return refuse(c, EVENTS.inspectRefused, mode, [
    `mode is one of ${MODES.join(', ')}`,
  ]);
}

export const LONG_EX27_PLANT_TISSUE: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Inspect plants in sight for represented tissue ledgers, detach one whole unit of a represented edible non-fruit tissue through the existing harvest transfer, and eat such an item through the existing eat. Berry plants carry only fruit stock: no other tissue is represented on them.',
  reuse: {
    experiment: `${FOOD_ASSESSMENT_REVISION} (its side-effect-free handler preview and navigate travel preview); gather (base:gather:1, forest.gather, foundation-forest@1: the real harvest transfer, 2 energy a unit); eat (base:eat:1, forest.eat, foundation-forest@1: owned target, real nutrition and toxicity); probe (open.probe) observe mode is not run: it needs reach and inspect works from sight`,
    source:
      'long-ex27-food-assessment.ts (foodAssessmentRehearse, foodAssessmentTravel: pure exports, package unchanged); forest-foundation.ts (FOREST_BASE handlers forest.gather and forest.eat); continuous-observation.ts (v7Observe); continuous-geometry.ts (v7Reach, v7ShapeDistance); long-ex27-cold-response-physics.ts (COLD_RESPONSE); forest-climate.ts (forestEvent); continuous-data.ts (v7Id, v7Json, v7Signature)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability or mastery is inherited. New: the tissue ledger inspection, repeat check, extraction gates and events. No hook, process or reward.',
  },
  abilities: [
    {
      id: ID,
      name: 'Inspect and acquire represented plant tissue',
      function:
        'Find whether a plant in sight carries a represented edible non-fruit tissue (root, tuber, stem, leaf or bark), detach one whole unit only if it is identified, safe by your own record and within reach, and eat such an item. Each plant carries one harvest ledger; berry plants carry only fruit, so no other tissue is represented on them.',
      equivalence: 'food:plant-tissue:inspect-detach:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          plant: { type: 'string', maxLength: 200 },
          tissue: { type: 'string', enum: ['any', ...KINDS] },
          quantity: { type: 'integer', minimum: 1, maximum: 1 },
          revision: { type: 'string', maxLength: 100 },
          item: { type: 'string', maxLength: 200 },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 1,
      costs:
        'Study 1 round, no energy. inspect: 1 round, 0.2 energy, stationary; health 20+, 10 energy kept; allowed below body 7. A repeat on unchanged plants, revisions and evidence is refused free. extract (plant, tissue, quantity 1, optional revision): the harvest transfer of gather, 1 round and 2 energy; health 20+, body 7+, 10 energy kept, within reach, no tools. eat (item you detached): eat, 1 round. Failed checks cost nothing; no refunds.',
      effects:
        'inspect: a dated report of each plant in sight: its ledger (resource, stock, capacity, stage, soil), each tissue as not represented, observed empty, unidentified, out of reach or available, your own eating records and root plants in your records as dated leads. extract: the ledger loses 1 unit and you own it with its origin. Out of reach: distance and navigate cost, no travel. Never creates food or takes fruit for another tissue; no reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      practiceEvidence: EVENTS.inspected,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Each mode is one atomic round: every check runs first and a failure costs nothing; after commitment the debit and transfer stand, with no refund or duplication. A new request is a fresh checked invocation. Nothing runs on its own; hunger and cold continue.',
      },
    },
  ],
  handlers: { [HANDLER]: execute },
  processes: {},
  resources: [],
  satisfaction: [],
  visualComponents: [],
  events: Object.values(EVENTS),
};

export { ID as PLANT_TISSUE_ID, REVISION as PLANT_TISSUE_REVISION };
