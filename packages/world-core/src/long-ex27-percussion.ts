import type {
  V7ActionContext,
  V7Actor,
  V7Data,
  V7HandlerResult,
  V7Object,
  V7Package,
  V7Point,
  V7Resource,
  V7Stack,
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
  v7Interior,
  v7Reach,
  v7ShapeDistance,
  v7Visible,
} from './continuous-geometry.js';
import { forestClimate } from './forest-climate.js';
import { foodSetQuantity, foodTenths } from './forest-food-accounting.js';
import { openRemember } from './open-foundation.js';
import { ex19MaterialGround } from './long-ex19-material-contact.js';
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
import { BURN } from './long-thermal-physics.js';
import {
  SMALL_FIRE_COVERS,
  SMALL_FIRE_COVER_MASS,
  smallFireExposed,
  smallFireOf,
} from './long-ex21-small-combustion-physics.js';
import {
  WARMING_MATERIALS,
  isWarmingFire,
  warmingStage,
  warmingStaged,
} from './long-ex27-fire-physics.js';
import {
  warmingMassOf,
  warmingPeopleWithin,
  warmingRetreat,
  warmingSiteProblems,
  warmingUnits,
  warmingUnsuitable,
  warmingWeatherFailure,
} from './long-ex27-fire.js';
import {
  PERCUSSION as P,
  PERCUSSION_EVENTS as EVENTS,
  PERCUSSION_ID as ID,
  PERCUSSION_REVISION as REVISION,
  PERCUSSION_STATE,
  PERCUSSION_TESTS,
  percussionEvent,
  percussionStrikes,
  percussionUnit,
  percussionUnsupported,
  percussionWear,
} from './long-ex27-percussion-physics.js';
import type { PercussionTest } from './long-ex27-percussion-physics.js';

/** ex27: assess and start a fire by percussion. A general operation: assess reports the body, own
 * items, dated sightings and what is in sight against every requirement; test-pair strikes 0.1
 * samples of two own rigid pieces outdoors and returns them; ignite checks a verified pair, verified
 * tinder and the person's prepared outdoor bed. No material here has a represented mineral
 * composition, so no pair sheds oxidizing particles: tests report no sparks and ignite always
 * refuses after its checks, before any cost. */

const HANDLER = `long.${ID}`;
const MODES = ['assess', 'test-pair', 'ignite', 'resume', 'cancel'] as const;
/** Materials an assessment reports as possible inputs: pieces, tinder, fuel and cover. */
const INPUTS = new Set([
  'stone',
  'flint',
  ...SMALL_FIRE_COVERS,
  ...Object.keys(WARMING_MATERIALS),
]);
const UNAVAILABLE =
  'ignition is unavailable in this version: no material here has a represented siliceous or iron-sulfide composition, so no pair can pass test-pair';

interface PercussionFields {
  striker?: string;
  piece?: string;
  test?: V7Data;
  released?: V7Data[];
  stopReason?: string | null;
}
type Job = CollectiveWork & PercussionFields;

const round = (x: number) => v7RoundNumber(x);
const shown = (x: number) => String(round(x));
const fixed = (x: number) => x.toFixed(3);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const open = (j: CollectiveWork) => ['active', 'paused'].includes(j.status);
const nothing = (why: string) => new Error(`${why} Nothing was spent.`);
const jobs = (w: V7World) => collectiveJobs(w, ID) as Job[];
const material = (w: V7World, id: string) =>
  w.resources.find((r) => r.id === id);
const visible = (w: V7World, a: V7Actor, o: V7Object) =>
  v7ShapeDistance(a.position, o.spatial) <= w.config.vision &&
  (!!o.spatial.enclosure || v7Visible(w, a.position, o.spatial));
function tests(a: V7Actor): PercussionTest[] {
  const raw = a.extensionState[PERCUSSION_TESTS];
  return Array.isArray(raw) ? (raw as PercussionTest[]) : [];
}
/** The enclosure the point lies in, for messages. */
const enclosure = (w: V7World, p: V7Point) =>
  w.objects.find((o) => v7Interior(p, o.spatial));

