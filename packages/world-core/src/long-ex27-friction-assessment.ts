import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Knowledge,
  V7Package,
  V7Point,
  V7Resource,
  V7Stack,
  V7World,
} from './continuous-types.js';
import { v7ObjectSchema } from './continuous-base.js';
import { v7Json, v7RoundNumber, v7Signature } from './continuous-data.js';
import { v7Distance, v7Interior, v7Visible } from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';
import { forestClimate, forestEvent } from './forest-climate.js';
import { forestResolveReference } from './forest-references.js';
import { openRemember } from './open-foundation.js';
import {
  collectiveJobs,
  workCreate,
  workFind,
  workPay,
  workStop,
} from './collective-work.js';
import type { CollectiveWork } from './collective-work.js';
import { BURN } from './long-thermal-physics.js';
import {
  SMALL_FIRE_COVERS,
  SMALL_FIRE_COVER_MASS,
  smallFireOf,
} from './long-ex21-small-combustion-physics.js';
import { EXERTION } from './long-ex27-exertion-physics.js';
import {
  WARMING,
  WARMING_MATERIALS,
  isWarmingFire,
  warmingStage,
  warmingStaged,
} from './long-ex27-fire-physics.js';
import {
  warmingMassOf,
  warmingPeopleWithin,
  warmingSiteProblems,
  warmingUnits,
  warmingUnsuitable,
} from './long-ex27-fire.js';

/** ex27: assess friction-ignition feasibility. A general, evidence-only operation: it reads the
 * person's own body, own items, what is in sight now, dated remembered sightings, named
 * measurement records and a named candidate site in sight, and reports, for each requirement of
 * an ember made by hand friction, what is evidenced, what is unknown and what is missing. It
 * gathers, shapes, rubs, dries, ignites and warms nothing. Material definitions here represent
 * mass, water share, fuel value, hardness and flexibility; friction and thermal coefficients,
 * piece dimensions and geometry, hot-particle and ember behaviour are not represented, so this
 * release never reports a verified feasible route. */

export const FRICTION_ASSESSMENT_ID = 'assess-friction-ignition';
const ID = FRICTION_ASSESSMENT_ID;
const REVISION = `${ID}@1`;
const HANDLER = `long.${ID}`;
const MODES = ['assess', 'reassess', 'cancel'] as const;
/** The person's own dated reports (newest last) and the record of the current or last action. */
export const FRICTION_ASSESSMENT_REPORTS = `long:${ID}:reports`;
export const FRICTION_ASSESSMENT_STATE = `long:work:${ID}`;
const KNOWLEDGE = `${ID}:report`;

export const FRICTION_ASSESSMENT = {
  version: 1,
  /** World Agent specification: one round and 0.2 energy per completed assessment, keeping 10. */
  observe: 0.2,
  reserve: 10,
  /** Below this health a body has collapsed (tend-small-warming-fire@1). */
  collapse: WARMING.collapse,
  /** controlled-exertion@1: effort is refused below this body temperature. */
  cold: EXERTION.cold,
  /** Other people within this distance of a candidate site (the 2 m heat zone). */
  hazard: WARMING.hazard,
  /** Reports kept on the person; items, sightings and records listed per report. */
  keep: 6,
  list: 8,
} as const;
const P = FRICTION_ASSESSMENT;

export const FRICTION_ASSESSMENT_EVENTS = {
  started: 'friction-assessment-started',
  completed: 'friction-assessment-completed',
  refused: 'friction-assessment-refused',
  cancelled: 'friction-assessment-cancelled',
} as const;
const EVENTS = FRICTION_ASSESSMENT_EVENTS;

export const FRICTION_ASSESSMENT_STATUS = [
  'verified-feasible',
  'verified-infeasible-under-stated-conditions',
  'unresolved',
] as const;
type Status = (typeof FRICTION_ASSESSMENT_STATUS)[number];
type Need = 'evidence' | 'unknown' | 'missing' | 'blocked';

/** The requirements every report covers, in order. */
const REQUIREMENTS = [
  'availability',
  'moisture',
  'combustibility',
  'dimensions',
  'geometry',
  'frictionThermal',
  'hotParticles',
  'ember',
  'tinder',
  'spindleHearth',
  'outdoorBed',
  'suppression',
  'body',
] as const;
type Requirement = (typeof REQUIREMENTS)[number];

