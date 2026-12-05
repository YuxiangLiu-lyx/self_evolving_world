import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Signature,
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

const id = 'percussion-fire-start';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
const TESTS = `long:${id}:tests`;
const FIRE = 'tend-small-warming-fire';
const KIND = 'small-warming-fire';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 149 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-8/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  'ee97c6ff9a95e5b51c55b5953b9178922cd550890bfc2db51feb1dc2de0d0568';
const EARLIER = [
  'prepare-food-portions@1',
  'assemble-weather-shelter@1',
  'controlled-exertion@1',
  'separate-accessible-bark@1',
  'place-thermal-insulation@1',
  'tend-small-warming-fire@1',
  'passive-thermal-contact@1',
];
/** Edda's archived round-84 place inside cave-1 and vitals. */
const CAVE = { x: 35.1, y: 7.4 };
const ROUND84 = {
  health: 97.86,
  satiety: 50.4,
  energy: 37.51,
  temperature: 5.8986,
};
/** Real sources: two stones, dry grass, branches and sand, and spots in reach of each. */
const STONE1 = 'forest-stone-1';
const AT_STONE1 = { x: 37.2, y: 4.9 };
const STONE2 = 'forest-stone-2';
const AT_STONE2 = { x: 41.2, y: 7.7 };
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const BRANCH = 'forest-branch-2';
const AT_BRANCH = { x: 39.2, y: 10.6 };
const SAND = 'forest-sand-2';
const AT_SAND = { x: 23.6, y: 9.3 };
/** The ex27 fire test's open ground east of cave-1: bed site A within reach of STAND; NEAR is
 * within 2 m of both; AWAY is a spot more than 2 m from both for the others. */
const STAND = { x: 40.6, y: 3.1 };
const A = { x: 40, y: 2.5 };
const NEAR = { x: 41.2, y: 3.3 };
const AWAY = { x: 38.9, y: 6.91 };
/** A calm dry night (offset from the start time), as in the ex27 fire test. */
const CALM = 100;

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const percussionPackage = (): V7Package => {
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
const actor = (w: V7World, who = 'edda'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'edda') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World, who = 'edda'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'edda') => mine(w, who).map((e) => e.type);
const one = (w: V7World, type: string, who = 'edda'): V7Event => {
  const e = mine(w, who).find((e) => e.type === `${PREFIX}${type}`);
  if (!e) throw new Error(`Missing ${type} of ${who}.`);
  return e;
};
const ok = (r: Round, who = 'edda') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const fire = (mode: string, args: V7Data = {}): V7Action => ({
  interface: FIRE,
  args: { mode, ...args },
});
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const energy = (w: V7World, who = 'edda') => actor(w, who).vitals.energy;
const jobs = (w: V7World) => collectiveJobs(w, id);
const person = (w: V7World) =>
  actor(w).extensionState[STATE] as V7Data | undefined;
const owned = (w: V7World, resource: string, who = 'edda') =>
  w.stacks.filter(
    (s) => s.owner === who && s.resource === resource && !s.reservedFor,
  );
const item = (w: V7World, resource: string) => {
  const s = owned(w, resource)[0];
  if (!s) throw new Error(`Edda owns no ${resource}.`);
  return s.id;
};
const unitMass = (w: V7World, s: V7Stack) =>
  s.physical?.unitMass ??
  w.resources.find((r) => r.id === s.resource)?.mass ??
  0;
