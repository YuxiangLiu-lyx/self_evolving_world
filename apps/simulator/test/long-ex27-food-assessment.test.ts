import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Reach,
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

const id = 'assess-food-acquisition';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const KNOWLEDGE = `${id}:report`;
const SCAN = 'scan-local-surroundings';
const SCAN_REPORTS = `long:${SCAN}:reports`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'assessment-started',
  'assessment-completed',
  'assessment-refused',
  'assessment-cancelled',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 154 packages registered before this one (its first 153 still
 * match the digest asserted by scan-local-surroundings@1). */
const EXISTING_DIGEST =
  'b95fb5c021825f0ebe7c1713b89125acabe0c47a4f2a8008e3a2ea1b8471737e';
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
];
/** Rook's round-128 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND128 = {
  health: 52.95336596,
  energy: 18.30326896,
  satiety: 6.8,
  temperature: 0.9343585,
};
/** Daylight outdoors, low light inside cave-1; night at the scenario's first round. */
const DAY = 500;
const NIGHT = 375;
/** Outside, west of cave-1, with wild-berry-2 in plain sight but out of reach. */
const OUTSIDE = { x: 30.2, y: 12.2 };
/** Beside wild-berry-2, within its interaction reach. */
const BESIDE = { x: 30.63, y: 11.3 };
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
  args: { mode, ...args },
});
const vitals = (w: V7World) => actor(w).vitals;
const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (w: V7World) =>
  one(w, 'assessment-completed').data.report as V7Data;
const options = (w: V7World) => report(w).candidates as V7Data[];
const plant = (w: V7World, name: string) => {
  const o = w.objects.find((o) => o.id === name);
  if (!o) throw new Error(`Missing ${name}.`);
  return o;
};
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
/** A refused attempt spends nothing and leaves the world as an idle round would, apart from
 * its own refusal event. */
function refused(w: V7World, action: V7Action, reason: RegExp) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(r.outcomes.rook?.reason).toMatch(reason);
  expect(r.outcomes.rook?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), 'assessment-refused']);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  return r.world;
}
/** An owned berry item, as gathering would leave it. */
function own(w: V7World, quantity = 2) {
  w.stacks.push({
    id: 'test-owned-berry',
    resource: 'berry',
    quantity,
    position: { ...actor(w).position },
    owner: 'rook',
    origin: 'wild-berry-2',
  });
  return w;
}
/** Dated sightings in Rook's own records of sources far out of sight. */
function remember(w: V7World, stockThen: number) {
  const far = w.objects.filter(
    (o) =>
      o.data.resource === 'berry' &&
      typeof o.data.stock === 'number' &&
      Math.hypot(o.spatial.x - CAVE.x, o.spatial.y - CAVE.y) > 12,
  );
  const [a, b] = far;
  if (!a || !b) throw new Error('Missing distant berry plants.');
  for (const o of [a, b]) {
    const copy = v7Clone(o);
    copy.data.stock = stockThen;
    actor(w).memory.objects = [
      ...actor(w).memory.objects.filter((m) => m.object.id !== o.id),
      { object: copy, seenAt: w.tick - 15 },
    ];
  }
  return [a.id, b.id];
}

