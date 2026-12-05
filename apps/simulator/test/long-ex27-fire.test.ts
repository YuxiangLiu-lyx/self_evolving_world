import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  forestClimate,
  v7Clone,
  v7Install,
  v7Observe,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Actor,
  V7Data,
  V7Event,
  V7Object,
  V7Package,
  V7Point,
  V7Stack,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'tend-small-warming-fire';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
const KIND = 'small-warming-fire';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 147 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-6/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  'ffa2cb44b4c98cf47c0fc5bcc8e163640e7761886e759fad5a235ee4044ca24f';
/** Rook's archived round-81 place inside cave-1 and vitals; a bed site inside cave-1 within
 * reach of it; real sources of dry grass, branches and sand. */
const CAVE = { x: 36.3, y: 8 };
const IN_CAVE = { x: 36.3, y: 8.8 };
const ROUND81 = { health: 94.25, energy: 39.8, temperature: 5.336 };
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const BRANCH = 'forest-branch-2';
const AT_BRANCH = { x: 39.2, y: 10.6 };
const SAND = 'forest-sand-2';
const AT_SAND = { x: 23.6, y: 9.3 };
/** Two open-air bed sites east of cave-1, 1.2 m apart, both within reach from STAND; NEAR and FAR
 * are 0.8 m and 1.4 m from bed B, BEYOND is outside its 2 m heat range; AWAY is out of reach. */
const A = { x: 40, y: 2.5 };
const B = { x: 41.2, y: 2.5 };
const STAND = { x: 40.6, y: 3.1 };
const NEAR = { x: 41.2, y: 3.3 };
const FAR = { x: 41.2, y: 3.9 };
const BEYOND = { x: 41.2, y: 4.7 };
const AWAY = { x: 43.6, y: 3.1 };
/** A third site within reach from STAND, clear of both beds. */
const C = { x: 40.6, y: 3.95 };
/** World times (offsets from the start) of a calm dry night (rain 0, wind about 0.3), a calm wet
 * spell (rain 0.23 to 0.48) and a dry gale (wind above 0.9). Weather follows world time; the
 * constructed world is moved to these times. */
const CALM = 100;
const RAIN = 222;
const WINDY = 330;

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const firePackage = (): V7Package => {
  const p = V7_PACKAGES.find((p) => p.id === id);
  if (!p) throw new Error('Missing package.');
  return p;
};
function step(w: V7World, actions: Record<string, V7Action> = {}) {
  const result = v7Step(
    w,
    Object.fromEntries(
      w.actors
        .filter((a) => a.vitals.health > 0)
        .map((a) => [a.id, actions[a.id] ?? WAIT]),
    ),
    continuousRegistry(w),
  );
  if (result.paused) throw new Error(result.paused);
  return { outcomes: result.outcomes, world: v7Clone(result.world) };
}
const actor = (w: V7World, who = 'rook'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'rook') => {
  actor(w, who).position = { ...p };
  return w;
};
/** This package's events of one person in the round. */
const mine = (w: V7World, who = 'rook'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'rook') => mine(w, who).map((e) => e.type);
const of = (w: V7World, type: string, who = 'rook') =>
  mine(w, who).filter((e) => e.type === `${PREFIX}${type}`);
const one = (w: V7World, type: string, who = 'rook'): V7Event => {
  const e = of(w, type, who)[0];
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const beds = (w: V7World): V7Object[] =>
  w.objects.filter((o) => o.kind === KIND);
const bedAt = (w: V7World, p: V7Point): V7Object => {
  const o = beds(w).find((o) => o.spatial.x === p.x && o.spatial.y === p.y);
  if (!o) throw new Error('Missing bed.');
  return o;
};
interface Lot {
  item: string;
  resource: string;
  origin: string;
  role: string;
  quantity: number;
  unitSolids: number;
  unitWater: number;
}
interface Fire {
  lit: boolean;
  covered: boolean;
  litAt: number | null;
  ignitions: number;
  failures: number;
  embers: number;
  burnFraction: number;
  bed: number;
  air: number;
  wind: number;
  pool: number;
  verifiedCold: number | null;
  lots: Lot[];
  ledger: {
    laid: number;
    caught: number;
    rain: number;
    ember: number;
    brands: number;
    burned: number;
    ash: number;
    exhaust: number;
    vapour: number;
  };
  heat: {
    released: number;
    vapour: number;
    bed: number;
    actors: number;
    environment: number;
    probes: number;
  };
}
const fire = (o: V7Object) => o.data.fire as unknown as Fire;
const warming = (o: V7Object) => o.data.warming as V7Data;
const lotMass = (f: Fire) =>
  f.lots.reduce((n, l) => n + l.quantity * (l.unitSolids + l.unitWater), 0);
const tenths = (list: V7Stack[]) =>
  list.reduce((n, s) => n + Math.round(s.quantity * 10), 0);
const owned = (w: V7World, resource: string) =>
  w.stacks.filter(
    (s) => s.owner === 'rook' && s.resource === resource && !s.reservedFor,
  );
const item = (w: V7World, resource: string) => {
  const s = owned(w, resource)[0];
  if (!s) throw new Error(`Rook owns no ${resource}.`);
  return s.id;
};
const staged = (w: V7World, o: V7Object) =>
  w.stacks.filter((s) => s.reservedFor === o.id);
const ok = (r: Round, who = 'rook') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const measurement = (w: V7World): V7Data =>
  one(w, 'measured').data.measurement as V7Data;
const energy = (w: V7World, who = 'rook') => actor(w, who).vitals.energy;
const installed = () => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of [
    'prepare-food-portions@1',
    'assemble-weather-shelter@1',
    'controlled-exertion@1',
    'separate-accessible-bark@1',
    'place-thermal-insulation@1',
    REVISION,
  ])
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const T0 = installed().time;
/** Moves the constructed world to a time of day with the wanted weather. */
const at = (w: V7World, offset: number) => {
  w.time = T0 + offset;
  return w;
};
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'rook') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(actor(r.world, who).memory.knowledge).toEqual(
    actor(idle, who).memory.knowledge,
  );
  expect(collectiveJobs(r.world, id)).toEqual(collectiveJobs(idle, id));
}
/** The same pre-round world without any bed of this operation or its set-aside cover. */
function withoutBeds(w: V7World) {
  const g = v7Clone(w),
    ids = new Set(beds(g).map((o) => o.id));
  g.objects = g.objects.filter((o) => !ids.has(o.id));
  g.stacks = g.stacks.filter((s) => !s.reservedFor || !ids.has(s.reservedFor));
  return g;
}