/** Material classes by the existing fire rules: fine tinder, piece wood and smothering cover. */
const TINDER = Object.entries(WARMING_MATERIALS)
  .filter(([, m]) => m.tinder)
  .map(([k]) => k);
const WOOD = Object.entries(WARMING_MATERIALS)
  .filter(([, m]) => !m.tinder)
  .map(([k]) => k);
const COVER: readonly string[] = SMALL_FIRE_COVERS;
const INPUTS = new Set([...TINDER, ...WOOD, ...COVER]);

/** What no material here represents, so no assessment can turn it into evidence. */
const NOT_REPRESENTED = {
  dimensions:
    'piece length and thickness: items carry mass only, no dimensions',
  geometry:
    'straightness, a flat face and a socket or notch: not represented, and no shaping operation exists here',
  frictionThermal:
    'friction coefficient, thermal conductivity and heat capacity: not represented for any material',
  hotParticles:
    'whether rubbing sheds hot wear dust and keeps it together: not represented for any material',
  ember:
    'whether that dust holds a smouldering ember: no per-material ember model; none has been made or seen',
  tinder:
    'whether tinder takes an ember from friction dust: not represented (the bed rule covers flame transfer only)',
} as const;
/** Missing operations a later friction trial needs; kept for the development record. */
const TRIAL_GAPS =
  'no friction preparation or trial operation exists here: shaping a spindle and hearth into identified pieces, chips and dust, paid rubbing with a heat, wear and moisture ledger, an ember of actual dust, and passing it into a tend-small-warming-fire bed are not implemented';

interface Fields {
  report?: string | null;
  stopReason?: string | null;
}
type Job = CollectiveWork & Fields;

interface Candidate extends V7Data {
  ref: string;
  kind: string;
  resource: string;
  observedAt: number;
  age: number;
}
interface Inputs {
  here: ReturnType<typeof forestClimate>;
  enclosure: string | null;
  owned: V7Stack[];
  inSight: { id: string; resource: string; stock: number | null; o: V7Data }[];
  remembered: Candidate[];
  item: V7Stack | null;
  source: string | null;
  site: V7Point | null;
  record: V7Knowledge | null;
}

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const fixed = (x: number) => x.toFixed(3);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const jobs = (w: V7World) => collectiveJobs(w, ID) as Job[];
const material = (w: V7World, id: string): V7Resource | undefined =>
  w.resources.find((r) => r.id === id);
const enclosureAt = (w: V7World, p: V7Point) =>
  w.objects.find((o) => v7Interior(p, o.spatial));
function reports(a: V7Actor): V7Data[] {
  const raw = a.extensionState[FRICTION_ASSESSMENT_REPORTS];
  return Array.isArray(raw) ? (raw as V7Data[]) : [];
}
class Refusal extends Error {}

interface Properties {
  unitKg: number;
  waterShare: number;
  fuel: number;
  hardness: number;
  flexibility: number;
}
/** One owned or in-sight candidate with its represented properties. */
interface Row extends Properties {
  ref: string;
  kind: 'owned' | 'in sight';
  resource: string;
  amount: number | null;
  use: string;
}

/** The represented properties of one unit of an item or a material, as evidence. */
function properties(w: V7World, resource: string, s?: V7Stack): Properties {
  const r = material(w, resource),
    p = r?.properties,
    unit = s?.physical,
    mass = unit?.unitMass ?? r?.mass ?? 0;
  return {
    unitKg: round(mass),
    waterShare: round(
      unit && unit.unitMass > 0
        ? unit.unitWater / unit.unitMass
        : (p?.moisture ?? 0),
    ),
    fuel: p?.fuel ?? 0,
    hardness: p?.hardness ?? 0,
    flexibility: p?.flexibility ?? 0,
  };
}
const kindOf = (resource: string) =>
  TINDER.includes(resource)
    ? 'tinder'
    : WOOD.includes(resource)
      ? 'piece wood'
      : COVER.includes(resource)
        ? 'cover'
        : 'other';

