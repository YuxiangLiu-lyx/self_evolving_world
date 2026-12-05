import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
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
  V7Package,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'search-surfaces-by-touch';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const KNOWLEDGE = `${id}:report`;
const TOUCH = 'examine-material-by-touch';
const TOUCH_PATHS = `long:${TOUCH}:paths`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'touch-search-started',
  'touch-search-contact',
  'touch-search-obstruction',
  'touch-search-partial-stop',
  'touch-search-negative',
  'touch-search-completed',
  'touch-search-acquired',
  'touch-search-refused',
  'touch-search-interrupted',
  'touch-search-cancelled',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 159 packages registered before development-19 (everything up to
 * and including mobilize-physiological-reserves@1). */
const EXISTING_DIGEST =
  'bf48f3f47ac038d9ac7ba7083d94ebff3de080bda372641e3ae045f6b35b23cb';
/** The same map over the first 158, as asserted by mobilize-physiological-reserves@1. */
const RESERVE_DIGEST =
  '384785a6c2130dcf353e1cc65fd64d1207ca09ca6f1fdd894e6703fb39bf2b97';
const EARLIER = [
  'prepare-food-portions@1',
  'assemble-weather-shelter@1',
  'controlled-exertion@1',
  'separate-accessible-bark@1',
  'place-thermal-insulation@1',
  'tend-small-warming-fire@1',
  'passive-thermal-contact@1',
  'percussion-fire-start@1',
  'assess-friction-ignition@1',
  'assess-cold-response@1',
  'reserve-thermoregulation@1',
  'scan-local-surroundings@1',
  'assess-food-acquisition@1',
  'examine-material-by-hand@1',
  'examine-material-by-touch@1',
  'assess-fasting-metabolism@1',
  'mobilize-physiological-reserves@1',
];
/** Rook's round-138 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND138 = {
  health: 26.72672354,
  energy: 28.61713058,
  satiety: 0,
  temperature: 1.604099,
};
/** The round-138 time of year: light inside cave-1 is below the 0.1 low-light line. */
const DARK = 513;
/** Summer noon: light inside cave-1 is above the line. */
const NOON = 176;
const FOOD = [
  'berry',
  'root',
  'apple',
  'plum',
  'hazelnut',
  'walnut',
  'acorn',
  'tuber',
  'fern-root',
  'mushroom',
  'red-fungus',
  'fish',
];
const PURPOSE = 'search the floor within reach for loose food';

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const pkgOf = (): V7Package => {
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
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'rook' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const now = (w: V7World) =>
  mine(w)
    .filter((e) => e.tick === w.tick)
    .map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.rook?.success, r.outcomes.rook?.reason).toBe(true);
  expect(r.outcomes.rook?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, purpose: PURPOSE, ...args },
});
const vitals = (w: V7World) => actor(w).vitals;
const reportOf = (w: V7World, type: string) =>
  one(w, type).data.report as V7Data;
const codes = (w: V7World) =>
  one(w, 'touch-search-refused').data.reasonCodes as string[];
/** Every food unit in the world: plant stock and items. */
const food = (w: V7World) =>
  w.objects
    .filter(
      (o) =>
        typeof o.data.resource === 'string' &&
        FOOD.includes(o.data.resource) &&
        typeof o.data.stock === 'number',
    )
    .reduce((s, o) => s + Number(o.data.stock), 0) +
  w.stacks
    .filter((s) => FOOD.includes(s.resource))
    .reduce((s, x) => s + x.quantity, 0);
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** A refused attempt spends nothing and leaves the world as an idle round would, apart from its
 * own refusal event. */