/** Rook studies two rounds. */
const STUDIED = (() => {
  const first = step(installed(), { rook: LEARN });
  expect(first.outcomes.rook?.success).toBe(true);
  const second = step(first.world, { rook: LEARN });
  expect(second.outcomes.rook?.success).toBe(true);
  expect(actor(second.world).mastered).toContain(id);
  return second.world;
})();
/** Rook gathers dry grass, branches and sand with the existing gather, rests (energy 40) and
 * stands between the two open-air sites on a calm dry night. */
const STOCKED = (() => {
  let w = v7Clone(STUDIED);
  for (const [p, target, quantity] of [
    [AT_GRASS, GRASS, 4],
    [AT_BRANCH, BRANCH, 3],
    [AT_SAND, SAND, 3],
  ] as const)
    w = ok(
      step(place(w, p), {
        rook: { interface: 'gather', args: { target, quantity } },
      }),
    );
  actor(w).vitals.energy = 40;
  return place(at(w, CALM), STAND);
})();
const stocked = () => v7Clone(STOCKED);
/** Inspects the site and prepares 1 tinder and 1 fuel unit; then 1.5 sand set aside if asked. */
function prepareBed(w0: V7World, p: V7Point, cover: boolean) {
  let w = ok(step(w0, { rook: act('inspect', { ...p }) }));
  w = ok(
    step(w, {
      rook: act('prepare', {
        ...p,
        use: 'tinder',
        item: item(w, 'dry-grass'),
        quantity: 1,
      }),
    }),
  );
  w = ok(step(w, { rook: act('resume') }));
  const target = bedAt(w, p).id;
  w = ok(
    step(w, {
      rook: act('prepare', {
        target,
        use: 'fuel',
        item: item(w, 'branch'),
        quantity: 1,
      }),
    }),
  );
  if (!cover) return w;
  w = ok(
    step(w, {
      rook: act('prepare', {
        target,
        use: 'cover',
        item: item(w, 'sand'),
        quantity: 1.5,
      }),
    }),
  );
  return ok(step(w, { rook: act('resume') }));
}
const BED_A = prepareBed(stocked(), A, true);
/** Bed B without and with its set-aside cover; nothing burns yet. */
const BARE = prepareBed(v7Clone(BED_A), B, false);
const PREPARED = (() => {
  let w = ok(
    step(v7Clone(BARE), {
      rook: act('prepare', {
        target: bedAt(BARE, B).id,
        use: 'cover',
        item: item(BARE, 'sand'),
        quantity: 1.5,
      }),
    }),
  );
  w = ok(step(w, { rook: act('resume') }));
  return w;
})();
/** The constructed source: bed A is set burning as if lit earlier (this world has no flame), and
 * burns one ordinary round by the reused physics. */
function lightA(w0: V7World) {
  const w = v7Clone(w0);
  Object.assign(fire(bedAt(w, A)), {
    lit: true,
    embers: 3,
    litAt: w.tick,
    ignitions: 1,
  });
  return step(w).world;
}
const SOURCE = lightA(PREPARED);
const source = () => v7Clone(SOURCE);
/** Rook plans the ignition of B from A, then makes the attempt. */
const PLANNED = ok(
  step(source(), {
    rook: act('ignite', {
      target: bedAt(SOURCE, B).id,
      source: bedAt(SOURCE, A).id,
      quantity: 1,
    }),
  }),
);
const LIT = ok(step(v7Clone(PLANNED), { rook: act('resume') }));
/** Rook smothers A with its set-aside sand in two rounds; B burns alone. */
const ALONE = (() => {
  let w = v7Clone(LIT);
  for (let i = 0; i < 2; i++)
    w = ok(step(w, { rook: act('extinguish', { target: bedAt(w, A).id }) }));
  return w;
})();
const alone = () => v7Clone(ALONE);