/** The person's record of the current or last action; it confers nothing. */
function summary(w: V7World, j: Job): V7Data {
  return {
    operation: ID,
    actionId: j.id,
    actor: j.owner,
    mode: j.mode,
    status: j.status,
    striker: j.striker ?? null,
    piece: j.piece ?? null,
    reserved: w.stacks
      .filter((s) => s.reservedFor === j.id && s.quantity > 0)
      .map((s) => ({ item: s.id, resource: s.resource, quantity: s.quantity })),
    released: j.released ?? [],
    rounds: j.completedWork,
    paidEnergy: round(j.paidEnergy),
    stopReason: j.stopReason ?? null,
  };
}
function sync(w: V7World, a: V7Actor, j: Job): void {
  a.extensionState[PERCUSSION_STATE] = summary(w, j);
}

/** Why this body cannot do hand work now, or null. */
function incapable(a: V7Actor): string | null {
  if (a.vitals.health <= 0) return 'you are not alive';
  if (a.vitals.health < P.collapse)
    return `your health ${shown(a.vitals.health)} is below 20: the body has collapsed and cannot do hand work`;
  return null;
}
/** Why paying `cost` now is not allowed, or null: every paid step leaves 10 energy. */
function unaffordable(a: V7Actor, cost: number): string | null {
  return a.vitals.energy + 1e-8 < cost + P.reserve
    ? `energy ${shown(a.vitals.energy)} would fall below the 10-energy reserve (this step ${shown(cost)})`
    : null;
}

/** Why an owned stack cannot be struck as a test piece, or null. */
function pieceProblem(w: V7World, s: V7Stack): string | null {
  const r = material(w, s.resource);
  if (!r) return `${s.id} has no represented material`;
  if (r.nutrition > 0) return `${s.id} is food, not a piece to strike`;
  if (
    s.componentLots ||
    s.frictionKit ||
    s.mantle ||
    s.waterCup ||
    s.materialLayer
  )
    return `${s.id} is equipment or a combined lot`;
  if ((SMALL_FIRE_COVERS as readonly string[]).includes(s.resource))
    return `${s.id} is granular or plastic ${s.resource}, not a solid piece`;
  if (
    (r.properties?.flexibility ?? 10) > P.rigid ||
    (r.properties?.hardness ?? 0) < 1
  )
    return `${s.id} (${s.resource}) is not a rigid hard piece that can be struck`;
  if (s.quantity + 1e-9 < P.sample)
    return `${s.id} holds ${String(s.quantity)}, less than the 0.1 sample a test sets aside`;
  return null;
}

/** One of the person's own unreserved items named by a parameter, or the reason it is not. */
function ownItem(
  w: V7World,
  a: V7Actor,
  id: string,
  name: string,
): V7Stack | string {
  if (!id) return `name your own ${name} item (${name})`;
  const s = w.stacks.find((x) => x.id === id);
  if (!s || s.owner !== a.id || s.quantity <= 0)
    return `${id} is not one of your items`;
  if (s.reservedFor) return `${s.id} is reserved for unfinished work`;
  return s;
}

/** Problems of the place where the person stands as a test site, all before any cost. */
function testSiteProblems(w: V7World, a: V7Actor): string[] {
  const out: string[] = [],
    p = a.position,
    shelter = enclosure(w, p);
  if (forestClimate(w, p).indoor)
    out.push(
      `enclosed${shelter ? ` (${shelter.id})` : ''}: strikes are tested only at an outdoor site`,
    );
  if (ex19MaterialGround(w, p))
    out.push('not firm dry ground: water, a wet bank or waterlogged ground');
  const site: V7Object = {
    id: '',
    kind: `${ID}-site`,
    name: '',
    spatial: {
      x: p.x,
      y: p.y,
      angle: 0,
      shape: { kind: 'circle', radius: 0 },
      solid: false,
      interaction: 0,
      entrances: [],
    },
    visual: { component: '', color: '', accent: '', label: '', state: '' },
    data: {},
    createdBy: null,
    createdAt: 0,
    revision: REVISION,
  };
  const loose = smallFireExposed(w, site);
  if (loose.items.length || loose.objects.length)
    out.push(
      `loose combustible material within 0.45 m: ${[...loose.items, ...loose.objects].map((x) => x.id).join(', ')}`,
    );
  const near = warmingPeopleWithin(w, a, p, P.hazard);
  if (near.length)
    out.push(
      `${near.map((x) => x.name).join(', ')} within 2 m, in the particle path; they move only by their own choice`,
    );
  return out;
}