/** Every check that does not depend on paying, before any cost; throws a Refusal. */
function inputs(c: V7ActionContext): Inputs {
  const { world: w, actor: a, action } = c;
  if (a.vitals.health <= 0) throw new Refusal('you are not alive');
  if (a.vitals.health < P.collapse)
    throw new Refusal(
      `your health ${shown(a.vitals.health)} is below 20: the body has collapsed`,
    );
  const resolve = (
    value: string,
    scope: 'optional-owned' | 'optional-exact-visible',
  ) => {
    try {
      return forestResolveReference(w, a, value, scope);
    } catch (error) {
      throw new Refusal(
        `${value} is ${scope === 'optional-owned' ? 'not one of your own unreserved items' : 'not a source or item you see now'} (${error instanceof Error ? error.message : 'invalid'})`,
      );
    }
  };
  const itemId = text(action.args.item),
    sourceId = text(action.args.source),
    recordKey = text(action.args.record);
  const itemRef = itemId ? resolve(itemId, 'optional-owned') : null;
  const item = itemRef
    ? (w.stacks.find((s) => s.id === itemRef) ?? null)
    : null;
  if (itemRef && !item)
    throw new Refusal(`${itemId} is not one of your own unreserved items`);
  if (item && (item.owner !== a.id || item.reservedFor))
    throw new Refusal(`${itemId} is not one of your own unreserved items`);
  const source = sourceId ? resolve(sourceId, 'optional-exact-visible') : null;
  let site: V7Point | null = null;
  const { x, y } = action.args;
  if (x !== undefined || y !== undefined) {
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    )
      throw new Refusal('a candidate site needs both x and y as numbers');
    site = { x, y };
    if (
      v7Distance(a.position, site) > w.config.vision ||
      !v7Visible(w, a.position, site)
    )
      throw new Refusal(
        `the site (${shown(x)}, ${shown(y)}) is not in your sight (within ${String(w.config.vision)} m and unobstructed)`,
      );
  }
  const record = recordKey ? (a.memory.knowledge?.[recordKey] ?? null) : null;
  if (recordKey && !record)
    throw new Refusal(`${recordKey} is not a record in your own memory`);
  const o = v7Observe(w, a.id),
    shelter = enclosureAt(w, a.position);
  const inSight = [
    ...o.objects
      .filter(
        (ob) =>
          typeof ob.data.resource === 'string' && INPUTS.has(ob.data.resource),
      )
      .map((ob) => ({
        id: ob.id,
        resource: text(ob.data.resource),
        stock: typeof ob.data.stock === 'number' ? ob.data.stock : null,
        o: {
          distance: round(v7Distance(a.position, ob.spatial)),
          revision: ob.revision,
        },
      })),
    ...o.stacks
      .filter((s) => s.owner === null && INPUTS.has(s.resource))
      .map((s) => ({
        id: s.id,
        resource: s.resource,
        stock: s.quantity,
        o: {
          distance: round(v7Distance(a.position, s.position)),
          revision: 'loose item',
        },
      })),
  ].slice(0, P.list);
  const seen = new Set(inSight.map((s) => s.id));
  const remembered = a.memory.objects
    .filter(
      (m) =>
        !seen.has(m.object.id) &&
        typeof m.object.data.resource === 'string' &&
        INPUTS.has(m.object.data.resource),
    )
    .slice(-P.list)
    .map((m): Candidate => ({
      ref: m.object.id,
      kind: 'remembered',
      resource: text(m.object.data.resource),
      observedAt: m.seenAt,
      age: w.tick - m.seenAt,
      x: m.object.spatial.x,
      y: m.object.spatial.y,
      revision: m.object.revision,
      status: 'dated sighting: current stock and properties unverified',
    }));
  return {
    here: forestClimate(w, a.position),
    enclosure: shelter?.id ?? null,
    owned: w.stacks
      .filter((s) => s.owner === a.id && !s.reservedFor && s.quantity > 0)
      .slice(0, P.list),
    inSight,
    remembered,
    item,
    source,
    site,
    record,
  };
}