/** Mass (kg) and tenths of a resource Edda holds, reserved or not. */
const held = (w: V7World, resource: string) => {
  const list = w.stacks.filter(
    (s) => s.owner === 'edda' && s.resource === resource,
  );
  return {
    kg: list.reduce((n, s) => n + s.quantity * unitMass(w, s), 0),
    tenths: list.reduce((n, s) => n + Math.round(s.quantity * 10), 0),
  };
};
const beds = (w: V7World): V7Object[] =>
  w.objects.filter((o) => o.kind === KIND);
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const T0 = installed().time;
const at = (w: V7World, offset: number) => {
  w.time = T0 + offset;
  return w;
};
/** Agent-visible text of this package's events in a world. */
const visibleText = (w: V7World) =>
  JSON.stringify(
    w.events
      .filter((e) => e.type.startsWith(PREFIX))
      .map((e) => [e.type, e.description, e.data]),
  );
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, own = true) {
  const r = step(w, { edda: action }),
    idle = step(w).world;
  expect(r.outcomes.edda?.success).toBe(false);
  expect(r.outcomes.edda?.reason).toMatch(reason);
  if (own) expect(r.outcomes.edda?.reason).toMatch(/Nothing was spent\.$/);
  expect(types(r.world)).toEqual(types(idle));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [STATE, TESTS])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(jobs(r.world)).toEqual(jobs(idle));
  return r.outcomes.edda?.reason ?? '';
}

/** Edda studies this operation (2 rounds) and tend-small-warming-fire (2 rounds). */
const STUDIED = (() => {
  let w = installed();
  for (const ability of [FIRE, id])
    for (let i = 0; i < 2; i++) {
      const r = step(w, { edda: { interface: 'learn', args: { ability } } });
      expect(r.outcomes.edda?.success).toBe(true);
      w = r.world;
    }
  expect(actor(w).mastered).toEqual(expect.arrayContaining([id, FIRE]));
  return w;
})();
/** Edda gathers a stone from each of two sources, dry grass, branches and sand with the existing
 * gather; Rook and Tarn stand away; Edda rests (energy 40, body 22) at STAND on a calm night. */
const STOCKED = (() => {
  let w = v7Clone(STUDIED);
  place(w, AWAY, 'rook');
  place(w, { x: 44, y: 6 }, 'tarn');
  for (const [p, target, quantity] of [
    [AT_STONE1, STONE1, 1],
    [AT_STONE2, STONE2, 1],
    [AT_GRASS, GRASS, 2],
    [AT_BRANCH, BRANCH, 2],
    [AT_SAND, SAND, 2],
  ] as const)
    w = ok(
      step(place(w, p), {
        edda: { interface: 'gather', args: { target, quantity } },
      }),
    );
  Object.assign(actor(w).vitals, { energy: 40, temperature: 22 });
  place(w, AWAY, 'rook');
  place(w, { x: 44, y: 6 }, 'tarn');
  return place(at(w, CALM), STAND);
})();
const stocked = () => v7Clone(STOCKED);
/** Edda's first two stone items: the pair a test strikes. */
const stones = (w: V7World): [string, string] => {
  const [striker, piece] = owned(w, 'stone').map((s) => s.id);
  if (!striker || !piece) throw new Error('Edda holds no two stone items.');
  return [striker, piece];
};
/** A constructed flint piece of Edda's: flint is a represented material without a source here. */
function withFlint(w: V7World): V7World {
  w.stacks.push({
    id: 'item-test-flint',
    resource: 'flint',
    quantity: 1,
    quantityTenths: 10,
    position: { ...actor(w).position },
    owner: 'edda',
    origin: 'test-flint',
  });
  return w;
}
/** Stone on stone, tested once. */
const TESTED = (() => {
  const w = stocked(),
    [striker, piece] = stones(w);
  return ok(step(w, { edda: act('test-pair', { striker, piece }) }));
})();
const tested = () => v7Clone(TESTED);
/** Edda's own prepared bed at A: 1 tinder and 1 fuel unit, with or without 1.5 sand set aside. */
function prepareBed(w0: V7World, cover: boolean) {
  let w = ok(step(w0, { edda: fire('inspect', { ...A }) }));
  w = ok(
    step(w, {
      edda: fire('prepare', {
        ...A,
        use: 'tinder',
        item: item(w, 'dry-grass'),
        quantity: 1,
      }),
    }),
  );
  w = ok(step(w, { edda: fire('resume') }));
  const target = beds(w)[0]?.id ?? '';
  w = ok(
    step(w, {
      edda: fire('prepare', {
        target,
        use: 'fuel',
        item: item(w, 'branch'),
        quantity: 1,
      }),
    }),
  );
  if (cover) {
    w = ok(
      step(w, {
        edda: fire('prepare', {
          target,
          use: 'cover',
          item: item(w, 'sand'),
          quantity: 1.5,
        }),
      }),
    );
    w = ok(step(w, { edda: fire('resume') }));
  }
  Object.assign(actor(w).vitals, { energy: 40, temperature: 22 });
  return place(at(w, CALM), STAND);
}
const BARE = prepareBed(tested(), false);
const READY = prepareBed(tested(), true);
const ready = () => v7Clone(READY);
const bedId = (w: V7World) => beds(w)[0]?.id ?? '';
/** Everything ignite names, ready except what cannot be verified here. */
const igniteArgs = (w: V7World) => {
  const [striker, piece] = stones(w);
  return {
    striker,
    piece,
    tinder: item(w, 'dry-grass'),
    target: bedId(w),
    quantity: 0.5,
  };
};