/** What the person knows of one own item, for an assessment. */
function itemView(w: V7World, a: V7Actor, s: V7Stack): V7Data {
  const uses = [
    ...(pieceProblem(w, s) ? [] : ['test piece']),
    ...(['tinder', 'fuel', 'cover'] as const).filter(
      (u) => !warmingUnsuitable(w, s, u),
    ),
  ];
  const done = tests(a).filter(
    (t) => t.striker === s.resource || t.piece === s.resource,
  );
  return {
    item: s.id,
    resource: s.resource,
    quantity: s.quantity,
    uses: uses.length ? uses : 'none',
    composition: 'unknown: no mineral composition is represented',
    sparkTests: done.length
      ? done.map((t) => `${t.striker} on ${t.piece}: ${t.result}`)
      : 'untested',
  };
}

/** The person's own beds of tend-small-warming-fire in sight, with their readiness. */
function bedsInSight(w: V7World, a: V7Actor): V7Data[] {
  return w.objects
    .filter(
      (o) =>
        isWarmingFire(o) && smallFireOf(o).builder === a.id && visible(w, a, o),
    )
    .slice(0, 4)
    .map((o) => {
      const f = smallFireOf(o);
      return {
        bed: o.id,
        stage: warmingStage(o, w.tick),
        distance: round(v7Distance(a.position, o.spatial)),
        reachable: v7Reach(a, o.spatial),
        tinderUnits: warmingUnits(f, true),
        fuelUnits: warmingUnits(f, false),
        coverKg: warmingMassOf(w, warmingStaged(w, o)),
        siteProblems: warmingSiteProblems(w, o.spatial, o.id),
        peopleWithin2m: warmingPeopleWithin(w, a, o.spatial, P.hazard).map(
          (x) => x.id,
        ),
      };
    });
}

function assess(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a } = c;
  const why = incapable(a);
  if (why) throw nothing(`No assessment: ${why}.`);
  const poor = unaffordable(a, P.observe);
  if (poor) throw nothing(`No assessment: ${poor}.`);
  v7Spend(a, P.observe);
  const here = forestClimate(w, a.position),
    shelter = enclosure(w, a.position),
    owned = w.stacks
      .filter((s) => s.owner === a.id && !s.reservedFor && s.quantity > 0)
      .slice(0, 8)
      .map((s) => itemView(w, a, s));
  const inSight = w.objects
    .filter(
      (o) =>
        typeof o.data.resource === 'string' &&
        INPUTS.has(o.data.resource) &&
        visible(w, a, o),
    )
    .slice(0, 8)
    .map((o) => ({
      object: o.id,
      resource: text(o.data.resource),
      distance: round(v7Distance(a.position, o.spatial)),
      reachable: v7Reach(a, o.spatial),
      observedAt: w.tick,
      status: 'seen now; what a unit would show is untested',
    }));
  const seen = new Set(inSight.map((x) => x.object));
  const leads = a.memory.objects
    .filter(
      (m) =>
        !seen.has(m.object.id) &&
        typeof m.object.data.resource === 'string' &&
        INPUTS.has(m.object.data.resource),
    )
    .slice(-8)
    .map((m) => ({
      object: m.object.id,
      resource: text(m.object.data.resource),
      x: m.object.spatial.x,
      y: m.object.spatial.y,
      observedAt: m.seenAt,
      age: w.tick - m.seenAt,
      status: `${w.tick - m.seenAt > P.stale ? 'stale' : 'recent'} remembered sighting: a lead, not current availability`,
    }));
  const beds = bedsInSight(w, a),
    ready = beds.find(
      (b) =>
        b.stage === 'prepared-unlit' &&
        Number(b.tinderUnits) + 1e-9 >= BURN.tinder &&
        Number(b.fuelUnits) + 1e-9 >= BURN.kindling,
    ),
    tinder = owned.some(
      (m) => Array.isArray(m.uses) && m.uses.includes('tinder'),
    );
  const missing = [
    ...(a.vitals.temperature < P.cold
      ? [
          `a body of 7 or more: yours is ${fixed(a.vitals.temperature)}, and strenuous striking is refused below 7`,
        ]
      : []),
    ...(here.indoor
      ? [
          `an outdoor site: you are inside${shelter ? ` ${shelter.id}` : ' an enclosure'}, which fails the outdoor-fire requirement`,
        ]
      : []),
    `a verified pair: ${UNAVAILABLE}`,
    `verified spark-receptive tinder: testing it needs sparks from a verified pair${tinder ? '' : '; you own no dry tinder (dry-grass, bark, moss or reed)'}`,
    ...(ready
      ? []
      : [
          'your own prepared unlit outdoor bed with 0.5 tinder and 0.5 fuel units (tend-small-warming-fire prepare, learned separately)',
        ]),
    ...(ready && Number(ready.coverKg) + 1e-9 >= SMALL_FIRE_COVER_MASS
      ? []
      : [
          `${SMALL_FIRE_COVER_MASS.toFixed(2)} kg of sand or clay set aside at that bed`,
        ]),
    ...(a.vitals.energy + 1e-8 < P.strike + P.reserve
      ? ['energy 11 for a strike round (1 plus the 10 reserve)']
      : []),
  ];
  const findings: V7Data = {
    status: 'ignition unavailable',
    observedAt: w.tick,
    body: {
      temperature: a.vitals.temperature,
      health: a.vitals.health,
      energy: a.vitals.energy,
      strenuousStriking:
        a.vitals.temperature < P.cold
          ? 'refused below 7; assess and test-pair are not strenuous'
          : 'allowed at 7 or more',
    },
    here: {
      x: a.position.x,
      y: a.position.y,
      enclosed: here.indoor,
      enclosure: shelter?.id ?? null,
      air: here.temperature,
      rain: here.rain ?? 0,
      wind: here.wind ?? 0,
      testSite: testSiteProblems(w, a),
    },
    reach: round(a.radius + w.config.interaction),
    owned: v7Json(owned),
    inSight: v7Json(inSight),
    remembered: v7Json(leads),
    beds: v7Json(beds),
    pairTests: v7Json(tests(a).slice(-6)),
    missing,
    notSupplied:
      'no steel, charcloth, prepared notch, manufactured striker or carving; colour, name and hardness do not identify composition; travel, gathering and pickup are separate actions',
  };
  openRemember(c, {
    key: `${ID}:assessment`,
    subject: ID,
    property: 'percussion fire start requirements',
    value: v7Json(findings),
    method:
      'own body and items, remembered sightings and what is in sight now; nothing struck or tested',
    condition: `${here.indoor ? 'enclosed' : 'outdoor'}, ignition unavailable`,
    verified: false,
  });
  percussionEvent(
    w,
    a.id,
    EVENTS.assessed,
    `Assessed (0.2 energy): ignition unavailable. Missing: ${missing.join('; ')}. Nothing is moved, gathered, struck or lit by assessing.`,
    {
      operation: ID,
      actor: a.id,
      mode: 'assess',
      ...findings,
      energy: P.observe,
      reward: 'none',
      visual: {
        component: `${ID}-assessment`,
        state: 'untested',
        sparks: false,
        smoke: false,
        flame: false,
      },
    },
    a.id,
    a.position,
  );
  return { complete: true, writes: [] };
}