/** The report: evidence kept apart from unknowns and missing requirements, and its status. */
function evaluate(w: V7World, a: V7Actor, x: Inputs) {
  const evidence: string[] = [],
    unknown: string[] = [],
    missing: string[] = [],
    needs = Object.fromEntries(
      REQUIREMENTS.map((r) => [r, 'evidence']),
    ) as Record<Requirement, Need>;
  const mark = (r: Requirement, n: Need) => {
    const rank = { evidence: 0, unknown: 1, missing: 2, blocked: 3 };
    if (rank[n] > rank[needs[r]]) needs[r] = n;
  };
  const owned = x.owned.map((s): Row => ({
    ref: s.id,
    kind: 'owned',
    resource: s.resource,
    amount: s.quantity,
    use: kindOf(s.resource),
    ...properties(w, s.resource, s),
  }));
  const sight = x.inSight.map((s): Row => ({
    ref: s.id,
    kind: 'in sight',
    resource: s.resource,
    amount: s.stock,
    use: kindOf(s.resource),
    ...properties(w, s.resource),
  }));
  const current = [...owned, ...sight];
  // Availability: what is owned or seen now is evidence; a remembered sighting is a dated lead.
  if (!x.owned.length)
    missing.push('your inventory is empty: no candidate material is owned');
  for (const m of current)
    evidence.push(
      `${m.ref} (${m.resource}, ${m.kind}): ${m.kind === 'owned' ? 'quantity' : 'stock'} ${String(m.amount ?? 'not shown')} now`,
    );
  for (const m of x.remembered) {
    const what = `current stock${TINDER.includes(m.resource) ? ' and tinder suitability' : ''}`;
    unknown.push(
      `${m.ref} (${m.resource}) seen at round ${String(m.observedAt)} (${String(m.age)} rounds ago) at (${shown(Number(m.x))}, ${shown(Number(m.y))}): its ${what} unverified; a dated lead, not current availability`,
    );
    missing.push(
      `verified ${what} of ${m.ref}, seen at round ${String(m.observedAt)} (travel and gathering are separate actions)`,
    );
  }
  if (!current.length) mark('availability', 'missing');
  else if (x.remembered.length) mark('availability', 'unknown');
  // Represented material properties: evidence only for what is owned or in sight now.
  for (const m of current)
    if (m.use !== 'cover' && m.use !== 'other')
      evidence.push(
        `${m.ref} (${m.resource}): water share ${String(m.waterShare)} (fire rules light fuel at ${String(BURN.moisture)} or less), fuel value ${String(m.fuel)}, ${String(m.unitKg)} kg a unit, hardness ${String(m.hardness)}, flexibility ${String(m.flexibility)}`,
      );
  const relevant = current.filter(
    (m) => m.use === 'tinder' || m.use === 'piece wood',
  );
  if (!relevant.length) {
    unknown.push(
      'moisture, fuel value, mass, hardness and flexibility of any candidate: none is owned or in sight',
    );
    for (const r of [
      'moisture',
      'combustibility',
      'dimensions',
      'geometry',
    ] as const)
      mark(r, 'unknown');
  }
  for (const r of [
    'dimensions',
    'geometry',
    'frictionThermal',
    'hotParticles',
    'ember',
  ] as const) {
    unknown.push(NOT_REPRESENTED[r]);
    mark(r, 'unknown');
  }
  // Tinder: the bed rule of tend-small-warming-fire for flame transfer; ember uptake unknown.
  const tinder = owned.filter(
    (m) =>
      !warmingUnsuitable(
        w,
        x.owned.find((s) => s.id === m.ref) as V7Stack,
        'tinder',
      ),
  );
  for (const m of tinder)
    evidence.push(
      `${m.ref} (${m.resource}) is fine tinder by the bed rule of tend-small-warming-fire`,
    );
  unknown.push(NOT_REPRESENTED.tinder);
  mark('tinder', 'unknown');
  if (!tinder.length) {
    missing.push('no owned tinder (dry-grass, bark, moss or reed)');
    mark('tinder', 'missing');
  }
  // Spindle and hearth: two owned rigid wood pieces whose friction properties are established.
  const wood = owned.filter((m) => m.use === 'piece wood');
  for (const m of wood)
    evidence.push(
      `${m.ref} (${m.resource}) is owned piece wood; its friction properties are unknown`,
    );
  missing.push(
    wood.length
      ? 'established spindle and hearth properties: dimensions, geometry, friction and ember behaviour are unknown'
      : 'no owned spindle or hearth material (branch, birch, oak or willow), and their properties are not established',
  );
  mark('spindleHearth', 'missing');
  // A safe outdoor bed: the person's own prepared bed of tend-small-warming-fire, in sight.
  const beds = w.objects.filter(
    (o) =>
      isWarmingFire(o) &&
      smallFireOf(o).builder === a.id &&
      v7Observe(w, a.id).objects.some((s) => s.id === o.id),
  );
  const ready = beds.find(
    (o) =>
      warmingStage(o, w.tick) === 'prepared-unlit' &&
      warmingUnits(smallFireOf(o), true) + 1e-9 >= BURN.tinder &&
      warmingUnits(smallFireOf(o), false) + 1e-9 >= BURN.kindling &&
      !warmingSiteProblems(w, o.spatial, o.id).length,
  );
  if (ready)
    evidence.push(
      `${ready.id}: your prepared unlit outdoor bed with tinder and fuel laid`,
    );
  else {
    missing.push(
      'no prepared outdoor bed of your own with 0.5 tinder and 0.5 fuel units (tend-small-warming-fire, learned separately)',
    );
    mark('outdoorBed', 'missing');
  }
  if (x.here.indoor)
    evidence.push(
      `you are inside ${x.enclosure ?? 'an enclosure'}: not an outdoor site; its insulation is not a fire source`,
    );
  if (x.site) {
    const problems = [
      ...warmingSiteProblems(w, x.site, null),
      ...warmingPeopleWithin(w, a, x.site, P.hazard).map(
        (p) => `${p.name} within 2 m`,
      ),
    ];
    if (problems.length) {
      missing.push(
        `a clear outdoor site: (${shown(x.site.x)}, ${shown(x.site.y)}) has ${problems.join('; ')}`,
      );
      mark('outdoorBed', 'missing');
    } else
      evidence.push(
        `site (${shown(x.site.x)}, ${shown(x.site.y)}) passes the bed site checks now; nothing is prepared there`,
      );
  }
  // Suppression: 2.01 kg of sand or clay owned or set aside at the ready bed.
  const cover = round(
    x.owned
      .filter((s) => COVER.includes(s.resource))
      .reduce(
        (n, s) => n + s.quantity * properties(w, s.resource, s).unitKg,
        0,
      ) + (ready ? warmingMassOf(w, warmingStaged(w, ready)) : 0),
  );
  if (cover + 1e-9 >= SMALL_FIRE_COVER_MASS)
    evidence.push(`${String(cover)} kg of sand or clay for smothering`);
  else {
    missing.push(
      `${SMALL_FIRE_COVER_MASS.toFixed(2)} kg of sand or clay for smothering: you have ${String(cover)} kg`,
    );
    mark('suppression', 'missing');
  }
  // The body: evidence always; a later physical trial is blocked below 7, not this assessment.
  const v = a.vitals;
  evidence.push(
    `your body ${fixed(v.temperature)}, health ${v.health.toFixed(2)}, energy ${v.energy.toFixed(2)}`,
  );
  if (v.temperature < P.cold) {
    missing.push(
      `a body of 7 or more for any physical trial or preparation: yours is ${fixed(v.temperature)}, and effort is refused below 7 (controlled-exertion); this assessment is not effort`,
    );
    mark('body', 'blocked');
  }
  missing.push(TRIAL_GAPS);
  if (x.record)
    evidence.push(
      `record ${x.record.key} (${x.record.subject}, ${x.record.property}, round ${String(x.record.tick)}, ${String(w.tick - x.record.tick)} rounds ago, ${x.record.verified ? 'verified' : 'unverified'}): ${JSON.stringify(x.record.value)}`,
    );
  // Status: infeasible only when every named material is represented as noncombustible.
  const named = [
    x.item?.resource,
    x.source
      ? (x.inSight.find((s) => s.id === x.source)?.resource ??
        w.stacks.find((s) => s.id === x.source)?.resource)
      : undefined,
  ].filter((r): r is string => !!r);
  const dead =
    named.length > 0 &&
    named.every(
      (r) => !COVER.includes(r) && (material(w, r)?.properties?.fuel ?? 0) <= 0,
    );
  const status: Status = dead
    ? 'verified-infeasible-under-stated-conditions'
    : Object.values(needs).every((n) => n === 'evidence') && !missing.length
      ? 'verified-feasible'
      : 'unresolved';
  if (dead)
    evidence.push(
      `${named.join(' and ')}: represented fuel value 0, so no ember of their dust can form (under the stated materials only)`,
    );
  return { status, evidence, unknown, missing, needs, owned, sight };
}