describe('establishing and tending a small warming fire in ex27', () => {
  it('is registered last with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = firePackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[5]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 6),
    ).toEqual([
      V7_PACKAGES.find((p) => p.id === 'prepare-food-portions'),
      V7_PACKAGES.find((p) => p.id === 'assemble-weather-shelter'),
      V7_PACKAGES.find((p) => p.id === 'controlled-exertion'),
      V7_PACKAGES.find((p) => p.id === 'separate-accessible-bark'),
      V7_PACKAGES.find((p) => p.id === 'place-thermal-insulation'),
      pkg,
    ]);
    expect(pkg).toMatchObject({
      id,
      version: 1,
      scope: 'long-ex27',
      dependencies: ['foundation-forest@1', 'foundation-open@1'],
      visualComponents: [],
      satisfaction: [],
      resources: [],
      processes: {},
    });
    expect(pkg.reuse?.source).toMatch(/smallFireRound/);
    expect(pkg.reuse?.source).toMatch(/smallFireExposure/);
    expect(ability).toMatchObject({
      id,
      learning: 2,
      handler: `long.${id}`,
      revision: REVISION,
      authored: false,
      practiceEvidence: `${PREFIX}ignited`,
      prerequisites: [],
    });
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'inspect',
      'prepare',
      'ignite',
      'tend',
      'measure',
      'extinguish',
      'resume',
      'cancel',
    ]);
    // New package, ability, equivalence, handler and event names.
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const e of p.events ?? []) expect(e.startsWith(PREFIX)).toBe(false);
    }
    const g = installed();
    expect(g.revisions).toEqual([
      'foundation-forest@1',
      'foundation-open@1',
      'foundation-expression@1',
      'prepare-food-portions@1',
      'assemble-weather-shelter@1',
      'controlled-exertion@1',
      'separate-accessible-bark@1',
      'place-thermal-insulation@1',
      REVISION,
    ]);
    for (const e of pkg.events ?? [])
      expect(g.eventTypes?.filter((x) => x === e)).toEqual([e]);
    const limit = g.config.longDevelopment?.abilityTextLimit ?? 0;
    expect(limit).toBe(3500);
    expect(JSON.stringify(ability).length).toBeLessThanOrEqual(limit);
    const visible = JSON.stringify({
      abilities: pkg.abilities,
      events: pkg.events,
      description: pkg.description,
      reuse: pkg.reuse,
    });
    expect(visible).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(visible).not.toMatch(EXTRA_EXCLUDED);
    expect(visible).not.toMatch(MENTION);
    // Every package registered before this one, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    const map = Object.fromEntries(
      existing
        .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    expect(Object.keys(map)).toHaveLength(147);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope offers it.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(other.revisions).not.toContain(REVISION);
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
  });

  it('takes two study rounds without study energy and refuses before mastery at no cost', () => {
    const g = installed();
    refused(g, act('inspect'), /not mastered/);
    const first = step(g, { rook: LEARN });
    expect(first.outcomes.rook?.success).toBe(true);
    let w = first.world;
    expect(actor(w).mastered).not.toContain(id);
    expect(energy(w)).toBe(energy(step(g).world));
    const idle = step(w).world;
    const second = step(w, { rook: LEARN });
    expect(second.outcomes.rook?.success).toBe(true);
    w = second.world;
    expect(w.events.find((e) => e.actor === 'rook')?.type).toBe('mastered');
    expect(actor(w).mastered).toContain(id);
    expect(actor(w).learning).toBeNull();
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
  });

  it('reports ignition unavailable in the archived cold: no burning source, nothing owned, and an enclosed site refused', () => {
    const w0 = v7Clone(STUDIED);
    Object.assign(actor(w0).vitals, ROUND81);
    place(w0, CAVE);
    // Inspection is an observation at 0.2 energy that creates nothing.
    const r = step(w0, { rook: act('inspect') }),
      idle = step(w0).world,
      w = ok(r);
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 9);
    expect(w.objects).toEqual(idle.objects);
    expect(w.stacks).toEqual(idle.stacks);
    const e = one(w, 'inspected');
    expect(e.data).toMatchObject({
      status: 'unresolved',
      here: {
        enclosed: true,
        airflowModel: 'none: enclosed sites are refused',
      },
      sourcesInSight: [],
      materials: [],
    });
    expect((e.data.missing as string[]).join(' | ')).toMatch(
      /a verified burning source: no flame or ember.*suitable tinder.*owned fuel.*a validated safe site.*an extinguishing arrangement/,
    );
    expect(actor(w).memory.knowledge?.[`${id}:inspection`]?.verified).toBe(
      false,
    );
    // Ignition is unavailable: nothing to carry flame from, refused before any cost.
    refused(w0, act('ignite'), /no verified burning source/);
    // With owned tinder, a site inside cave-1 is inspected and its preparation refused: there is
    // no implemented airflow model.
    const g = place(v7Clone(STOCKED), CAVE);
    const seen = ok(step(g, { rook: act('inspect', IN_CAVE) }));
    const site = one(seen, 'inspected').data.site as V7Data;
    expect((site.problems as string[]).join(' ')).toMatch(
      /enclosed: no implemented airflow model supports air supply and smoke exhaust/,
    );
    refused(
      seen,
      act('prepare', {
        ...IN_CAVE,
        use: 'tinder',
        item: item(seen, 'dry-grass'),
        quantity: 1,
      }),
      /enclosed: no implemented airflow model/,
    );
  });

  it('prepares an open-air bed with owned material at the published costs, keeping provenance', () => {
    const w0 = stocked();
    // An uninspected site is refused at no cost.
    refused(
      w0,
      act('prepare', {
        ...A,
        use: 'tinder',
        item: item(w0, 'dry-grass'),
        quantity: 1,
      }),
      /Inspect this exact site/,
    );
    let r = step(w0, { rook: act('inspect', A) });
    let w = ok(r);
    expect(energy(w)).toBeCloseTo(energy(step(w0).world) - 0.2, 9);
    const site = one(w, 'inspected').data;
    expect(site.site).toMatchObject({
      problems: [],
      peopleInHeatZone: [],
      hazardRadius: 2,
      ignitionLimits: { rain: 0.15, wind: 0.65, douses: 0.6 },
    });
    expect((site.site as V7Data).ground).toBe('ordinary soil');
    expect(site.estimate).toMatchObject({
      siteArrangement: { rounds: 1, energy: 1 },
      ignition: { energy: 1, maxAttempts: 2 },
      reserve: 10,
    });
    // The arrangement round makes an empty, unlit bed for 1 energy.
    const grassBefore = tenths(owned(w, 'dry-grass'));
    let before = w;
    r = step(w, {
      rook: act('prepare', {
        ...A,
        use: 'tinder',
        item: item(w, 'dry-grass'),
        quantity: 1,
      }),
    });
    w = ok(r);
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    const bed = bedAt(w, A);
    expect(bed).toMatchObject({
      kind: KIND,
      createdBy: null,
      revision: REVISION,
      data: { stage: 'prepared-unlit', availableHeat: 0 },
    });
    expect(fire(bed).lots).toEqual([]);
    expect(types(w)).toContain(`${PREFIX}site-arranged`);
    expect(job(w)?.status).toBe('paused');
    // The set-aside grass is reserved, not yet moved.
    expect(tenths(owned(w, 'dry-grass'))).toBe(grassBefore - 10);
    // resume moves 1 unit for 1 energy, keeping item, origin, mass and water.
    before = w;
    w = ok(step(w, { rook: act('resume') }));
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    const placed = one(w, 'placed').data;
    expect(placed.moved).toEqual([
      expect.objectContaining({
        resource: 'dry-grass',
        origin: GRASS,
        quantity: 1,
        massKg: 0.1,
        waterShare: 0.4,
      }),
    ]);
    expect(fire(bedAt(w, A)).lots).toEqual([
      expect.objectContaining({
        resource: 'dry-grass',
        origin: GRASS,
        role: 'tinder',
        quantity: 1,
      }),
    ]);
    expect(job(w)?.status).toBe('completed');
    expect(types(w)).toContain(`${PREFIX}prepared`);
    // Fuel: 1 branch unit (1.1 kg at water share 0.5) for 1 energy, in one round.
    before = w;
    w = ok(
      step(w, {
        rook: act('prepare', {
          target: bedAt(w, A).id,
          use: 'fuel',
          item: item(w, 'branch'),
          quantity: 1,
        }),
      }),
    );
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    expect(one(w, 'placed').data.moved).toEqual([
      expect.objectContaining({
        resource: 'branch',
        origin: BRANCH,
        quantity: 1,
        massKg: 1.1,
        waterShare: 0.5,
      }),
    ]);
    expect(owned(w, 'branch')[0]?.quantity).toBe(2);
    expect(fire(bedAt(w, A)).ledger.laid).toBeCloseTo(1.2, 9);
    // Cover: 1.5 sand set aside beside the bed in two rounds (1, then 0.5 energy), owned by nobody.
    before = w;
    w = ok(
      step(w, {
        rook: act('prepare', {
          target: bedAt(w, A).id,
          use: 'cover',
          item: item(w, 'sand'),
          quantity: 1.5,
        }),
      }),
    );
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    before = w;
    w = ok(step(w, { rook: act('resume') }));
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 0.5, 9);
    const cover = staged(w, bedAt(w, A));
    expect(tenths(cover)).toBe(15);
    expect(
      cover.every(
        (s) => s.owner === null && s.resource === 'sand' && s.origin === SAND,
      ),
    ).toBe(true);
    // Every tenth of sand and branch is either Rook's or at the bed.
    expect(tenths(owned(w, 'sand')) + tenths(cover)).toBe(30);
    expect(
      tenths(owned(w, 'branch')) +
        Math.round(
          fire(bedAt(w, A))
            .lots.filter((l) => l.resource === 'branch')
            .reduce((n, l) => n + l.quantity, 0) * 10,
        ),
    ).toBe(30);
    // Observers see the bed's stage only; readings come from inspection.
    const seen = v7Observe(w, 'rook').objects.find(
      (o) => o.id === bedAt(w, A).id,
    );
    expect(seen?.data).toEqual({
      mode: 'prepared-unlit',
      progress: 0,
      stage: 'prepared-unlit',
    });
  });

  it('refuses ignition before any cost: no burning source, people in the heat zone, no extinguishing arrangement or too little energy', () => {
    const target = bedAt(PREPARED, B).id;
    // Without a flame or hot bed in sight, ignition is unavailable.
    refused(
      v7Clone(PREPARED),
      act('ignite', { target }),
      /no verified burning source/,
    );
    // A burning source, but no cover set aside at bed B.
    refused(
      lightA(BARE),
      act('ignite', { target, source: bedAt(BARE, A).id }),
      /no extinguishing arrangement: 0 kg of sand or clay is set aside at the bed; 2.01 kg is needed/,
    );
    // Tarn stands 1.5 m from bed B, inside the heat and smoke zone.
    refused(
      place(source(), { x: 41.2, y: 1 }, 'tarn'),
      act('ignite', { target }),
      /Tarn is within 2 m of the bed/,
    );
    // The attempt and the two smothering rounds must leave the 10-energy reserve.
    const poor = source();
    actor(poor).vitals.energy = 12.5;
    refused(poor, act('ignite', { target }), /below the 10-energy reserve/);
    // Too little energy also refuses a site arrangement.
    const tired = ok(step(stocked(), { rook: act('inspect', A) }));
    actor(tired).vitals.energy = 10.9;
    refused(
      tired,
      act('prepare', {
        ...A,
        use: 'tinder',
        item: item(tired, 'dry-grass'),
        quantity: 1,
      }),
      /below the 10-energy reserve/,
    );
  });

  it('lights the bed by carrying flame from a verified burning source after warning people within 5 m', () => {
    const w0 = source();
    const a = bedAt(w0, A),
      b = bedAt(w0, B);
    expect(a.data.stage).toBe('burning');
    expect(Number(a.data.availableHeat)).toBeGreaterThan(0.05);
    // The plan is free and warns Tarn and Edda (outside the 2 m zone, inside 5 m).
    const idle = step(w0).world;
    const w = PLANNED;
    expect(energy(w)).toBe(energy(idle));
    const plan = one(w, 'attempt-planned').data;
    expect(plan.plan).toMatchObject({
      source: a.id,
      sourceState: 'flame',
      allocatedTinder: 1,
      portion: 0.1,
      maxEnergy: 1,
      weatherLimits: { rain: 0.15, wind: 0.65, douses: 0.6 },
      extinguishing: { stagedKg: 2.1, rounds: 2, energy: 2 },
    });
    for (const who of ['tarn', 'edda'])
      expect(one(w, 'warned', who).data).toMatchObject({
        from: 'rook',
        fire: b.id,
        hazardRadius: 2,
      });
    expect(bedAt(w, B).data.stage).toBe('attempting');
    expect(fire(bedAt(w, B)).lit).toBe(false);
    // The attempt: 1 energy; the source's flame dries and lights a 0.1 portion; the bed catches.
    const lit = LIT;
    expect(energy(lit)).toBeCloseTo(energy(step(w).world) - 1, 9);
    const e = one(lit, 'ignited');
    expect(e.data.qualified).toBeUndefined();
    const attempt = e.data.attempt as V7Data;
    expect(attempt).toMatchObject({
      source: a.id,
      sourceState: 'flame',
      portion: 0.1,
      outcome: 'lit',
      reason: null,
    });
    expect(Number(attempt.heatDrawnJ)).toBeGreaterThan(1000);
    const fb = fire(bedAt(lit, B));
    expect(fb).toMatchObject({ lit: true, ignitions: 1, failures: 0 });
    expect(fb.burnFraction).toBeGreaterThan(0);
    expect(bedAt(lit, B).data.stage).toBe('burning');
    expect(job(lit)).toMatchObject({ mode: 'ignite', status: 'completed' });
    // The heat drawn from the source is booked there, as a probe heat trial is.
    expect(fire(bedAt(lit, A)).heat.probes - fire(a).heat.probes).toBeCloseTo(
      Number(warming(bedAt(lit, B)).transferHeat),
      0,
    );
    expect(Number(warming(bedAt(lit, B)).transferWater)).toBeCloseTo(
      Number(attempt.waterDrivenKg),
      9,
    );
    // The reused round burned both beds; nobody got a flame of their own.
    expect(types(lit)).toContain(`${PREFIX}ignited`);
    expect(lit.events.filter((e) => e.type === `${PREFIX}burned`).length).toBe(
      2,
    );
  });

  it('allows two attempts an order, each after a fresh inspection, a new allocation and a changed condition', () => {
    let w = at(source(), RAIN);
    const b = bedAt(w, B).id;
    w = ok(step(w, { rook: act('ignite', { target: b, quantity: 1 }) }));
    // The plan states the likely failure in this rain.
    expect(
      (one(w, 'attempt-planned').data.plan as V7Data).expected,
    ).toMatchObject({
      likely: expect.stringMatching(/^failure: rain/) as unknown,
    });
    // First attempt in the rain: it fails and costs 1 energy.
    let before = w;
    w = ok(step(w, { rook: act('resume') }));
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    const failed = one(w, 'ignition-failed').data;
    expect((failed.attempt as V7Data).outcome).toBe('failed');
    expect(text((failed.attempt as V7Data).reason)).toMatch(/rain/);
    expect(fire(bedAt(w, B))).toMatchObject({ lit: false, failures: 1 });
    expect(bedAt(w, B).data.stage).toBe('failed');
    expect(job(w)).toMatchObject({ status: 'paused', attemptsMade: 1 });
    const tinder = (x: V7World) =>
      fire(bedAt(x, B))
        .lots.filter((l) => l.role === 'tinder')
        .reduce((n, l) => n + l.quantity, 0);
    // Part of the carried portion burned; the rest stays in the bed.
    const burnt = (x: V7World) =>
      (
        (one(x, 'ignition-failed').data.attempt as V7Data)
          .firstFlame as V7Data[]
      ).reduce((n, c) => n + Number(c.quantity), 0);
    expect(burnt(w)).toBeGreaterThan(0);
    expect(tinder(w)).toBeGreaterThan(0.9);
    expect(tinder(w)).toBeLessThan(1);
    const balanced = (x: V7World) => {
      const f = fire(bedAt(x, B)),
        l = f.ledger;
      expect(l.laid + l.caught + l.rain + l.ember).toBeCloseTo(
        lotMass(f) + l.burned + l.vapour + l.brands,
        7,
      );
    };
    balanced(w);
    // The second attempt needs a fresh inspection, a new allocation and a changed condition;
    // each refusal spends nothing and keeps the order paused.
    const resumeRefused = (x: V7World, args: V7Data, reason: RegExp) => {
      const idle = step(x).world;
      const y = ok(step(x, { rook: act('resume', args) }));
      expect(text(one(y, 'refused').data.stopReason)).toMatch(reason);
      expect(energy(y)).toBe(energy(idle));
      expect(fire(bedAt(y, B))).toEqual(fire(bedAt(idle, B)));
      expect(job(y)?.status).toBe('paused');
      return y;
    };
    w = resumeRefused(w, {}, /inspect the bed again/);
    w = ok(step(w, { rook: act('inspect', { target: b }) }));
    w = resumeRefused(w, {}, /allocate the tinder for the second attempt/);
    w = resumeRefused(
      w,
      { quantity: 0.8 },
      /the last attempt failed \(rain .*\) and that condition is unchanged/,
    );
    // In a dry gale the condition has changed; the second attempt fails in the wind.
    at(w, WINDY);
    before = w;
    w = ok(step(w, { rook: act('resume', { quantity: 0.8 }) }));
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    expect(
      text((one(w, 'ignition-failed').data.attempt as V7Data).reason),
    ).toMatch(/wind/);
    expect(job(w)).toMatchObject({
      status: 'completed',
      attemptsMade: 2,
      paidEnergy: 2,
    });
    expect(fire(bedAt(w, B)).failures).toBe(2);
    expect(tinder(w)).toBeLessThan(tinder(before));
    balanced(w);
    // No third attempt on this order.
    refused(w, act('resume'), /No paused work order/);
  });

  it('burns on by the reused physics with mass and energy conserved, after a pause and after its maker dies', () => {
    // Rook walks away; bed B burns with nobody at it until its fuel is gone.
    let w = place(alone(), AWAY);
    const id0 = bedAt(w, B).id;
    let mass = lotMass(fire(bedAt(w, B)));
    let rounds = 0;
    while (fire(bedAt(w, B)).lit && rounds < 40) {
      w = step(w).world;
      rounds++;
      const f = fire(bedAt(w, B));
      if (f.burnFraction > 0) {
        expect(lotMass(f)).toBeLessThan(mass);
        const burned = w.events.filter(
          (e) => e.type === `${PREFIX}burned` && e.target === id0,
        );
        expect(burned).toHaveLength(1);
        expect(burned[0]?.interface).toBe(id);
      }
      mass = lotMass(f);
    }
    const f = fire(bedAt(w, B));
    expect(f.lit).toBe(false);
    expect(f.lots).toEqual([]);
    expect(bedAt(w, B).data.stage).toBe('went-out');
    for (const o of [bedAt(w, A), bedAt(w, B)]) {
      const x = fire(o),
        l = x.ledger,
        h = x.heat;
      // Mass: everything laid left as burned solids (ash and exhaust) or vapour, or is still there.
      expect(l.ash + l.exhaust).toBeCloseTo(l.burned, 7);
      expect(l.ash).toBeCloseTo(0.1 * l.burned, 7);
      expect(l.laid + l.caught + l.rain + l.ember).toBeCloseTo(
        lotMass(x) + l.burned + l.vapour + l.brands,
        7,
      );
      expect(Number(warming(o).oxygen)).toBeCloseTo(1.2 * l.burned, 6);
      // Energy: what was released went to vapour, the bed, bodies, the surroundings or the pool,
      // and no dry kilogram released more than 17 MJ.
      expect(h.vapour + h.bed + h.actors + h.environment + x.pool).toBeCloseTo(
        h.released,
        -1,
      );
      expect(h.released).toBeLessThanOrEqual(l.burned * 17e6 + 1);
    }
    expect(fire(bedAt(w, B)).ledger.burned).toBeGreaterThan(0.5);
    // Its maker dies while it burns: it burns on, and an open order ends once at death.
    let d = alone();
    d = ok(step(d, { rook: act('inspect', C) }));
    d = ok(
      step(d, {
        rook: act('prepare', {
          ...C,
          use: 'tinder',
          item: item(d, 'dry-grass'),
          quantity: 1,
        }),
      }),
    );
    expect(job(d)?.status).toBe('paused');
    const deaths = actor(d).life?.deaths ?? 0;
    Object.assign(actor(d).vitals, { health: 0.01, temperature: 2 });
    d = step(d).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    expect(job(d)).toMatchObject({ mode: 'prepare', status: 'stopped' });
    expect(one(d, 'interrupted').data).toMatchObject({
      cause: 'death',
      released: 1,
    });
    expect(
      d.stacks.some(
        (s) => s.resource === 'dry-grass' && s.owner === null && !s.reservedFor,
      ),
    ).toBe(true);
    for (let i = 0; i < 2; i++) {
      d = step(d).world;
      expect(fire(bedAt(d, B)).lit).toBe(true);
      expect(
        d.events.some(
          (e) => e.type === `${PREFIX}burned` && e.target === bedAt(d, B).id,
        ),
      ).toBe(true);
    }
  });

  it('measures warming against the same round without the fire heat, falling with distance', () => {
    const w0 = alone();
    expect(fire(bedAt(w0, A)).covered).toBe(true);
    const results = [NEAR, FAR, BEYOND].map((p) => {
      const w = place(v7Clone(w0), p);
      const idle = step(w).world;
      const r = ok(step(w, { rook: act('measure') }));
      expect(energy(r)).toBeCloseTo(energy(idle) - 0.2, 9);
      // The counterfactual: the same pre-round world without the beds.
      const none = step(withoutBeds(w), { rook: act('measure') }).world;
      return { r, m: measurement(r), none };
    });
    const [near, far, beyond] = results;
    if (!near || !far || !beyond) throw new Error('Missing measurement.');
    for (const { r, m, none } of results) {
      expect(Number(m.body) - Number(m.withoutFire)).toBeCloseTo(
        Number(m.fireHeat),
        6,
      );
      expect(
        actor(r).vitals.temperature - actor(none).vitals.temperature,
      ).toBeCloseTo(Number(m.fireHeat), 6);
      expect(one(r, 'measured').data.reward).toMatch(/^none/);
    }
    const nearHeat = Number(near.m.fireHeat),
      farHeat = Number(far.m.fireHeat);
    expect(nearHeat).toBeGreaterThan(farHeat);
    expect(farHeat).toBeGreaterThan(0);
    expect(Number(beyond.m.fireHeat)).toBe(0);
    expect(beyond.m.outcome).toMatch(/no fire heat reached you/);
    // The reused law: 0.6 x burn fraction x (1 - d / 2) x (1 - 0.5 x wind) unless the near-field
    // share limits it.
    for (const [x, d] of [
      [near, 0.8],
      [far, 1.4],
    ] as const) {
      const s = (x.m.sources as V7Data[])[0] ?? {};
      expect(Number(s.distance)).toBeCloseTo(d, 6);
      const law =
        0.6 * Number(s.burnFraction) * (1 - d / 2) * (1 - 0.5 * Number(s.wind));
      expect(Number(s.lawValue)).toBeCloseTo(law, 6);
      expect(Number(s.gain)).toBeLessThanOrEqual(law + 1e-6);
      if (!s.limitedByNearField) expect(Number(s.gain)).toBeCloseTo(law, 6);
      expect(Number(x.m.fireHeat)).toBeCloseTo(Number(s.gain), 6);
      expect(x.m.smoke).toEqual([
        expect.objectContaining({ fire: bedAt(w0, B).id }),
      ]);
      expect(types(x.r)).toContain(`${PREFIX}smoke`);
    }
    // The same flame at 1.4 m gives half its 0.8 m heat: (1 - 1.4 / 2) / (1 - 0.8 / 2).
    expect(farHeat / nearHeat).toBeCloseTo(0.5, 6);
    expect(nearHeat).toBeCloseTo(0.252, 3);
    expect(farHeat).toBeCloseTo(0.126, 3);
    // In this cold night air the heat at 0.8 m slows the cooling but does not reverse it.
    expect(Number(near.m.changeWithoutFire)).toBeCloseTo(-0.421, 3);
    expect(Number(near.m.netChange)).toBeCloseTo(-0.169, 3);
    expect(near.m.outcome).toBe('cooling reduced by fire heat, still cooling');
  });

  it('is tended with owned fuel, smothered by its set-aside cover and verified out by a later inspection', () => {
    let w = alone();
    const b = bedAt(w, B).id;
    // Tending a burning bed: owned fuel, at most 1 unit, 1 energy, provenance kept.
    let before = w;
    const branch = item(w, 'branch');
    w = ok(
      step(w, {
        rook: act('tend', { target: b, item: branch, quantity: 0.3 }),
      }),
    );
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    expect(one(w, 'tended').data.added).toMatchObject({
      item: branch,
      resource: 'branch',
      origin: BRANCH,
      quantity: 0.3,
    });
    expect(tenths(owned(w, 'branch'))).toBe(7);
    // Smothering: 1.4 kg, then 0.7 kg; 1 energy a round; it closes at 2.01 kg.
    before = w;
    w = ok(step(w, { rook: act('extinguish', { target: b }) }));
    expect(energy(w)).toBeCloseTo(energy(step(before).world) - 1, 9);
    expect(one(w, 'extinguish-progress').data.laidKg).toBeCloseTo(1.4, 9);
    expect(fire(bedAt(w, B)).lit).toBe(true);
    expect(bedAt(w, B).data.stage).toBe('extinguishing');
    w = ok(step(w, { rook: act('extinguish', { target: b }) }));
    const smothered = one(w, 'smothered').data;
    expect(smothered).toMatchObject({ wasBurning: true, hot: true });
    expect(fire(bedAt(w, B))).toMatchObject({ lit: false, covered: true });
    expect(staged(w, bedAt(w, B))).toEqual([]);
    expect(bedAt(w, B).data.stage).toBe('extinguishing');
    refused(w, act('extinguish', { target: b }), /already smothered/);
    // It cools under the cover; an inspection reading within 5 C of the air verifies it out.
    let rounds = 0;
    while (fire(bedAt(w, B)).bed > fire(bedAt(w, B)).air + 5 && rounds < 80) {
      w = step(w).world;
      rounds++;
    }
    expect(rounds).toBeLessThan(80);
    w = ok(step(w, { rook: act('inspect', { target: b }) }));
    expect(one(w, 'verified-extinguished').data.fire).toBe(b);
    expect(bedAt(w, B).data.stage).toBe('verified-extinguished');
    // Fuel never relights a bed that is out.
    refused(
      w,
      act('tend', { target: b, item: item(w, 'branch'), quantity: 0.3 }),
      /tending feeds a burning fire/,
    );
  });

  it('resumes only after fresh checks and cancels an order once for free, leaving the bed', () => {
    let w = alone();
    w = ok(step(w, { rook: act('inspect', C) }));
    w = ok(
      step(w, {
        rook: act('prepare', {
          ...C,
          use: 'tinder',
          item: item(w, 'dry-grass'),
          quantity: 1,
        }),
      }),
    );
    const c = bedAt(w, C).id;
    // Out of reach: resume is refused at no cost and the order stays paused.
    const far = place(v7Clone(w), AWAY);
    const idle = step(far).world;
    const r = ok(step(far, { rook: act('resume') }));
    expect(text(one(r, 'refused').data.stopReason)).toMatch(/out of reach/);
    expect(energy(r)).toBe(energy(idle));
    // A second order is refused while this one is open.
    refused(
      w,
      act('prepare', {
        target: c,
        use: 'fuel',
        item: item(w, 'branch'),
        quantity: 0.5,
      }),
      /still open: resume or cancel it first/,
    );
    // Cancel: free, once; the set-aside grass returns to Rook and the empty bed stays.
    const grass = tenths(owned(w, 'dry-grass'));
    const idle2 = step(w).world;
    w = ok(step(w, { rook: act('cancel') }));
    expect(energy(w)).toBe(energy(idle2));
    expect(job(w)?.status).toBe('stopped');
    expect(one(w, 'interrupted').data).toMatchObject({
      cause: 'cancel',
      released: 1,
    });
    expect(tenths(owned(w, 'dry-grass'))).toBe(grass + 10);
    expect(bedAt(w, C).data.stage).toBe('prepared-unlit');
    refused(w, act('cancel'), /No open work order/);
  });

  it('awards nothing and shows no excluded word in any event, record, summary or observation', () => {
    const seen: V7Event[] = [
      ...BED_A.events,
      ...PREPARED.events,
      ...SOURCE.events,
      ...PLANNED.events,
      ...LIT.events,
      ...ALONE.events,
    ];
    let w = alone();
    for (const a of [
      act('measure'),
      act('inspect', { target: bedAt(w, B).id, distance: 1 }),
      act('tend', {
        target: bedAt(w, B).id,
        item: item(w, 'branch'),
        quantity: 0.3,
      }),
      act('extinguish', { target: bedAt(w, B).id }),
      act('extinguish', { target: bedAt(w, B).id }),
    ]) {
      w = ok(step(w, { rook: a }));
      seen.push(...w.events);
    }
    for (const e of seen.filter((e) => e.actor === 'rook'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ]).not.toContain(e.type);
    expect(seen.some((e) => e.data.qualified === true)).toBe(false);
    expect(JSON.stringify(actor(w).wellbeing.sources)).not.toContain(id);
    expect(actor(w).wellbeing.sources).toEqual(
      actor(STUDIED).wellbeing.sources,
    );
    const shown = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith(PREFIX) || e.interface === id),
      actor(w).memory.knowledge,
      actor(w).extensionState,
      actor(w).extensionState[STATE],
      collectiveJobs(w, id),
      ...['rook', 'tarn', 'edda'].map((who) => v7Observe(w, who)),
      ...beds(w).map((o) => o.data.view),
    ]);
    for (const t of [
      'inspected',
      'site-arranged',
      'placed',
      'prepared',
      'attempt-planned',
      'warned',
      'ignited',
      'burned',
      'heat-received',
      'smoke',
      'measured',
      'tended',
      'extinguish-progress',
      'smothered',
    ])
      expect(shown).toContain(`${PREFIX}${t}`);
    expect(shown).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(shown).not.toMatch(EXTRA_EXCLUDED);
    expect(shown).not.toMatch(MENTION);
  });

  it('changes nothing where the revision is not installed or no bed burns', () => {
    // An installed world without beds: the same body update as without the revision.
    const w0 = stocked();
    const without = v7Clone(w0);
    without.revisions = without.revisions.filter((r) => r !== REVISION);
    expect(actor(step(w0).world).vitals).toEqual(
      actor(step(without).world).vitals,
    );
    // A burning bed does nothing where the revision is absent.
    const off = place(alone(), NEAR);
    off.revisions = off.revisions.filter((r) => r !== REVISION);
    expect(actor(step(off).world).vitals.temperature).toBe(
      actor(step(withoutBeds(off)).world).vitals.temperature,
    );
    // With the revision the same bed warms the body.
    const on = place(alone(), NEAR);
    expect(actor(step(on).world).vitals.temperature).toBeGreaterThan(
      actor(step(withoutBeds(on)).world).vitals.temperature,
    );
    // The open air at the sites stays outdoors.
    expect(forestClimate(on, B).indoor).toBe(false);
  });
});