/** Returns a sample once: unworn back into its own item, worn kept apart with its wear record. */
function release(
  w: V7World,
  a: V7Actor,
  j: Job,
  sample: V7Stack,
  source: V7Stack,
  worn: number,
): V7Data {
  delete sample.reservedFor;
  sample.owner = a.id;
  sample.position = { ...a.position };
  const back =
    worn <= 0 &&
    w.stacks.includes(source) &&
    source.owner === a.id &&
    !source.reservedFor &&
    source.resource === sample.resource;
  if (back) {
    foodSetQuantity(
      source,
      foodTenths(source.quantity) + foodTenths(sample.quantity),
    );
    w.stacks = w.stacks.filter((s) => s !== sample);
    return {
      sample: sample.id,
      resource: sample.resource,
      quantity: P.sample,
      wornKg: 0,
      returnedTo: source.id,
    };
  }
  sample.processing = {
    ...(sample.processing ?? {}),
    percussionWear: { action: j.id, tick: w.tick, from: source.id, worn },
  };
  return {
    sample: sample.id,
    resource: sample.resource,
    quantity: P.sample,
    wornKg: worn,
    returnedTo: sample.id,
    unitKg: percussionUnit(w, sample).unitMass,
  };
}

function testPair(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(
      `Your action ${existing.id} is still open: resume or cancel it first.`,
    );
  const why = incapable(a);
  if (why) throw nothing(`No test: ${why}.`);
  const sid = text(action.args.striker),
    pid = text(action.args.piece);
  if (sid && sid === pid)
    throw nothing('striker and piece must be two different items.');
  const striker = ownItem(w, a, sid, 'striker'),
    piece = ownItem(w, a, pid, 'piece');
  if (typeof striker === 'string') throw nothing(`No test: ${striker}.`);
  if (typeof piece === 'string') throw nothing(`No test: ${piece}.`);
  for (const s of [striker, piece]) {
    const bad = pieceProblem(w, s);
    if (bad) throw nothing(`No test: ${bad}.`);
  }
  const rs = material(w, striker.resource) as V7Resource,
    rp = material(w, piece.resource) as V7Resource;
  const site = testSiteProblems(w, a);
  if (site.length) throw nothing(`No test site here: ${site.join('; ')}.`);
  const before = tests(a).find(
    (t) => t.striker === rs.id && t.piece === rp.id && t.sparks === 0,
  );
  if (before)
    throw nothing(
      `${rs.id} struck on ${rp.id} already gave no sparks in round ${String(before.tick)}; nothing it depends on has changed, so it is not retested.`,
    );
  const poor = unaffordable(a, P.test);
  if (poor) throw nothing(`No test: ${poor}.`);
  const j = workCreate(c, 'test-pair', 1) as Job;
  workReserve(
    c,
    j,
    workAllocations(c, [
      { itemId: striker.id, quantity: P.sample },
      { itemId: piece.id, quantity: P.sample },
    ]),
  );
  j.striker = striker.id;
  j.piece = piece.id;
  j.stopReason = null;
  if (!workPay(c, j, P.test))
    throw new Error('Energy changed before the test.');
  a.vitals.energy = round(a.vitals.energy);
  j.paidEnergy = round(j.paidEnergy);
  const samples = j.escrow.map((id) => w.stacks.find((s) => s.id === id));
  const [ss, ps] = samples;
  if (!ss || !ps) throw new Error('Missing test sample.');
  const sampleKg = (s: V7Stack) =>
    round(s.quantity * percussionUnit(w, s).unitMass);
  const masses = { striker: sampleKg(ss), piece: sampleKg(ps) };
  const strikes = percussionStrikes(rs, rp, masses.striker, P.test);
  const worn = {
    striker: percussionWear(w, ss, strikes.strikerWorn),
    piece: percussionWear(w, ps, strikes.pieceWorn),
  };
  const result = percussionUnsupported(rs, rp);
  j.released = [
    release(w, a, j, ss, striker, worn.striker),
    release(w, a, j, ps, piece, worn.piece),
  ];
  w.stacks = w.stacks.filter((s) => s.quantity > 0);
  const here = forestClimate(w, a.position),
    fragments = round(worn.striker + worn.piece);
  const test: V7Data = {
    tick: w.tick,
    striker: {
      item: striker.id,
      resource: rs.id,
      sampleKg: masses.striker,
      wornKg: worn.striker,
    },
    piece: {
      item: piece.id,
      resource: rp.id,
      sampleKg: masses.piece,
      wornKg: worn.piece,
    },
    strikes: strikes.strikes,
    particles: 0,
    sparks: 'none seen',
    fragments: {
      kg: fragments,
      state: 'cold contact dust left at the test site, not collected',
    },
    damage:
      'contact wear only; no fracture law exists for hand strikes, so neither piece breaks',
    ledger: strikes.ledger,
    result,
    uncertainty:
      'whether these materials could shed oxidizing particles is not represented in this world; the result is the represented one, not a geological finding',
    site: {
      x: a.position.x,
      y: a.position.y,
      air: here.temperature,
      rain: here.rain ?? 0,
      wind: here.wind ?? 0,
    },
  };
  j.test = test;
  j.status = 'completed';
  j.remainingWork = 0;
  const record: PercussionTest = {
    action: j.id,
    tick: w.tick,
    striker: rs.id,
    piece: rp.id,
    sparks: 0,
    result,
  };
  a.extensionState[PERCUSSION_TESTS] = [...tests(a), record].slice(-12);
  sync(w, a, j);
  openRemember(c, {
    key: `${ID}:pair:${rs.id}:${rp.id}`,
    subject: ID,
    property: `sparks of ${rs.id} struck on ${rp.id}`,
    value: v7Json({ sparks: 0, particles: 0, fragmentsKg: fragments, result }),
    method: `${String(P.strikes)} controlled strikes of 0.1 samples outdoors`,
    condition: (here.rain ?? 0) > 0 ? 'outdoor, rain' : 'outdoor, dry',
    verified: false,
  });
  const cold =
    a.vitals.temperature < P.cold
      ? ' Your body is below 7: cold damage continues.'
      : '';
  percussionEvent(
    w,
    a.id,
    EVENTS.tested,
    `Struck ${rs.id} on ${rp.id} ${String(P.strikes)} times with 0.1 samples (0.5 energy): ${result}. Contact wear ${shown(worn.striker)} kg from the striker and ${shown(worn.piece)} kg from the piece, left here as dust. No particle reached any tinder; nothing is lit.${cold}`,
    {
      operation: ID,
      actionId: j.id,
      actor: a.id,
      mode: 'test-pair',
      ...test,
      energy: P.test,
      reward: 'none',
      visual: {
        component: `${ID}-test`,
        state: fragments > 0 ? 'worn' : 'struck',
        sparks: false,
        smoke: false,
        flame: false,
      },
    },
    j.id,
    a.position,
  );
  percussionEvent(
    w,
    a.id,
    EVENTS.released,
    `The test samples went back to you once: ${j.released.map((r) => `${shown(Number(r.quantity))} ${text(r.resource)} to ${text(r.returnedTo)}`).join(', ')}. Worn dust is not refunded.`,
    {
      operation: ID,
      actionId: j.id,
      released: v7Json(j.released),
    },
    j.id,
    a.position,
  );
  return {
    complete: true,
    writes: [j.id, striker.id, piece.id],
  };
}