function event(
  w: V7World,
  a: V7Actor,
  type: string,
  description: string,
  data: V7Data,
  target: string | null,
): void {
  forestEvent(w, type, description, a.position, a.id, data, target);
  const e = w.events.at(-1);
  if (e?.type === type) e.interface = ID;
}
/** Event metadata: who, which action and round, the evidence named and the visual description. */
function meta(
  w: V7World,
  a: V7Actor,
  actionId: string | null,
  mode: string,
  status: Status | 'refused' | 'cancelled',
  refs: string[],
  ages: number[],
  flags: V7Data,
): V7Data {
  return {
    operation: ID,
    actor: a.id,
    actionId,
    round: w.tick,
    mode,
    evidenceRefs: refs,
    status,
    reward: 'none',
    visual: {
      component: 'assessment',
      method: 'friction',
      phase: 'evidence-review',
      targets: refs,
      evidenceAge: {
        newest: ages.length ? Math.min(...ages) : 0,
        oldest: ages.length ? Math.max(...ages) : 0,
      },
      missing: flags,
    },
  };
}

function refuse(
  c: V7ActionContext,
  mode: string,
  why: string,
): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const refs = ['item', 'source', 'record']
    .map((k) => text(action.args[k]))
    .filter(Boolean);
  event(
    w,
    a,
    EVENTS.refused,
    `Assessment refused before any cost: ${why}. Nothing was spent and no report was made.`,
    { ...meta(w, a, null, mode, 'refused', refs, [], {}), reason: why },
    a.id,
  );
  return { complete: true, writes: [] };
}