describe('assessing and starting a fire by percussion in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = percussionPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[7]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 8),
    ).toEqual([
      ...EARLIER.map((r) => V7_PACKAGES.find((p) => `${p.id}@1` === r)),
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
    for (const name of [
      'warmingSiteProblems',
      'warmingRetreat',
      'warmingPeopleWithin',
      'smallFireExposed',
      'EXERTION.cold',
      'workReserve',
      'openRemember',
      'v7Spend',
      'forestEvent',
      'v7Reach',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.reuse?.experiment).toContain('probe');
    expect(pkg.events?.every((e) => e.startsWith(PREFIX))).toBe(true);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      dependencies: { abilities: [], resources: [], knowledge: [] },
      references: {
        striker: 'optional-owned',
        piece: 'optional-owned',
        tinder: 'optional-owned',
        target: 'optional-exact-visible',
      },
      practiceEvidence: `${PREFIX}pair-tested`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'test-pair',
      'ignite',
      'resume',
      'cancel',
    ]);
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
      ...EARLIER,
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
    expect(Object.keys(map)).toHaveLength(149);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope offers it; installing changes no person, object, item or state.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
    const before = installed(EARLIER);
    expect(v7Signature(g.actors)).toBe(v7Signature(before.actors));
    expect(v7Signature(g.objects)).toBe(v7Signature(before.objects));
    expect(v7Signature(g.stacks)).toBe(v7Signature(before.stacks));
    expect(v7Signature(g.state)).toBe(v7Signature(before.state));
  });

  it('takes two study rounds and refuses before mastery at no cost', () => {
    const g = installed();
    refused(g, act('assess'), /master/i, false);
    const first = step(g, { edda: LEARN });
    expect(first.outcomes.edda?.success).toBe(true);
    expect(actor(first.world).mastered).not.toContain(id);
    expect(energy(first.world)).toBe(energy(step(g).world));
    const second = step(first.world, { edda: LEARN });
    expect(second.outcomes.edda?.success).toBe(true);
    expect(actor(second.world).mastered).toContain(id);
    expect(energy(second.world)).toBe(energy(step(first.world).world));
  });

  it('assesses for 0.2 energy in the cave and reports every missing requirement, with dated leads only', () => {
    const w0 = v7Clone(STUDIED);
    place(w0, CAVE);
    Object.assign(actor(w0).vitals, ROUND84);
    actor(w0).memory.objects = w0.objects
      .filter((o) => [GRASS, 'forest-stone-2'].includes(o.id))
      .map((o) => ({ object: v7Clone(o), seenAt: 0 }));
    const idle = step(w0).world;
    const w = ok(step(w0, { edda: act('assess') }));
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    const e = one(w, 'assessed');
    expect(e.interface).toBe(id);
    expect(e.data).toMatchObject({
      status: 'ignition unavailable',
      here: { enclosed: true, enclosure: 'cave-1' },
      owned: [],
      reward: 'none',
      visual: { sparks: false, smoke: false, flame: false },
    });
    const missing = (e.data.missing as string[]).join(' | ');
    expect(missing).toMatch(/below 7/);
    expect(missing).toMatch(/inside cave-1, which fails the outdoor-fire/);
    expect(missing).toMatch(
      /no material here has a represented siliceous or iron-sulfide composition/,
    );
    expect(missing).toMatch(/you own no dry tinder/);
    expect(missing).toMatch(/prepared unlit outdoor bed/);
    expect(missing).toMatch(/2\.01 kg of sand or clay/);
    // Remembered sightings are labelled leads with their time, never current availability.
    const leads = e.data.remembered as V7Data[];
    expect(leads.map((x) => x.object)).toEqual(
      expect.arrayContaining([GRASS, 'forest-stone-2']),
    );
    for (const x of leads) {
      if ([GRASS, 'forest-stone-2'].includes(text(x.object)))
        expect(x).toMatchObject({ observedAt: 0, age: w0.tick + 1 });
      expect(text(x.status)).toMatch(/lead, not current availability/);
    }
    expect(actor(w).memory.knowledge?.[`${id}:assessment`]).toMatchObject({
      verified: false,
    });
    // Too little energy: refused before any cost.
    const poor = v7Clone(w0);
    actor(poor).vitals.energy = 10.1;
    refused(poor, act('assess'), /10-energy reserve/);
  });

  it('assesses outdoors with owned items: composition unknown, uses from the existing rules, no test yet', () => {
    const w = ok(step(stocked(), { edda: act('assess') }));
    const e = one(w, 'assessed');
    expect(e.data.here).toMatchObject({ enclosed: false, testSite: [] });
    const items = e.data.owned as V7Data[];
    const stone = items.find((x) => x.resource === 'stone');
    expect(stone).toMatchObject({
      uses: ['test piece'],
      composition: 'unknown: no mineral composition is represented',
      sparkTests: 'untested',
    });
    expect(items.find((x) => x.resource === 'dry-grass')?.uses).toEqual([
      'tinder',
      'fuel',
    ]);
    expect(items.find((x) => x.resource === 'sand')?.uses).toEqual(['cover']);
    const missing = (e.data.missing as string[]).join(' | ');
    expect(missing).not.toMatch(/below 7|outdoor site/);
    expect(missing).toMatch(/verified pair/);
  });

  it('tests a stone pair for 0.5 energy: 0.1 samples set aside, no sparks, contact wear booked and the samples returned once', () => {
    const w0 = stocked(),
      [striker, piece] = stones(w0);
    const before = held(w0, 'stone'),
      idle = step(w0).world;
    const w = TESTED;
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.5, 8);
    const j = jobs(w).at(-1);
    expect(j).toMatchObject({
      mode: 'test-pair',
      status: 'completed',
      paidEnergy: 0.5,
      striker,
      piece,
    });
    // Exactly 0.1 of each item was set aside under the action, then released once.
    expect(j?.escrow).toHaveLength(2);
    expect(j?.sources.map((s) => [s.itemId, s.quantity])).toEqual([
      [striker, 0.1],
      [piece, 0.1],
    ]);
    expect(w.stacks.some((s) => s.reservedFor === j?.id)).toBe(false);
    const e = one(w, 'pair-tested');
    expect(e.data).toMatchObject({
      mode: 'test-pair',
      strikes: 10,
      particles: 0,
      sparks: 'none seen',
      reward: 'none',
      striker: { resource: 'stone', sampleKg: 0.2, wornKg: 0.001 },
      piece: { resource: 'stone', sampleKg: 0.2, wornKg: 0 },
      fragments: { kg: 0.001 },
      visual: { state: 'worn', sparks: false, smoke: false, flame: false },
    });
    expect(text(e.data.result)).toMatch(
      /^no sparks: composition not represented as iron-sulfide-bearing/,
    );
    // Work: 10 strikes of 1/2 x 0.2 kg x (3 m/s)^2, within 0.5 x 21.6 kJ, all of it lost.
    expect(e.data.ledger).toEqual({
      strikeJoules: 0.9,
      workJoules: 9,
      boundJoules: 10800,
      particleJoules: 0,
      oxidationJoules: 0,
      lostJoules: 9,
    });
    // Mass is conserved: what Edda holds now plus the dust left at the site.
    const after = held(w, 'stone');
    expect(after.tenths).toBe(before.tenths);
    expect(after.kg + 0.001).toBeCloseTo(before.kg, 9);
    // The unworn sample rejoined its item; the worn one is kept apart with its wear record.
    expect(owned(w, 'stone').find((s) => s.id === piece)?.quantity).toBe(1);
    expect(owned(w, 'stone').find((s) => s.id === striker)?.quantity).toBe(0.9);
    const worn = owned(w, 'stone').find(
      (s) => s.id !== striker && s.id !== piece,
    );
    expect(worn).toMatchObject({
      quantity: 0.1,
      physical: { unitMass: 1.99, unitWater: 0.2, unitSolids: 1.79 },
      processing: { percussionWear: { action: j?.id, worn: 0.001 } },
    });
    expect(one(w, 'sample-released').data.released).toEqual([
      expect.objectContaining({ wornKg: 0.001, returnedTo: worn?.id }),
      expect.objectContaining({ wornKg: 0, returnedTo: piece }),
    ]);
    expect(person(w)).toMatchObject({
      actionId: j?.id,
      status: 'completed',
      reserved: [],
    });
    expect(actor(w).extensionState[TESTS]).toEqual([
      expect.objectContaining({ striker: 'stone', piece: 'stone', sparks: 0 }),
    ]);
    expect(actor(w).memory.knowledge?.[`${id}:pair:stone:stone`]).toMatchObject(
      { verified: false },
    );
    // Nothing is lit and no particle event exists.
    expect(beds(w)).toEqual([]);
    expect(types(w)).toEqual([
      `${PREFIX}pair-tested`,
      `${PREFIX}sample-released`,
    ]);
  });

  it('reports no sparks for every represented stone pair, with the world contact wear of the softer piece', () => {
    let w = withFlint(tested());
    const [stone] = stones(w);
    w = ok(
      step(w, {
        edda: act('test-pair', { striker: 'item-test-flint', piece: stone }),
      }),
    );
    const flintOnStone = one(w, 'pair-tested').data;
    expect(flintOnStone).toMatchObject({
      striker: { resource: 'flint', wornKg: 0 },
      piece: { resource: 'stone', wornKg: 0.001 },
      particles: 0,
    });
    expect(text(flintOnStone.result)).toMatch(
      /^no sparks: composition not represented as iron-sulfide-bearing \(stone struck by flint/,
    );
    Object.assign(actor(w).vitals, { energy: 40 });
    w = ok(
      step(w, {
        edda: act('test-pair', { striker: stone, piece: 'item-test-flint' }),
      }),
    );
    expect(one(w, 'pair-tested').data).toMatchObject({
      striker: { resource: 'stone', wornKg: 0.001 },
      piece: { resource: 'flint', wornKg: 0 },
      particles: 0,
      sparks: 'none seen',
    });
    expect(
      (actor(w).extensionState[TESTS] as V7Data[]).map((t) => [
        t.striker,
        t.piece,
        t.sparks,
      ]),
    ).toEqual([
      ['stone', 'stone', 0],
      ['flint', 'stone', 0],
      ['stone', 'flint', 0],
    ]);
  });

  it('refuses a test before any cost indoors, near a person, beside loose fuel, without energy or a valid pair, and an unchanged repeat', () => {
    const w0 = stocked(),
      [striker, piece] = stones(w0),
      pair = { striker, piece };
    refused(
      place(stocked(), CAVE),
      act('test-pair', pair),
      /enclosed \(cave-1\)/,
    );
    refused(
      place(stocked(), NEAR, 'rook'),
      act('test-pair', pair),
      /Rook within 2 m, in the particle path/,
    );
    const loose = stocked();
    loose.stacks.push({
      id: 'item-loose-grass',
      resource: 'dry-grass',
      quantity: 1,
      quantityTenths: 10,
      position: { ...STAND },
      owner: null,
      origin: 'test-loose',
    });
    refused(
      loose,
      act('test-pair', pair),
      /loose combustible material within 0\.45 m/,
    );
    const poor = stocked();
    actor(poor).vitals.energy = 10.4;
    refused(poor, act('test-pair', pair), /10-energy reserve/);
    refused(
      stocked(),
      act('test-pair', { striker, piece: striker }),
      /two different items/,
    );
    refused(
      stocked(),
      act('test-pair', { striker, piece: item(w0, 'dry-grass') }),
      /not a rigid hard piece/,
    );
    refused(
      stocked(),
      act('test-pair', { striker, piece: item(w0, 'sand') }),
      /granular or plastic sand/,
    );
    refused(stocked(), act('test-pair', { striker }), /name your own piece/);
    // No automatic retry after an unchanged failure: the same pair is not struck again.
    const again = tested(),
      [s2, p2] = stones(again);
    Object.assign(actor(again).vitals, { energy: 40 });
    refused(
      again,
      act('test-pair', { striker: s2, piece: p2 }),
      /already gave no sparks in round \d+; nothing it depends on has changed/,
    );
  });

  it('lets a cold body test (not strenuous) but notes the continuing cold damage', () => {
    const w0 = stocked(),
      [striker, piece] = stones(w0);
    actor(w0).vitals.temperature = 5.9;
    const w = ok(step(w0, { edda: act('test-pair', { striker, piece }) }));
    expect(one(w, 'pair-tested').description).toMatch(
      /Your body is below 7: cold damage continues\./,
    );
  });

  it('refuses ignition before any cost: unavailable without a supported pair, and for each failed check', () => {
    // Everything that can be readied is ready: ignition is still unavailable.
    const all = refused(
      ready(),
      act('ignite', igniteArgs(READY)),
      /^No ignition: ignition is unavailable in this version/,
    );
    expect(all).toMatch(
      /stone on stone gave no sparks in test-pair \(round \d+\): not a verified pair/,
    );
    expect(all).toMatch(
      /is not verified spark-receptive: that needs sparks from a verified pair/,
    );
    expect(all).not.toMatch(
      /below 7|enclosed|within 2 m|extinguishing cover|reserve|name your/,
    );
    // Body below 7: strenuous striking.
    const cold = ready();
    actor(cold).vitals.temperature = 5.9;
    expect(
      refused(
        cold,
        act('ignite', igniteArgs(cold)),
        /below 7: strenuous striking is refused/,
      ),
    ).not.toMatch(/enclosed/);
    // An enclosed place, with no bed named.
    const cave = place(ready(), CAVE);
    const inside = refused(
      cave,
      act('ignite', { ...igniteArgs(cave), target: '' }),
      /enclosed \(cave-1\): strikes for fire are made only at an outdoor bed/,
    );
    expect(inside).toMatch(/name your prepared outdoor bed \(target\)/);
    // A bed without its extinguishing cover.
    refused(
      v7Clone(BARE),
      act('ignite', igniteArgs(BARE)),
      /no extinguishing cover: 0 kg of sand or clay/,
    );
    // A person within 2 m of the bed.
    const near = place(ready(), NEAR, 'rook');
    refused(near, act('ignite', igniteArgs(near)), /Rook within 2 m of /);
    // Too little energy for a strike round.
    const poor = ready();
    actor(poor).vitals.energy = 10.9;
    refused(
      poor,
      act('ignite', igniteArgs(poor)),
      /10-energy reserve \(this step 1\)/,
    );
    // An untested pair is not verified either.
    const fresh = prepareBed(stocked(), true);
    refused(
      fresh,
      act('ignite', igniteArgs(fresh)),
      /stone on stone has not passed test-pair/,
    );
  });

  it('keeps no strike attempt open: resume and cancel refuse at no cost, and no ignition attempt ever starts', () => {
    const w = ready();
    refused(w, act('resume'), /No paused action of yours to resume/);
    refused(w, act('cancel'), /No open action of yours to cancel/);
    // Repeated ignite rounds never open work, pay or light anything.
    let g = ready();
    for (let i = 0; i < 3; i++) {
      const r = step(g, { edda: act('ignite', igniteArgs(g)) });
      expect(r.outcomes.edda?.success).toBe(false);
      g = r.world;
    }
    expect(jobs(g).map((j) => j.mode)).toEqual(['test-pair']);
    expect(beds(g).every((o) => o.visual.state === 'prepared-unlit')).toBe(
      true,
    );
    expect(g.events.some((e) => e.type === `${FIRE}-ignited`)).toBe(false);
  });

  it('releases a left-open action once on cancel, and on death drops its samples where the person died', () => {
    /** The completed test reopened with 0.1 of a stone set aside under it. */
    const reopened = () => {
      const w = tested(),
        j = jobs(w).at(-1);
      if (!j) throw new Error('Missing action.');
      const [source] = owned(w, 'stone').filter((s) => !s.physical);
      if (!source) throw new Error('Missing stone.');
      source.quantity = Math.round(source.quantity * 10 - 1) / 10;
      source.quantityTenths = Math.round(source.quantity * 10);
      w.stacks.push({
        ...v7Clone(source),
        id: 'item-test-sample',
        quantity: 0.1,
        quantityTenths: 1,
        reservedFor: j.id,
      });
      Object.assign(j, { status: 'paused', escrow: ['item-test-sample'] });
      return { w, j: j.id };
    };
    const open = reopened();
    refused(open.w, act('resume'), /has no next step: ignition is unavailable/);
    const before = held(open.w, 'stone');
    let w = ok(step(open.w, { edda: act('cancel') }));
    expect(jobs(w).find((j) => j.id === open.j)?.status).toBe('stopped');
    expect(one(w, 'ended').data).toMatchObject({
      cause: 'cancel',
      surviving: [{ item: 'item-test-sample', quantity: 0.1 }],
    });
    expect(w.stacks.find((s) => s.id === 'item-test-sample')).toMatchObject({
      owner: 'edda',
      quantity: 0.1,
    });
    expect(
      w.stacks.find((s) => s.id === 'item-test-sample')?.reservedFor,
    ).toBeUndefined();
    expect(held(w, 'stone').tenths).toBe(before.tenths);
    refused(w, act('cancel'), /No open action of yours to cancel/);
    // Death ends it once and leaves the sample on the ground where Edda died.
    const dying = reopened().w;
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 2 });
    const deaths = actor(dying).life?.deaths ?? 0;
    w = step(dying).world;
    expect(actor(w).life?.deaths).toBe(deaths + 1);
    expect(jobs(w).find((j) => j.id === open.j)?.status).toBe('stopped');
    expect(one(w, 'ended').data).toMatchObject({ cause: 'death' });
    expect(w.stacks.find((s) => s.id === 'item-test-sample')).toMatchObject({
      owner: null,
      position: STAND,
    });
  });

  it('emits no reward, practice or confirmation event and no excluded word in what it shows', () => {
    const rounds: V7World[] = [];
    let w = stocked();
    const [striker, piece] = stones(w);
    w = ok(step(w, { edda: act('assess') }));
    rounds.push(w);
    w = ok(step(w, { edda: act('test-pair', { striker, piece }) }));
    rounds.push(w);
    for (const g of rounds) {
      const own = g.events.filter((e) => e.actor === 'edda');
      expect(own.length).toBeGreaterThan(0);
      for (const type of [
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ])
        expect(own.some((e) => e.type === type)).toBe(false);
      for (const e of mine(g))
        if (e.data.reward !== undefined) expect(e.data.reward).toBe('none');
      const shown = visibleText(g);
      expect(shown).not.toMatch(IMPORT_EXCLUDED_WORDS);
      expect(shown).not.toMatch(EXTRA_EXCLUDED);
      expect(shown).not.toMatch(MENTION);
    }
  });
});