/** Every check of a strike round, before any cost; with no supported pair it always refuses. */
function ignite(c: V7ActionContext): V7HandlerResult {
  const { world: w, actor: a, action } = c;
  const existing = workFind(c);
  if (existing && open(existing))
    throw nothing(
      `Your action ${existing.id} is still open: resume or cancel it first.`,
    );
  const out: string[] = [UNAVAILABLE];
  const why = incapable(a);
  if (why) out.push(why);
  if (a.vitals.temperature < P.cold)
    out.push(
      `your body is ${fixed(a.vitals.temperature)}, below 7: strenuous striking is refused until it is 7 or more`,
    );
  if (forestClimate(w, a.position).indoor) {
    const shelter = enclosure(w, a.position);
    out.push(
      `enclosed${shelter ? ` (${shelter.id})` : ''}: strikes for fire are made only at an outdoor bed`,
    );
  }
  const striker = ownItem(w, a, text(action.args.striker), 'striker'),
    piece = ownItem(w, a, text(action.args.piece), 'piece');
  if (typeof striker === 'string') out.push(striker);
  if (typeof piece === 'string') out.push(piece);
  if (typeof striker !== 'string' && typeof piece !== 'string') {
    const t = tests(a).find(
      (x) => x.striker === striker.resource && x.piece === piece.resource,
    );
    out.push(
      t
        ? `${striker.resource} on ${piece.resource} gave no sparks in test-pair (round ${String(t.tick)}): not a verified pair`
        : `${striker.resource} on ${piece.resource} has not passed test-pair`,
    );
  }
  const tinder = ownItem(w, a, text(action.args.tinder), 'tinder');
  if (typeof tinder === 'string') out.push(tinder);
  else {
    const bad = warmingUnsuitable(w, tinder, 'tinder');
    if (bad) out.push(`not tinder: ${bad}`);
    const quantity =
      action.args.quantity === undefined
        ? BURN.tinder
        : v7Number(action.args.quantity, 'quantity', 0.1);
    if (tinder.quantity + 1e-9 < quantity)
      out.push(`${tinder.id} holds ${String(tinder.quantity)}`);
    out.push(
      `${tinder.id} is not verified spark-receptive: that needs sparks from a verified pair`,
    );
  }
  const bed = text(action.args.target);
  const o = bed
    ? w.objects.find((x) => x.id === bed && isWarmingFire(x))
    : undefined;
  if (!bed)
    out.push(
      'name your prepared outdoor bed (target), made with tend-small-warming-fire prepare',
    );
  else if (!o) out.push(`${bed} is not a bed of tend-small-warming-fire`);
  else {
    const f = smallFireOf(o);
    if (f.builder !== a.id) out.push(`${o.id} was prepared by someone else`);
    if (!v7Reach(a, o.spatial))
      out.push(`${o.id} is out of reach: come within arm's length`);
    if (f.lit || f.covered || f.ignitions > 0)
      out.push(`${o.id} is ${warmingStage(o, w.tick)}, not an unlit bed`);
    if (
      warmingUnits(f, true) + 1e-9 < BURN.tinder ||
      warmingUnits(f, false) + 1e-9 < BURN.kindling
    )
      out.push(`${o.id} needs at least 0.5 tinder and 0.5 fuel units laid`);
    const staged = warmingMassOf(w, warmingStaged(w, o));
    if (staged + 1e-9 < SMALL_FIRE_COVER_MASS)
      out.push(
        `no extinguishing cover: ${shown(staged)} kg of sand or clay is set aside at ${o.id}; ${SMALL_FIRE_COVER_MASS.toFixed(2)} kg is needed`,
      );
    out.push(...warmingSiteProblems(w, o.spatial, o.id));
    const zone = warmingPeopleWithin(w, a, o.spatial, P.hazard);
    if (zone.length)
      out.push(
        `${zone.map((x) => x.name).join(', ')} within 2 m of ${o.id}; they move only by their own choice`,
      );
    const back = warmingRetreat(w, a, o.spatial);
    if (back) out.push(back);
    const weather = warmingWeatherFailure(w, o);
    if (weather) out.push(weather.reason);
  }
  const poor = unaffordable(a, P.strike);
  if (poor) out.push(poor);
  throw nothing(`No ignition: ${out.join('; ')}.`);
}