/** One paid assessment, or the completion of an interrupted paid one without a second charge. */
function assess(
  c: V7ActionContext,
  mode: 'assess' | 'reassess',
): V7HandlerResult {
  const { world: w, actor: a } = c;
  const existing = workFind(c) as Job | undefined;
  if (existing && open(existing) && existing.completedWork < 1)
    return refuse(
      c,
      mode,
      `your assessment ${existing.id} is open and unpaid: cancel it first (free)`,
    );
  let x: Inputs;
  try {
    x = inputs(c);
  } catch (error) {
    if (error instanceof Refusal) return refuse(c, mode, error.message);
    throw error;
  }
  const previous = reports(a).at(-1),
    resumed = !!existing && open(existing);
  if (mode === 'assess' && previous && !resumed)
    return refuse(
      c,
      mode,
      `you already hold report ${text(previous.report)} of round ${String(Number(previous.observedAt))}: reassess makes a new paid observation`,
    );
  if (mode === 'reassess' && !previous && !resumed)
    return refuse(c, mode, 'you hold no report to reassess: assess first');
  if (!resumed && a.vitals.energy + 1e-8 < P.observe + P.reserve)
    return refuse(
      c,
      mode,
      `energy ${shown(a.vitals.energy)} is below 10.2: an assessment costs 0.2 and keeps 10`,
    );
  const j = existing && resumed ? existing : (workCreate(c, mode, 1) as Job);
  const r = evaluate(w, a, x);
  const refs = [
    ...r.owned.map((m) => m.ref),
    ...r.sight.map((m) => m.ref),
    ...x.remembered.map((m) => m.ref),
    ...(x.record ? [x.record.key] : []),
  ];
  const ages = [
    ...(r.owned.length || r.sight.length ? [0] : []),
    ...x.remembered.map((m) => m.age),
    ...(x.record ? [w.tick - x.record.tick] : []),
  ];
  const flags = {
    inventory: !x.owned.length,
    tinder: r.needs.tinder === 'missing',
    spindleHearth: r.needs.spindleHearth === 'missing',
    outdoorBed: r.needs.outdoorBed === 'missing',
    suppression: r.needs.suppression === 'missing',
    bodyCold: a.vitals.temperature < P.cold,
    remembered: x.remembered.length > 0,
    frictionModel: true,
  };
  if (!resumed)
    event(
      w,
      a,
      EVENTS.started,
      `Assessment of friction ignition started (${mode}): reviewing your body, items, sightings and records.`,
      meta(w, a, j.id, mode, r.status, refs, ages, flags),
      j.id,
    );
  if (!resumed) {
    if (!workPay(c, j, P.observe))
      throw new Error('Energy changed before the assessment.');
    a.vitals.energy = round(a.vitals.energy);
    j.paidEnergy = round(j.paidEnergy);
  } else {
    // An interrupted round already paid: complete its report now, never charging again.
    j.remainingWork = 0;
  }
  // Repeated equivalent assessments of unchanged evidence add no information.
  const sources = [
    ...x.owned.map((s) => ({
      id: s.id,
      kind: 'owned',
      revision: `quantity ${String(s.quantity)}`,
    })),
    ...x.inSight.map((s) => ({
      id: s.id,
      kind: 'in sight',
      revision: `${text(s.o.revision)}; stock ${String(s.stock)}`,
    })),
    ...x.remembered.map((m) => ({
      id: m.ref,
      kind: 'remembered',
      revision: `${text(m.revision)}; seen ${String(m.observedAt)}`,
    })),
  ];
  const signature = v7Signature({
    status: r.status,
    needs: r.needs,
    sources,
    record: x.record ? [x.record.key, x.record.tick] : null,
    site: x.site,
    cold: flags.bodyCold,
    enclosure: x.here.indoor ? x.enclosure : null,
  });
  const repeat = reports(a)
    .filter((p) => p.signature === signature && p.repeats === null)
    .at(-1);
  const report: V7Data = {
    report: j.id,
    actor: a.id,
    mode,
    observedAt: w.tick,
    status: r.status,
    requirements: r.needs,
    evidence: r.evidence,
    unknown: r.unknown,
    missing: r.missing,
    sources,
    measurements: x.record
      ? [
          {
            key: x.record.key,
            tick: x.record.tick,
            method: x.record.method,
            condition: x.record.condition,
            verified: x.record.verified,
            evidence: x.record.evidence,
          },
        ]
      : [],
    site: x.site ? { ...x.site } : null,
    paid: {
      energy: P.observe,
      rounds: 1,
      completion: resumed
        ? 'completed after interruption, not charged again'
        : 'completed',
    },
    signature,
    repeats: repeat ? text(repeat.report) : null,
    newInformation: !repeat,
  };
  a.extensionState[FRICTION_ASSESSMENT_REPORTS] = v7Json(
    [...reports(a), report].slice(-P.keep),
  );
  j.status = 'completed';
  j.remainingWork = 0;
  j.report = j.id;
  j.stopReason = null;
  a.extensionState[FRICTION_ASSESSMENT_STATE] = {
    operation: ID,
    actionId: j.id,
    actor: a.id,
    mode,
    status: j.status,
    paidEnergy: j.paidEnergy,
    report: j.id,
  };
  if (!repeat)
    openRemember(c, {
      key: KNOWLEDGE,
      subject: ID,
      property: 'friction ignition requirements',
      value: v7Json({
        report: j.id,
        status: r.status,
        requirements: r.needs,
        missing: r.missing,
        sources: sources.map((s) => s.id),
      }),
      method:
        'own body, own items, what is in sight now, dated sightings and named records; nothing gathered, shaped, rubbed or lit',
      condition: `${x.here.indoor ? 'enclosed' : 'outdoor'}, round ${String(w.tick)}`,
      verified: false,
    });
  event(
    w,
    a,
    EVENTS.completed,
    `Assessed friction ignition (${resumed ? 'no further charge' : '0.2 energy'}): ${r.status}${repeat ? `; evidence unchanged since report ${text(repeat.report)}, no new information` : ''}. Missing: ${r.missing.join('; ')}. Unknown: ${String(r.unknown.length)} properties. Nothing is gathered, shaped, rubbed, dried, lit or warmed.${a.vitals.temperature < P.cold ? ' Your body is below 7: cold damage continues.' : ''}`,
    {
      ...meta(w, a, j.id, mode, r.status, refs, ages, flags),
      report: v7Json(report),
      energy: resumed ? 0 : P.observe,
    },
    j.id,
  );
  return { complete: true, writes: [j.id] };
}