function refused(w: V7World, action: V7Action, code: string) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(r.outcomes.rook?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), 'touch-search-refused']);
  expect(codes(r.world)).toContain(code);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE, TOUCH_PATHS])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(one(r.world, 'touch-search-refused').data).toMatchObject({
    status: 'refused',
    paidEnergy: 0,
    elapsedWork: { energy: 0, rounds: 0 },
    coverage: null,
    reward: 'none',
    visual: {
      handMotion: false,
      footprintShown: false,
      foodShown: false,
      inHand: false,
    },
  });
  return r.world;
}
/** A loose item lying at a place, as a drop would leave it; its id names no material. */
function lay(w: V7World, resource: string, at = CAVE, quantity = 1, tag = 'a') {
  w.stacks.push({
    id: `test-loose-${tag}`,
    resource,
    quantity,
    position: { ...at },
    owner: null,
    origin: 'test',
  });
  return w;
}

/** Rook studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { rook: LEARN });
  expect(r.outcomes.rook?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** An eligible person inside cave-1 in the dark, warm and fed, nothing owned, who also knows
 * examine-material-by-touch (to establish a hand path without light). */
const WARM = (() => {
  const w = v7Clone(STUDIED);
  w.time = DARK;
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, {
    ...ROUND138,
    health: 90,
    satiety: 40,
    temperature: 20,
  });
  if (!a.mastered.includes(TOUCH)) a.mastered.push(TOUCH);
  a.memory.discoveries = {
    ...a.memory.discoveries,
    berry: { nutrition: 8, toxicity: 0, observedAt: 67 },
    plum: { nutrition: 10, toxicity: 0, observedAt: 80 },
  };
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  return w;
})();
const warm = () => v7Clone(WARM);
/** Rook as at round 138: body 1.60, health 26.7, starving, in the dark, nothing owned. */
const rook138 = () => {
  const w = warm();
  Object.assign(actor(w).vitals, ROUND138);
  return w;
};
const ASSESS: V7Action = {
  interface: TOUCH,
  args: { mode: 'tactile-assess', purpose: PURPOSE },
};
/** The dark default patch after one tactile-assess has established its hand path. */
const ASSESSED = ok(step(warm(), { rook: ASSESS }));
const assessed = () => v7Clone(ASSESSED);
const SEARCHED = ok(step(assessed(), { rook: act('search') }));
/** Daylight inside the cave: ordinary sight establishes the path and identifies. */
const lit = () => {
  const w = warm();
  w.time = NOON;
  return w;
};