/** Ends an open action once: surviving reserved samples go back once, to the person or, on death,
 * to the ground where they were. */
function settle(w: V7World, a: V7Actor, j: Job, reason: string, cause: string) {
  j.x = a.position.x;
  j.y = a.position.y;
  const surviving = w.stacks
    .filter((s) => s.reservedFor === j.id && s.quantity > 0)
    .map((s) => ({ item: s.id, resource: s.resource, quantity: s.quantity }));
  workStop(w, a, j, reason, cause === 'death');
  j.stopReason = reason;
  j.released = [...(j.released ?? []), ...surviving];
  sync(w, a, j);
  percussionEvent(
    w,
    a.id,
    EVENTS.ended,
    `Action ${j.id} ended: ${reason}. ${String(surviving.length)} reserved sample(s) released once${cause === 'death' ? ' on the ground where you were' : ' to you'}. Nothing is refunded.`,
    { ...summary(w, j), cause, surviving: v7Json(surviving) },
    j.id,
    a.position,
  );
}

function execute(c: V7ActionContext): V7HandlerResult {
  const mode = v7String(c.action.args.mode, 'mode');
  if (mode === 'assess') return assess(c);
  if (mode === 'test-pair') return testPair(c);
  if (mode === 'ignite') return ignite(c);
  const j = workFind(c) as Job | undefined;
  if (mode === 'resume')
    throw nothing(
      j && open(j)
        ? `Action ${j.id} has no next step: ${UNAVAILABLE}; cancel it.`
        : 'No paused action of yours to resume: a pair test ends in its own round, and strike work cannot open because ignition is unavailable.',
    );
  if (mode !== 'cancel') throw nothing(`mode is one of ${MODES.join(', ')}.`);
  if (!j || !open(j))
    throw nothing(
      'No open action of yours to cancel: a pair test returns its samples in its own round.',
    );
  settle(c.world, c.actor, j, 'cancelled by you', 'cancel');
  return { complete: true, writes: [j.id] };
}