/** Ends an open assessment once: free, nothing reserved, so nothing to return; nothing refunded. */
function settle(w: V7World, a: V7Actor, j: Job, reason: string, cause: string) {
  j.x = a.position.x;
  j.y = a.position.y;
  workStop(w, a, j, reason, false);
  j.stopReason = reason;
  a.extensionState[FRICTION_ASSESSMENT_STATE] = {
    operation: ID,
    actionId: j.id,
    actor: a.id,
    mode: j.mode,
    status: j.status,
    paidEnergy: j.paidEnergy,
    report: j.report ?? null,
    stopReason: reason,
  };
  event(
    w,
    a,
    EVENTS.cancelled,
    `Assessment ${j.id} ended: ${reason}. ${j.paidEnergy > 0 ? `The ${shown(j.paidEnergy)} energy already paid is not refunded` : 'Nothing was spent'}; nothing was reserved, so nothing is returned; earlier reports stay as they were.`,
    {
      ...meta(w, a, j.id, j.mode, 'cancelled', [], [], {}),
      cause,
      paidEnergy: j.paidEnergy,
    },
    j.id,
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = text(c.action.args.mode);
  if (mode === 'assess' || mode === 'reassess') return assess(c, mode);
  if (mode !== 'cancel')
    return refuse(c, mode, `mode is one of ${MODES.join(', ')}`);
  const j = workFind(c) as Job | undefined;
  if (!j || !open(j))
    return refuse(
      c,
      mode,
      'no open assessment of yours to cancel: an assessment completes in its own round',
    );
  settle(c.world, c.actor, j, 'cancelled by you', 'cancel');
  return { complete: true, writes: [j.id] };
}

export const LONG_EX27_FRICTION_ASSESSMENT: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Assess friction-ignition feasibility from evidence only: your body, own items, what you see now, dated sightings, a named record and a candidate site in sight. Reports evidence apart from unknowns and missing requirements; gathers, shapes, rubs, dries, lights and warms nothing. Friction, thermal, dimension and ember properties are not represented here, so no feasible route is reported.',
  reuse: {
    experiment:
      'base:request:1/request (this development); base:navigate:1/navigate (travel, separate); base:gather:1/gather, revision foundation-forest@1, handler forest.gather (collection, separate); tend-small-warming-fire@1 (bed site checks, bed readiness, tinder and cover rules, heat zone, called unchanged); controlled-exertion@1 (effort refused below 7, reported as a trial blocker); percussion-fire-start@1 (assessment layout: own items, in-sight and dated sightings, missing list); probe (0.2 observation effort)',
    source:
      'long-ex27-fire.ts (warmingSiteProblems, warmingPeopleWithin, warmingUnsuitable, warmingMassOf, warmingUnits); long-ex27-fire-physics.ts (WARMING, WARMING_MATERIALS, isWarmingFire, warmingStage, warmingStaged); long-ex21-small-combustion-physics.ts (SMALL_FIRE_COVERS, SMALL_FIRE_COVER_MASS, smallFireOf); long-ex27-exertion-physics.ts (EXERTION.cold); long-thermal-physics.ts (BURN); forest-references.ts (forestResolveReference); continuous-observation.ts (v7Observe); collective-work.ts (workCreate, workPay, workFind, workStop, collectiveJobs); continuous-base.ts (v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Distance, v7Visible, v7Interior)',
    description:
      'Implementation reuse only; every existing package is unchanged and no ability, item or mastery is granted. Friction heating exists in other runs (ex17 hand drill, small-combustion-source@1, friction-heating-trial@1, local-fire@1) with declared generic constants; none is installed here and none is offered: no per-material friction, thermal, dimension or ember property exists and no trial is integrated with tend-small-warming-fire beds.',
  },
  abilities: [
    {
      id: ID,
      name: 'Assess friction ignition',
      function:
        'Assess whether a hand-friction ember is feasible from actual evidence: your body, own items, what you see now, dated sightings, a named record and a candidate outdoor site. Reports evidence, unknowns and missing requirements; makes nothing.',
      equivalence: 'heat:friction-ignition:evidence-assessment:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          item: { type: 'string' },
          source: { type: 'string' },
          record: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {},
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds, no energy. assess and reassess: 1 round and 0.2 energy, needing health 20+ and energy 10.2+ (10 kept); allowed below body 7 (not effort); cold, hunger and weather continue. assess makes your first report; reassess is a new paid observation. Optional: item (your own unreserved item), source (a source or item you see now), record (a key in your own records), x and y (a site in sight). An invalid or unseen reference, a dead or collapsed body or low energy is refused before any cost. cancel: free; ends an open assessment; paid energy is not refunded.',
      effects:
        'A dated report in your memory: actor, sources and revisions, record provenance, status (verified-feasible, verified-infeasible-under-stated-conditions or unresolved) and paid completion. Covers availability, moisture, fuel value, dimensions, geometry, friction and thermal properties, hot dust, ember, tinder, spindle and hearth, outdoor bed, 2.01 kg sand or clay, and the body (below 7 blocks any later trial). Owned or in-sight properties are evidence; remembered sightings stay dated leads; unrepresented properties are unknown, never failures. Unchanged evidence adds no information. Gathers, shapes, rubs, dries, lights and warms nothing; no reward.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The completed event never carries a qualified flag: assessing earns no milestone.
      practiceEvidence: EVENTS.completed,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'Atomic: started, paid and completed in its round. A round cut short leaves an open action: cancel ends it free; a new request completes a paid one without charging again; death ends it. Nothing is reserved.',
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
    for (const j of jobs(w).filter((j) => j.owner === a.id && open(j)))
      settle(w, a, j, 'ended by death', 'death');
  },
};