/** Rook studies this operation (1 round); scan-local-surroundings is already his. */
const STUDIED = (() => {
  const r = step(installed(), { rook: LEARN });
  expect(r.outcomes.rook?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Rook as at round 128: inside cave-1 by day, nothing owned, both cave berry plants empty,
 * his remembered sources empty when last seen; wild-berry-2 outside carries 2 ripe units. */
const BASE = (() => {
  const w = v7Clone(STUDIED);
  w.time = DAY;
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, ROUND128);
  if (!a.mastered.includes(SCAN)) a.mastered.push(SCAN);
  a.memory.discoveries = {
    ...a.memory.discoveries,
    berry: { nutrition: 18, toxicity: 0, observedAt: 0 },
  };
  // Every food source in his own records was empty when last seen.
  for (const m of a.memory.objects)
    if (
      typeof m.object.data.resource === 'string' &&
      FOOD.includes(m.object.data.resource) &&
      typeof m.object.data.stock === 'number'
    )
      m.object.data.stock = 0;
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  plant(w, 'wild-berry-0').data.stock = 0;
  plant(w, 'wild-berry-1').data.stock = 0;
  plant(w, 'wild-berry-2').data.stock = 2;
  return w;
})();
/** ...and his last scan from that place limited by walls and low light. */
const ROOK = (() => {
  const w = v7Clone(BASE);
  remember(w, 0);
  const r = step(w, {
    rook: { interface: SCAN, args: { mode: 'scan', sector: 'all' } },
  });
  return ok(r);
})();
const rook = () => v7Clone(ROOK);
/** The same Rook before any scan from that place. */
const unscanned = () => {
  const w = v7Clone(BASE);
  remember(w, 0);
  return w;
};
const ASSESSED = ok(step(rook(), { rook: act('assess') }));
/** An assessment paid in an earlier round that never completed. */
function open(w: V7World) {
  actor(w).extensionState[STATE] = {
    operation: id,
    actionId: 'assessment-test-open',
    actor: 'rook',
    mode: 'assess',
    status: 'assessing',
    tick: w.tick,
    paidEnergy: 0.2,
    report: null,
    stopReason: null,
  };
  return w;
}

describe('assessing food acquisition in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[12]).toBe(pkg);
    expect(scoped.slice(0, 13)).toEqual([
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
      'scan-local-surroundings@1',
      'perception:local-area-scan:stationary-sight:1',
      'base:navigate:1',
      'kernel.navigate',
      'foundation-forest@1',
      'base:gather:1',
      'forest.gather',
      'base:eat:1',
      'forest.eat',
      'assess-friction-ignition@1',
      'assess-cold-response@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'localScanFootprint',
      'forestRoute',
      'v7NavigationTarget',
      'v7Spend',
      'openRemember',
      'forestEvent',
      'FOREST_BASE',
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
      dependencies: { abilities: [], resources: [], knowledge: [] },
      references: {},
      practiceEvidence: 'assessment-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'reassess',
      'cancel',
    ]);
    expect(ability.parameters.properties?.target).toBeUndefined();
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
    // Every package registered before this one, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    const map = Object.fromEntries(
      existing
        .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    expect(Object.keys(map)).toHaveLength(154);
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

  it('takes one study round and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { rook: act('assess') });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('assesses Rook in cave-1 for one round and 0.2 energy below body 7: no food acquisition option and no useful trial are established; nothing moves, is gathered or eaten', () => {
    const w = ASSESSED,
      idle = step(rook()).world;
    expect(w.tick).toBe(ROOK.tick + 1);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    for (const k of ['health', 'satiety', 'temperature'] as const)
      expect(vitals(w)[k]).toBe(vitals(idle)[k]);
    expect(vitals(w).temperature).toBeLessThan(7);
    // No movement, gathering, eating, food, nutrition, healing or heat.
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    expect(food(w)).toBe(food(idle));
    expect(food(w)).toBe(food(ROOK));
    expect(types(w)).toEqual(['assessment-started', 'assessment-completed']);
    const r = report(w);
    expect(r).toMatchObject({
      actor: 'rook',
      mode: 'assess',
      observedAt: w.tick,
      status: 'no-option-established',
      acquisition: 'no food acquisition option is established',
      sought: 'any',
      ceilings: { rounds: 1, distance: 0, energy: 0.2 },
      body: {
        temperature: vitals(ROOK).temperature,
        health: vitals(ROOK).health,
        energy: vitals(ROOK).energy,
        satiety: vitals(ROOK).satiety,
        indoor: true,
        enclosure: 'cave-1',
        coldLine: 7,
      },
      trial: null,
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
      newInformation: true,
      repeats: null,
    });
    expect(Number((r.body as V7Data).energyAfterPayment)).toBeCloseTo(
      vitals(ROOK).energy - 0.2,
      8,
    );
    expect(str(r.noTrial)).toMatch(/^no useful trial is yet established/);
    expect(str(r.survival)).toMatch(/^not certified/);
    expect(str(r.never)).toMatch(/no movement, gathering, eating/);
    expect(options(w)).toEqual([]);
    const ev = r.evidence as V7Data;
    expect(ev.owned).toEqual([]);
    expect(ev.observedEmpty).toEqual(['wild-berry-0', 'wild-berry-1']);
    // The stored scan report is read itself, with its full examined footprint.
    const scan = actor(ROOK).extensionState[SCAN_REPORTS] as V7Data[];
    expect(ev.scans).toEqual([
      expect.objectContaining({
        report: scan[0]?.report,
        observedAt: ROOK.tick,
        examinedCells: ((scan[0]?.footprint as V7Data).examined as string[])
          .length,
      }),
    ]);
    expect(ev.coverageNow).toMatchObject({ unexamined: 0, lowLightLine: 0.1 });
    // Remembered sources are dated leads, never stocked.
    const remembered = ev.remembered as V7Data[];
    expect(remembered.length).toBeGreaterThanOrEqual(2);
    for (const m of remembered) {
      expect(m.stockThen).toBe(0);
      expect(str(m.status)).toMatch(/never treated as stocked now/);
    }
    // Dated evidence references with revisions and the cost of this round only.
    const sources = r.sources as V7Data[];
    expect(sources.map((s) => s.id)).toEqual(
      expect.arrayContaining(['wild-berry-0', 'wild-berry-1', scan[0]?.report]),
    );
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      tick: w.tick,
      verified: false,
      value: { status: 'no-option-established', trial: null },
    });
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      paidEnergy: 0.2,
    });
  });

  it('establishes acquisition only from an owned edible item or a stocked source in reach whose every check, cost and safety is established', () => {
    // An owned berry item with a harmless eating record: eat, 1 round, its real energy.
    const w1 = ok(step(own(rook()), { rook: act('assess') }));
    const idle1 = step(own(rook())).world;
    expect(report(w1).status).toBe('established-acquisition');
    const eat = options(w1).find((o) => o.target === 'test-owned-berry');
    expect(eat).toMatchObject({
      sequence: 'eat-owned',
      resource: 'berry',
      quantity: 1,
      rounds: 1,
      distance: 0,
      label: 'verified feasible',
      blocked: [],
      unknown: [],
    });
    expect(Number(eat?.energy)).toBeGreaterThan(0);
    // Only assessed: the item, the food and the body are as an idle round leaves them.
    expect(w1.stacks).toEqual(idle1.stacks);
    expect(food(w1)).toBe(food(idle1));
    expect(vitals(w1).satiety).toBe(vitals(idle1).satiety);
    // An unknown safety forbids the label: the same item with no eating record of berries.
    const unsure = own(rook());
    delete actor(unsure).memory.discoveries?.berry;
    const w2 = ok(step(unsure, { rook: act('assess') }));
    expect(report(w2).status).not.toBe('established-acquisition');
    expect(report(w2).acquisition).toBe(
      'no food acquisition option is established',
    );
    expect(options(w2)[0]).toMatchObject({ label: 'conditional' });
    expect(str(options(w2)[0]?.unknown)).toMatch(/safety are unknown/);
    // A stocked source in reach: gather then eat, 2 rounds, by their own handlers.
    const beside = rook();
    actor(beside).position = { ...BESIDE };
    expect(v7Reach(actor(beside), plant(beside, 'wild-berry-2').spatial)).toBe(
      true,
    );
    const w3 = ok(step(beside, { rook: act('assess') }));
    const idle3 = step(v7Clone(beside)).world;
    const near = options(w3).find((o) => o.target === 'wild-berry-2');
    expect(near).toMatchObject({
      sequence: 'gather-then-eat',
      rounds: 2,
      distance: 0,
      label: 'verified feasible',
    });
    // gather's 2 energy for one unit plus eat's own effort.
    expect(Number(near?.energy)).toBeGreaterThan(2);
    expect(report(w3).status).toBe('established-acquisition');
    expect(plant(w3, 'wild-berry-2').data.stock).toBe(2);
    expect(w3.stacks).toEqual(idle3.stacks);
    // In sight but out of reach: travel beyond the zero movement ceiling is not established.
    // One idle round there first, so that ordinary sight records what is in view.
    const moved = rook();
    actor(moved).position = { ...OUTSIDE };
    const outside = step(moved).world;
    const w4 = ok(step(outside, { rook: act('assess') }));
    const far = options(w4).find((o) => o.target === 'wild-berry-2');
    expect(far?.label).toBe('conditional');
    expect(str(far?.blocked)).toMatch(/exceeds your movement ceiling 0/);
    // An unknown cost forbids the label: a source not yet in his records has no navigate
    // route, so its travel stays unknown even with a wide ceiling.
    const blind = options(
      ok(step(v7Clone(moved), { rook: act('assess', { maxDistance: 10 }) })),
    ).find((o) => o.target === 'wild-berry-2');
    expect(blind).toMatchObject({
      label: 'conditional',
      rounds: null,
      energy: null,
    });
    expect(str(blind?.unknown)).toMatch(/route unknown/);
    // A wider ceiling: navigate's route and step rule cost the travel, but with the body
    // below 7 the open-ground exposure is unverified, so the label stays conditional.
    const w5 = ok(
      step(v7Clone(outside), { rook: act('assess', { maxDistance: 10 }) }),
    );
    const cold = options(w5).find((o) => o.target === 'wild-berry-2');
    expect(cold?.label).toBe('conditional');
    expect(cold?.actions).toEqual([
      expect.stringContaining('kernel.navigate'),
      expect.stringContaining('forest.gather'),
      expect.stringContaining('forest.eat'),
    ]);
    expect(str(cold?.unknown)).toMatch(/safety unverified/);
    // A warm body: every cost and check is established; still nothing moves.
    const warm = v7Clone(outside);
    actor(warm).vitals.temperature = 15;
    const w6 = ok(step(warm, { rook: act('assess', { maxDistance: 10 }) }));
    const go = options(w6).find((o) => o.target === 'wild-berry-2');
    expect(go).toMatchObject({ label: 'verified feasible', blocked: [] });
    expect(Number(go?.distance)).toBeGreaterThan(0);
    expect(Number(go?.rounds)).toBeGreaterThan(2);
    expect(report(w6).status).toBe('established-acquisition');
    expect(actor(w6).position).toEqual(actor(warm).position);
  });

  it('proposes a stationary scan only over lit, in-range cells no stored scan has examined, and never treats remembered sources as stocked or reads hidden stock', () => {
    // No stored scan from the cave by day: the lit cells in sight are unexamined.
    const fresh = unscanned();
    const w = ok(step(fresh, { rook: act('assess') }));
    const r = report(w);
    expect(r.status).toBe('information-trial-only');
    expect(r.acquisition).toBe('no food acquisition option is established');
    const trial = r.trial as V7Data;
    expect(trial).toMatchObject({
      args: { mode: 'scan', sector: 'all', radius: 5, seek: 'exposed-food' },
      viewpoint: CAVE,
      limits: { rounds: 1, distance: 0, energy: 0.2 },
      cost: { rounds: 1, energy: 0.2, movement: 0, material: 'none' },
      blocked: [],
    });
    expect(str(trial.uncertainty)).toMatch(/does not imply food will be found/);
    expect(Number((trial.target as V7Data).unexaminedLitCells)).toBeGreaterThan(
      0,
    );
    // A trial energy ceiling below 0.2 blocks it: nothing is established.
    const low = ok(
      step(v7Clone(fresh), { rook: act('assess', { maxEnergy: 0.1 }) }),
    );
    expect(report(low).status).toBe('no-option-established');
    expect(str(report(low).noTrial)).toMatch(/trial energy ceiling/);
    // At night nothing is lit: no useful trial.
    const dark = v7Clone(fresh);
    dark.time = NIGHT;
    const n = ok(step(dark, { rook: act('assess') }));
    expect(report(n)).toMatchObject({
      status: 'no-option-established',
      trial: null,
    });
    // Remembered as stocked, actually holding other stock out of sight: still a dated lead.
    const hidden = rook();
    const ids = remember(hidden, 2);
    for (const x of ids) plant(hidden, x).data.stock = 1;
    const h = ok(step(hidden, { rook: act('assess') }));
    expect(report(h).status).toBe('no-option-established');
    const leads = (report(h).evidence as V7Data).remembered as V7Data[];
    for (const x of ids) {
      expect(leads.find((m) => m.id === x)).toMatchObject({ stockThen: 2 });
      expect(options(h).some((o) => o.target === x)).toBe(false);
    }
    expect(str(report(h).unknown)).toMatch(/stock now unknown/);
    expect(plant(h, ids[0] ?? '').data.stock).toBe(1);
  });

  it('refuses before any cost: dead, collapsed, low energy, invalid references, category, ceiling or mode, and reassess without a report', () => {
    const weak = rook();
    actor(weak).vitals.health = 19.9;
    refused(weak, act('assess'), /health 19\.90 is below 20/);
    const poor = rook();
    actor(poor).vitals.energy = 10.1;
    refused(poor, act('assess'), /below 10\.2: an assessment costs 0\.2/);
    refused(rook(), act('assess', { item: 'nothing-here' }), /own unreserved/);
    refused(
      rook(),
      act('assess', { source: 'nothing-here' }),
      /not a source in your sight or your own records/,
    );
    refused(rook(), act('assess', { record: 'nothing-here' }), /not a record/);
    refused(rook(), act('assess', { food: 'stone' }), /edible kind/);
    refused(rook(), act('reassess'), /no report to reassess/);
    // Undeclared values fail validation before the handler, at no cost.
    for (const action of [
      act('search'),
      act('assess', { maxRounds: 0 }),
      act('assess', { maxDistance: 21 }),
      act('assess', { target: 'wild-berry-2' }),
    ]) {
      const bad = step(rook(), { rook: action });
      expect(bad.outcomes.rook?.success).toBe(false);
      expect(vitals(bad.world)).toEqual(vitals(step(rook()).world));
      expect(types(bad.world)).toEqual([]);
    }
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const call = (w: V7World, action: V7Action) =>
      handler({
        world: w,
        actor: actor(w),
        action,
        work: { remaining: 1, spend: () => undefined },
        emit: () => undefined,
      });
    const odd = rook();
    call(odd, act('search'));
    expect(types(odd)).toEqual(['assessment-refused']);
    expect(vitals(odd)).toEqual(vitals(ROOK));
    const dead = rook();
    actor(dead).vitals.health = 0;
    call(dead, act('assess'));
    expect(vitals(dead).energy).toBe(vitals(ROOK).energy);
    expect(types(dead)).toEqual(['assessment-refused']);
    expect(one(dead, 'assessment-refused').data.reason).toBe(
      'you are not alive',
    );
    expect(reports(dead)).toEqual([]);
  });

  it('reassesses as a new paid assessment; unchanged evidence adds no information and earlier reports stay', () => {
    const idle = step(ASSESSED).world;
    const w = ok(step(ASSESSED, { rook: act('reassess') }));
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    const [first, second] = reports(w);
    expect(reports(w)).toHaveLength(2);
    expect(first).toEqual(reports(ASSESSED)[0]);
    expect(second).toMatchObject({
      mode: 'reassess',
      observedAt: w.tick,
      fingerprint: first?.fingerprint,
      repeats: first?.report,
      newInformation: false,
    });
    // The personal record is not rewritten by a repeat.
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toEqual(
      actor(ASSESSED).memory.knowledge?.[KNOWLEDGE],
    );
    // Changed evidence is new information.
    const changed = v7Clone(ASSESSED);
    own(changed);
    const c = ok(step(changed, { rook: act('reassess') }));
    expect(reports(c).at(-1)).toMatchObject({
      newInformation: true,
      repeats: null,
      status: 'established-acquisition',
    });
  });

  it('cancels free, ends an assessment cut short after payment without refund or report, starts afresh, and ends it at death', () => {
    const w0 = rook(),
      idle = step(w0).world;
    const s = ok(step(w0, { rook: act('cancel') }));
    expect(vitals(s)).toEqual(vitals(idle));
    expect(types(s)).toEqual(['assessment-cancelled']);
    expect(one(s, 'assessment-cancelled').data).toMatchObject({
      completion: 'completed',
      paidEnergy: 0,
      status: 'cancelled',
    });
    const c = ok(step(open(rook()), { rook: act('cancel') }));
    expect(vitals(c)).toEqual(vitals(step(open(rook())).world));
    expect(one(c, 'assessment-cancelled').data).toMatchObject({
      actionId: 'assessment-test-open',
      completion: 'interrupted',
      cause: 'cancel',
      paidEnergy: 0.2,
    });
    expect(reports(c)).toEqual([]);
    expect(mine(c).some((e) => e.type === 'assessment-completed')).toBe(false);
    const f = ok(step(open(rook()), { rook: act('assess') }));
    expect(types(f)).toEqual([
      'assessment-cancelled',
      'assessment-started',
      'assessment-completed',
    ]);
    expect(one(f, 'assessment-cancelled').data.cause).toBe('interrupted');
    expect(vitals(f).energy).toBeCloseTo(
      vitals(step(open(rook())).world).energy - 0.2,
      8,
    );
    const dying = open(v7Clone(ASSESSED));
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter((e) => e.type === 'assessment-cancelled');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      completion: 'interrupted',
      cause: 'death',
      paidEnergy: 0.2,
    });
    expect(reports(d)).toEqual(reports(ASSESSED));
  });

  it('emits its events with their metadata, no reward event, no food or movement visuals and no excluded word', () => {
    const w = ASSESSED;
    const actionId = report(w).report;
    for (const e of mine(w)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'rook',
        actionId,
        round: w.tick,
        reward: 'none',
        visual: {
          component: 'assessment-report',
          category: 'food-acquisition',
          observedEmpty: ['wild-berry-0', 'wild-berry-1'],
          movement: 'none',
          animate: false,
          highlight: 'none',
        },
      });
      expect(Array.isArray(e.data.evidenceRefs)).toBe(true);
      expect(e.data.qualified).toBeUndefined();
    }
    const done = one(w, 'assessment-completed').data;
    expect(done).toMatchObject({
      status: 'no-option-established',
      visual: {
        status: 'no-option-established',
        label: 'no food acquisition option is established',
      },
    });
    const revisions = (done.visual as V7Data).sourceRevision as string[];
    expect(revisions).toContain('foundation-forest@1');
    expect(revisions).toContain('scan-local-surroundings@1');
    expect((done.visual as V7Data).evidenceTimestamp).toMatchObject({
      newest: w.tick,
    });
    expect(Array.isArray(done.known)).toBe(true);
    expect(Array.isArray(done.unknown)).toBe(true);
    // The three statuses carry distinct labels.
    const labels = new Set(
      [
        ASSESSED,
        ok(step(own(rook()), { rook: act('assess') })),
        ok(step(unscanned(), { rook: act('assess') })),
      ].map((x) =>
        str((one(x, 'assessment-completed').data.visual as V7Data).label),
      ),
    );
    expect(labels.size).toBe(3);
    // No reward, satisfaction, confirmation, trial or milestone event this round.
    const idle = step(rook()).world;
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
      'moved',
    ])
      expect(extra).not.toContain(t);
    expect(actor(w).wellbeing.total).toBeLessThanOrEqual(
      actor(idle).wellbeing.total,
    );
    const cut = ok(step(open(rook()), { rook: act('cancel') }));
    const no = step(rook(), { rook: act('reassess') }).world;
    const text = JSON.stringify(
      [w, cut, no].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