describe('searching reachable surfaces by touch in ex27', () => {
  it('is registered last in development-19 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[18]).toBe(pkg);
    expect(scoped.slice(0, 17)).toEqual(
      EARLIER.map((r) => V7_PACKAGES.find((p) => `${p.id}@1` === r)),
    );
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
      'examine-material-by-touch@1',
      'examine-material-by-hand@1',
      'assess-food-acquisition@1',
      'controlled-exertion@1',
      'base:pickup:1',
      'base:gather:1',
      'base:eat:1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'tactileExaminationSense',
      'TACTILE_EXAMINATION_PATHS',
      'handExaminationPreview',
      'handExaminationEntity',
      'foodAssessmentRehearse',
      'forest.pickup',
      'forest.gather',
      'v7Spend',
      'openRemember',
      'forestEvent',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: { target: 'optional-exact-visible' },
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'touch-search-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['search', 'collect', 'resume', 'cancel']);
    expect(props.side).toEqual({ type: 'number', minimum: 0.01, maximum: 0.1 });
    expect(props.maxEnergy).toEqual({
      type: 'number',
      minimum: 0,
      maximum: 0.5,
    });
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const e of p.events ?? []) expect(EVENTS).not.toContain(e);
    }
    const g = installed();
    expect(g.revisions).toEqual([
      'foundation-forest@1',
      'foundation-open@1',
      'foundation-expression@1',
      ...EARLIER,
      REVISION,
    ]);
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
    // Every package registered before development-19, by id@version, is byte-identical.
    const digest = (list: V7Package[]) =>
      sha(
        Object.fromEntries(
          list
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    const last = V7_PACKAGES.findIndex(
      (p) => p.id === 'mobilize-physiological-reserves',
    );
    const existing = V7_PACKAGES.slice(0, last + 1);
    expect(existing).toHaveLength(159);
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 158))).toBe(RESERVE_DIGEST);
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

  it('takes one study round at no energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { rook: act('search') });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('sweeps an eligible dark patch once for 0.5 energy and one round, reporting a negative only for the swept footprint', () => {
    const before = assessed(),
      idle = step(before).world,
      w = SEARCHED;
    expect(now(w)).toEqual(['touch-search-started', 'touch-search-negative']);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(vitals(w).temperature).toBe(vitals(idle).temperature);
    expect(vitals(w).health).toBe(vitals(idle).health);
    expect(vitals(w).satiety).toBe(vitals(idle).satiety);
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    expect(food(w)).toBe(food(idle));
    const report = reportOf(w, 'touch-search-negative');
    expect(report).toMatchObject({
      mode: 'search',
      purpose: PURPOSE,
      target: 'cave-1',
      targetRevision: 'foundation-forest@1',
      patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0 },
      coverage: { covered: 5, obstructed: 0, unexamined: 0 },
      obstructedBy: [],
      contacts: [],
      result: 'completed-negative',
      paid: { energy: 0.5, rounds: 1 },
      measured: {
        lanesCovered: 5,
        lanes: 5,
        areaCovered: 0.01,
        depthReached: 0,
        displacement: 0,
        looseObjectContacts: 0,
      },
    });
    expect(report.negativeScope).toMatch(/5 swept lane/);
    expect(report.unknown).toContain('low light: contacts stay unidentified');
    expect(report.safety).toMatch(/body 7\+/);
    expect(actor(w).extensionState[REPORTS]).toEqual([report]);
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed-negative',
      committed: true,
      paidEnergy: 0.5,
      coveredLanes: 5,
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      subject: id,
      property: 'touch search',
      method: 'touch',
      verified: false,
    });
  });

  it('detects a loose item only where the hand sweeps, by touch, and never identifies or moves it in the dark', () => {
    const base = assessed();
    // One berry in the patch, one just outside it but in plain reach: only the first is contacted.
    lay(base, 'berry', { x: CAVE.x + 0.03, y: CAVE.y }, 1, 'in');
    lay(base, 'berry', { x: CAVE.x + 0.2, y: CAVE.y }, 1, 'out');
    // The patch signature changed with the new items, but the hand path's known-geometry key did not.
    const w = ok(step(base, { rook: act('search') })),
      idle = step(base).world;
    expect(now(w)).toEqual([
      'touch-search-started',
      'touch-search-contact',
      'touch-search-completed',
    ]);
    const contact = one(w, 'touch-search-contact').data.contact as V7Data;
    expect(contact).toMatchObject({
      id: 'test-loose-in',
      kind: 'loose object contact',
      identified: false,
      confidence: 'contact certain; identity none',
      felt: {
        firmness: 'yields to light pressure',
        handling: 'nudged gently and returned; displacement 0; not lifted',
      },
    });
    expect(JSON.stringify(contact)).not.toMatch(/berry/);
    const text = JSON.stringify(mine(w).filter((e) => e.tick === w.tick));
    expect(text).not.toContain('test-loose-out');
    expect(w.stacks).toEqual(idle.stacks);
    expect(food(w)).toBe(food(idle));
    expect(vitals(w).satiety).toBe(vitals(idle).satiety);
    // An energy ceiling of 0.2 sweeps two lanes from the near edge: the far item is never felt.
    const far = assessed();
    lay(far, 'berry', { x: CAVE.x + 0.045, y: CAVE.y }, 1, 'far');
    const part = ok(step(far, { rook: act('search', { maxEnergy: 0.2 }) }));
    expect(now(part)).toEqual([
      'touch-search-started',
      'touch-search-partial-stop',
    ]);
    expect(vitals(part).energy).toBeCloseTo(
      vitals(step(far).world).energy - 0.2,
      8,
    );
    const stop = one(part, 'touch-search-partial-stop').data;
    expect(stop).toMatchObject({
      coverage: { lanes: 5, covered: 2, obstructed: 0, unexamined: 3 },
      elapsedWork: { energy: 0.2, rounds: 1 },
      visual: { footprintShown: true, foodShown: false },
    });
    expect(JSON.stringify(stop)).not.toContain('test-loose-far');
  });

  it('stops at a fixed object in the footprint and reports covered, obstructed and unexamined lanes', () => {
    const w = lit(),
      plant = w.objects.find((o) => o.id === 'wild-berry-1');
    if (!plant) throw new Error('Missing wild-berry-1.');
    w.objects.push({
      ...v7Clone(plant),
      id: 'test-fixed-stem',
      spatial: {
        ...plant.spatial,
        x: CAVE.x + 0.34,
        y: CAVE.y,
        solid: false,
        shape: { kind: 'circle', radius: 0.02 },
      },
    });
    const r = ok(
      step(w, { rook: act('search', { x: CAVE.x + 0.3, y: CAVE.y }) }),
    );
    expect(now(r)).toEqual([
      'touch-search-started',
      'touch-search-obstruction',
      'touch-search-partial-stop',
    ]);
    expect(one(r, 'touch-search-obstruction').data).toMatchObject({
      obstructedBy: ['test-fixed-stem'],
    });
    const report = reportOf(r, 'touch-search-partial-stop');
    expect(report).toMatchObject({
      coverage: { covered: 3, obstructed: 1, unexamined: 1 },
      obstructedBy: ['test-fixed-stem'],
      paid: { energy: 0.4, rounds: 1 },
    });
    expect(report.stopReason).toMatch(/lane 4/);
    expect(r.objects).toEqual(step(w).world.objects);
  });

  it('refuses before any cost: body below 7, health below 20, energy, reach, unknown or blocked path, ceilings and bounds', () => {
    const cold = assessed();
    actor(cold).vitals.temperature = 5;
    refused(cold, act('search'), 'body-below-7');
    const weak = assessed();
    actor(weak).vitals.health = 15;
    refused(weak, act('search'), 'health-below-20');
    const tired = assessed();
    actor(tired).vitals.energy = 10.4;
    refused(tired, act('search'), 'energy-below-10.5');
    refused(
      assessed(),
      act('search', { x: CAVE.x + 1, y: CAVE.y }),
      'out-of-reach',
    );
    // Dark and never assessed: the hand path is unknown.
    refused(warm(), act('search'), 'hand-path-unknown');
    refused(assessed(), act('search', { maxEnergy: 0.05 }), 'energy-ceiling');
    refused(assessed(), act('search', { maxRounds: 0 }), 'time-ceiling');
    // A footprint wider than 0.1 m fails the parameter contract before the handler, at no cost.
    const wide = step(assessed(), { rook: act('search', { side: 0.5 }) });
    expect(wide.outcomes.rook?.success).toBe(false);
    expect(vitals(wide.world)).toEqual(vitals(step(assessed()).world));
    refused(assessed(), act('search', { purpose: '' }), 'no-purpose');
    refused(
      assessed(),
      act('search', { target: 'wild-berry-1' }),
      'unknown-target',
    );
  });

  it('keeps the body lines for a Rook-like actor at round 138 and says why no distinct cold mechanism exists', () => {
    const w = rook138();
    const r = refused(w, act('search'), 'body-below-7');
    const data = one(r, 'touch-search-refused').data;
    expect(data.reasonCodes).toEqual(
      expect.arrayContaining([
        'body-below-7',
        'predicted-below-7',
        'predicted-health-below-20',
        'hand-path-unknown',
      ]),
    );
    const safety = data.safety as Record<string, string>;
    expect(safety.resolution).toMatch(/body 7\+/);
    expect(safety.obstacle).toMatch(/no hand or skin temperature/);
    expect(safety.hunger).toMatch(/hunger damage/);
    // Even with a hand path established, the trial stays refused for this body.
    const pathed = assessed();
    Object.assign(actor(pathed).vitals, ROUND138);
    const again = refused(pathed, act('search'), 'body-below-7');
    expect(codes(again)).not.toContain('hand-path-unknown');
    expect(codes(again)).toContain('predicted-health-below-20');
    // Collection is refused too; no food appears.
    const lying = lay(rook138(), 'berry', CAVE, 1, 'r');
    lying.time = NOON;
    refused(lying, act('collect', { target: 'test-loose-r' }), 'body-below-7');
    expect(food(step(lying, { rook: act('search') }).world)).toBe(
      food(step(lying).world),
    );
  });

  it('collects only an identified item after the live pickup checks, by exact transfer, and never eats it', () => {
    // In the dark a contact is not identified: collect is refused.
    const dark = assessed();
    lay(dark, 'berry', CAVE, 1, 'd');
    const felt = ok(step(dark, { rook: act('search') }));
    expect(
      (one(felt, 'touch-search-contact').data.contact as V7Data).identified,
    ).toBe(false);
    refused(felt, act('collect', { target: 'test-loose-d' }), 'not-identified');
    // In light the search identifies it; collect then moves exactly the requested quantity.
    const day = lit();
    lay(day, 'berry', CAVE, 1, 'l');
    const seen = ok(step(day, { rook: act('search') }));
    const contact = one(seen, 'touch-search-contact').data.contact as V7Data;
    expect(contact).toMatchObject({ id: 'test-loose-l', identified: true });
    const idle = step(seen).world;
    const got = ok(
      step(seen, {
        rook: act('collect', { target: 'test-loose-l', quantity: 0.3 }),
      }),
    );
    expect(now(got)).toEqual(['touch-search-acquired']);
    const types = got.events
      .filter((e) => e.actor === 'rook' && e.tick === got.tick)
      .map((e) => e.type);
    expect(types).toContain('picked-up');
    expect(types).not.toContain('ate');
    const ground = got.stacks.find((s) => s.id === 'test-loose-l'),
      owned = got.stacks.filter(
        (s) => s.owner === 'rook' && s.resource === 'berry',
      );
    expect(ground?.quantity).toBeCloseTo(0.7, 8);
    expect(owned).toHaveLength(1);
    expect(owned[0]?.quantity).toBeCloseTo(0.3, 8);
    expect(food(got)).toBeCloseTo(food(idle), 8);
    expect(vitals(got).satiety).toBe(vitals(idle).satiety);
    const data = one(got, 'touch-search-acquired').data;
    const paid = Number(data.paidEnergy);
    expect(paid).toBeGreaterThan(0);
    expect(vitals(got).energy).toBeCloseTo(vitals(idle).energy - paid, 8);
    expect(data).toMatchObject({
      transfer: {
        from: 'test-loose-l',
        item: owned[0]?.id,
        resource: 'berry',
        quantity: 0.3,
        via: 'pickup',
      },
      visual: { inHand: true, eatingShown: false, nutritionShown: false },
    });
    // A source with stock 0 fails the live gather check; nothing is created.
    const plant = lit();
    actor(plant).position = { x: 33.75 + 0.5, y: 8.75 };
    const bush = plant.objects.find((o) => o.id === 'wild-berry-1');
    if (!bush) throw new Error('Missing wild-berry-1.');
    bush.data.stock = 0;
    refused(
      plant,
      act('collect', { target: 'wild-berry-1', quantity: 1 }),
      'live-check-failed',
    );
  });

  it('keeps one paid step per request: resume never repeats paid work, cancel is free, death ends an open step', () => {
    refused(assessed(), act('resume'), 'nothing-open');
    const open = (w: V7World, committed: boolean) => {
      const prior = actor(w).extensionState[TOUCH_PATHS] as string[];
      actor(w).extensionState[STATE] = {
        operation: id,
        actionId: 'search-test-open',
        actor: 'rook',
        mode: 'search',
        status: 'searching',
        purpose: PURPOSE,
        target: 'cave-1',
        targetRevision: 'foundation-forest@1',
        patch: { ...CAVE, side: 0.1, area: 0.01, depth: 0 },
        key: prior.at(-1) ?? '',
        maxEnergy: 0.5,
        startTick: w.tick - 1,
        endTick: null,
        paidEnergy: committed ? 0.5 : 0,
        committed,
        coveredLanes: committed ? 5 : 0,
        report: null,
        stopReason: null,
      };
      return w;
    };
    const unpaid = open(assessed(), false),
      idle = step(unpaid).world;
    const resumed = ok(step(unpaid, { rook: act('resume') }));
    expect(now(resumed)).toEqual([
      'touch-search-started',
      'touch-search-negative',
    ]);
    expect(vitals(resumed).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(one(resumed, 'touch-search-negative').data.actionId).toBe(
      'search-test-open',
    );
    const paid = open(assessed(), true);
    const again = ok(step(paid, { rook: act('resume') }));
    expect(now(again)).toEqual(['touch-search-interrupted']);
    expect(vitals(again).energy).toBe(vitals(step(paid).world).energy);
    // A changed place on resume is refused at no cost.
    const moved = open(assessed(), false);
    actor(moved).position = { x: CAVE.x + 0.1, y: CAVE.y };
    refused(moved, act('resume'), 'changed');
    const cancelled = ok(
      step(open(assessed(), false), { rook: act('cancel') }),
    );
    expect(now(cancelled)).toEqual(['touch-search-cancelled']);
    expect(actor(cancelled).extensionState[STATE]).toMatchObject({
      status: 'cancelled',
    });
    const nothing = ok(step(assessed(), { rook: act('cancel') }));
    expect(now(nothing)).toEqual(['touch-search-cancelled']);
    expect(vitals(nothing).energy).toBe(vitals(step(assessed()).world).energy);
    const dying = open(assessed(), false);
    const pkg = pkgOf();
    pkg.onDeath?.(dying, actor(dying));
    expect(actor(dying).extensionState[STATE]).toMatchObject({
      status: 'interrupted',
      stopReason: 'ended by death',
    });
  });

  it('emits its events with their metadata, no reward event, no food or eating visuals and no excluded word', () => {
    const w = SEARCHED,
      actionId = reportOf(w, 'touch-search-negative').report;
    for (const e of mine(w).filter((e) => e.tick === w.tick)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'rook',
        round: w.tick,
        actionId,
        mode: 'search',
        position: CAVE,
        targetReference: 'cave-1',
        targetRevision: 'foundation-forest@1',
        patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0 },
        bounds: { depth: 0 },
        coverage: { lanes: 5, covered: 5 },
        elapsedWork: { energy: 0.5, rounds: 1 },
        reward: 'none',
        visual: {
          component: 'touch-search',
          handMotion: true,
          footprintShown: true,
          darknessKept: true,
          foodShown: false,
          edibleIcon: false,
          inHand: false,
          eatingShown: false,
          nutritionShown: false,
          animate: false,
        },
      });
      expect(Array.isArray(e.data.contactEvidence)).toBe(true);
      expect(Array.isArray(e.data.reasonCodes)).toBe(true);
      expect(e.data.qualified).toBeUndefined();
    }
    expect(one(w, 'touch-search-negative').data).toMatchObject({
      status: 'completed-negative',
      outcome: 'completed-negative',
      confidence: 'no loose item rests in the swept lanes',
    });
    // No reward, satisfaction, confirmation, trial, eating or movement event this round.
    const idle = step(assessed()).world;
    const extra = w.events
      .filter((e) => e.actor === 'rook' && e.tick === w.tick)
      .map((e) => e.type)
      .filter((t) => !MINE.has(t));
    expect(extra).toEqual(
      idle.events
        .filter((e) => e.actor === 'rook' && e.tick === idle.tick)
        .map((e) => e.type)
        .filter((t) => t !== 'waited'),
    );
    for (const t of [
      'satisfaction',
      'information-confirmed',
      'trial-result',
      'ate',
      'gathered',
      'picked-up',
      'moved',
    ])
      expect(extra).not.toContain(t);
    expect(actor(w).wellbeing.total).toBeLessThanOrEqual(
      actor(idle).wellbeing.total,
    );
    const no = step(rook138(), { rook: act('search') }).world;
    const text = JSON.stringify(
      [w, no].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