export const LONG_EX27_PERCUSSION: V7Package = {
  id: ID,
  version: 1,
  scope: 'long-ex27',
  dependencies: ['foundation-forest@1', 'foundation-open@1'],
  description:
    'Assess and start a fire by percussion: assess the requirements, strike-test a pair of your own rigid pieces outdoors with 0.1 samples that are returned, and strike for fire only with a verified pair, verified tinder and your prepared outdoor bed. No material here has a represented siliceous or iron-sulfide composition, so tests report no sparks and ignition is unavailable.',
  reuse: {
    experiment:
      'tend-small-warming-fire@1 (outdoor site inspection, bed and cover checks, heat-zone people, retreat and weather limits, called unchanged; bed preparation, warnings, tending, measurement and smothering stay its own modes, learned separately); small-combustion-source@1 (21.6 kJ of hand work per energy, the 0.45 m exposure rule, the rigid-piece rule, sand and clay cover); controlled-exertion@1 (strenuous effort refused below 7); probe (0.2 observation and 0.5 physical trial effort, the 0.1 sample unit, personal records); the world contact rule of open-hardness-physics as ex23 crack-and-separate-casing@1 applies it to strikes (0.0001 kg per abrasive contact, 0.5 margin)',
    source:
      'long-ex27-fire.ts (warmingSiteProblems, warmingRetreat, warmingPeopleWithin, warmingUnsuitable, warmingWeatherFailure, warmingMassOf, warmingUnits: its own checks, exported unchanged); long-ex27-fire-physics.ts (WARMING, WARMING_MATERIALS, isWarmingFire, warmingStage, warmingStaged); long-ex21-small-combustion-physics.ts (SMALL_FIRE, SMALL_FIRE_EXPOSURE, SMALL_FIRE_COVERS, SMALL_FIRE_COVER_MASS, smallFireExposed, smallFireOf); long-ex27-exertion-physics.ts (EXERTION.cold); long-thermal-physics.ts (BURN); long-ex19-material-contact.ts (ex19MaterialGround); collective-work.ts (workCreate, workAllocations, workReserve, workPay, workFind, workStop, collectiveJobs); forest-food-accounting.ts (foodTenths, foodSetQuantity); continuous-base.ts (v7Spend, v7ObjectSchema); open-foundation.ts (openRemember); forest-climate.ts (forestClimate, forestEvent); continuous-geometry.ts (v7Distance, v7Reach, v7ShapeDistance, v7Visible, v7Interior)',
    description:
      "Implementation reuse only; every existing package is unchanged and no ability, item or mastery is granted. probe's handler is not called for the pair test: it consumes its whole 0.1 sample, while this test returns the unworn samples; its effort, sample unit and record semantics are reused. New: the material support rule (no represented composition, so no supported pair), the test strikes with contact wear and a work ledger, the assessment and the strike-round checks. No particle or tinder thermal model and no strike round are implemented, since no material qualifies.",
  },
  abilities: [
    {
      id: ID,
      name: 'Assess and start a fire by percussion',
      function:
        'Assess what a percussion fire start needs, strike-test two of your own rigid pieces outdoors, and strike for fire only with a verified pair, verified spark-receptive tinder and your prepared outdoor bed.',
      equivalence: 'heat:percussion-ignition:particle-tinder:1',
      parameters: {
        ...v7ObjectSchema({
          mode: { type: 'string', enum: [...MODES] },
          striker: { type: 'string' },
          piece: { type: 'string' },
          tinder: { type: 'string' },
          target: { type: 'string' },
          quantity: { type: 'number', minimum: 0.1 },
          processId: { type: 'string' },
        }),
        required: ['mode'],
      },
      references: {
        striker: 'optional-owned',
        piece: 'optional-owned',
        tinder: 'optional-owned',
        target: 'optional-exact-visible',
      },
      prerequisites: [],
      learning: 2,
      costs:
        'Study 2 rounds. Each mode 1 round; paid steps keep 10 energy and need health 20+. assess 0.2: your body, own items, dated sightings (leads, not current availability) and what you see; lists every missing requirement; moves or gathers nothing. test-pair 0.5: striker and piece, two of your own unreserved rigid inedible items holding 0.1+; 0.1 of each is set aside, struck 10 times where you stand (outdoors, firm ground, no loose fuel within 0.45 m, nobody within 2 m) and returned; an unchanged failed pair is not retested. ignite (1 energy a strike round, at most 2 an action): striker and piece that passed test-pair, tinder verified spark-receptive (quantity, default 0.5), target your unlit outdoor bed of tend-small-warming-fire (0.5+ tinder and fuel, 2.01 kg sand or clay set aside), clear retreat, nobody within 2 m, rain 0.15 and wind 0.65 or less, body 7+. resume, cancel: free. Refusals cost nothing.',
      effects:
        'No material here has a represented mineral composition: none is siliceous or iron-sulfide-bearing as represented, so no pair sheds oxidizing particles. test-pair reports no sparks, the contact wear (a striker no harder than the piece loses 0.0001 kg a strike; a piece softer by 0.5 loses it) and the strike work (1/2 m v2 at 3 m/s, within 21.6 kJ per energy), all lost as contact heat and sound; worn dust stays at the site, worn samples come back apart, unworn ones rejoin their item. Ignition is unavailable in this version: ignite always refuses after its checks; nothing is lit or warmed; no steel, charcloth, notch or tool is supplied. Bed preparation, tending, measuring and smothering are tend-small-warming-fire modes. Records are unverified personal knowledge; no reward or refund.',
      handler: HANDLER,
      revision: REVISION,
      authored: false,
      // The test event never carries a qualified flag: testing earns no milestone.
      practiceEvidence: EVENTS.tested,
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress:
          'One round per invocation. A pair test is one action that sets aside, strikes and returns its samples in its round; its record keeps the action, samples, wear, work and paid energy. Strike work cannot open while no pair is supported; cancel or death would release surviving samples once.',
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
