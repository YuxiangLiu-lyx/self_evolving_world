import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestClimate,
  v7Clone,
  v7Install,
  v7Observe,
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

const id = 'scan-local-surroundings';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const KNOWLEDGE = `${id}:report`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'search-started',
  'observation-recorded',
  'search-progress',
  'search-completed',
  'search-interrupted',
  'search-failed',
  'search-cancelled',
];
const MINE = new Set(EVENTS);
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 153 packages registered before this change (computed with only
 * this package appended; the 152 before reserve-thermoregulation@1 still match its own digest). */
const EXISTING_DIGEST =
  '7f7e4e06d3cd147216cea421dba0fa428335eb11dd56a76d4db2b138751556c8';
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
];
/** Rook's round-125 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND125 = {
  health: 56.27083088,
  energy: 18.50326896,
  satiety: 9.5,
  temperature: 0.69751775,
};
/** The archived round-125 world time: daylight outdoors, low light inside cave-1. */
const DAY = 500;
/** Night at the first round of the scenario: no daylight anywhere. */
const NIGHT = 375;
/** Outside, west of cave-1, with wild-berry-2 in plain sight. */
const OUTSIDE = { x: 30.2, y: 12.2 };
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
const scan = (args: V7Data = {}) => act('scan', { sector: 'all', ...args });
const vitals = (w: V7World) => actor(w).vitals;
const str = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (e: V7Event) => e.data.report as V7Data;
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
/** A refused attempt spends nothing, examines nothing and leaves the world as an idle round
 * would, apart from its own refusal event. */
function refused(w: V7World, action: V7Action, reason: RegExp) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(r.outcomes.rook?.reason).toMatch(reason);
  expect(r.outcomes.rook?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), 'search-failed']);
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

/** Rook studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { rook: LEARN });
  expect(r.outcomes.rook?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Rook as at round 125: inside cave-1 by day, no food owned, both cave berry plants empty;
 * wild-berry-2 outside the west wall still carries 2 ripe units. */
const ROOK = (() => {
  const w = v7Clone(STUDIED);
  w.time = DAY;
  actor(w).position = { ...CAVE };
  Object.assign(actor(w).vitals, ROUND125);
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  plant(w, 'wild-berry-0').data.stock = 0;
  plant(w, 'wild-berry-1').data.stock = 0;
  plant(w, 'wild-berry-2').data.stock = 2;
  return w;
})();
const rook = () => v7Clone(ROOK);
const SCANNED = ok(step(rook(), { rook: scan() }));
/** A scan paid in an earlier round that never completed (a round cut short after payment). */
function open(w: V7World, tick: number) {
  actor(w).extensionState[STATE] = {
    operation: id,
    actionId: 'scan-test-open',
    actor: 'rook',
    status: 'scanning',
    tick,
    paidEnergy: 0.2,
    viewpoint: { ...CAVE },
    sector: 'south',
    radius: 5,
    seek: 'exposed-food',
    observed: [{ event: 'event-test', target: 'wild-berry-1', tick }],
    report: null,
    stopReason: null,
  };
  return w;
}

describe('scanning local surroundings in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[11]).toBe(pkg);
    expect(scoped.slice(0, 12)).toEqual([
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
      'open-baseline:probe:1',
      'open.probe',
      'foundation-open@1',
      'probe itself is not invoked',
      'base:navigate:1',
      'kernel.navigate',
      'base:gather:1',
      'base:eat:1',
      'cave-1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'v7Observe',
      'v7Visible',
      'v7SegmentClear',
      'v7Walls',
      'forestClimate',
      'forestEvent',
      'v7Spend',
      'openRemember',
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
      practiceEvidence: 'search-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'scan',
      'cancel',
    ]);
    expect(ability.parameters.properties?.seek?.enum).toEqual([
      'exposed-food',
      'any',
    ]);
    expect(ability.parameters.properties?.radius).toMatchObject({
      minimum: 1,
      maximum: 5,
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
    for (const e of EVENTS)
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
    expect(Object.keys(map)).toHaveLength(153);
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

  it('takes one study round at no extra energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { rook: scan() });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('scans from inside cave-1 for one round and 0.2 energy: no sight through the walls, the empty berry plants reported empty, a negative result bounded to the examined footprint', () => {
    const w = SCANNED,
      idle = step(rook()).world;
    // Cost: one round and 0.2 energy; hunger, cold and the body update continue as idle.
    expect(w.tick).toBe(ROOK.tick + 1);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    for (const k of ['health', 'satiety', 'temperature'] as const)
      expect(vitals(w)[k]).toBe(vitals(idle)[k]);
    // It runs below 7 (no effort is involved).
    expect(ROUND125.temperature).toBeLessThan(7);
    expect(vitals(w).temperature).toBeLessThan(7);
    // Stationary; nothing is gathered, eaten or created.
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    expect(food(w)).toBe(food(idle));
    expect(food(w)).toBe(food(ROOK));
    expect(types(w)).toEqual([
      'search-started',
      'observation-recorded',
      'observation-recorded',
      'search-progress',
      'search-completed',
    ]);
    const done = one(w, 'search-completed'),
      r = report(done);
    expect(r).toMatchObject({
      actor: 'rook',
      observedAt: w.tick,
      viewpoint: { x: CAVE.x, y: CAVE.y, inside: 'cave-1' },
      selected: { sector: 'all', radius: 5, sought: 'exposed-food' },
      result: 'completed-negative',
      sensory: {
        range: 5,
        sightRange: 5,
        indoor: true,
        lowLightLine: 0.1,
      },
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
    });
    expect(str(r.finding)).toMatch(
      /no exposed food detected in this examined footprint under these conditions; this is not evidence of absence elsewhere/,
    );
    // The light where Rook stands is low; daylight outside is not.
    const sensory = r.sensory as V7Data;
    expect(Number(sensory.lightAtViewpoint)).toBeLessThanOrEqual(0.1);
    expect(Number(sensory.daylight)).toBeGreaterThan(0.1);
    // The footprint: lit cells in ordinary sight only, the cave interior in low light, the
    // rest behind cave-1's walls.
    const fp = r.footprint as V7Data;
    const examined = fp.examined as string[],
      dim = fp.dim as string[],
      obstructed = fp.obstructed as string[];
    expect(examined.length).toBeGreaterThan(0);
    expect(dim.length).toBeGreaterThan(0);
    expect(obstructed.length).toBeGreaterThan(0);
    expect(fp.blockers).toEqual([
      { id: 'cave-1', revision: 'foundation-forest@1' },
    ]);
    const sight = new Set(
      v7Observe(ROOK, 'rook').terrain.map(
        (c) => `${String(c.x)},${String(c.y)}`,
      ),
    );
    for (const c of [...examined, ...dim]) expect(sight.has(c)).toBe(true);
    for (const c of obstructed) expect(sight.has(c)).toBe(false);
    // Examined cells lie outside the cave (through the doorway); the interior is low light.
    for (const c of examined)
      expect(Number(c.split(',')[1])).toBeGreaterThan(9);
    for (const c of dim) {
      const [x = 0, y = 0] = c.split(',').map(Number);
      expect(forestClimate(ROOK, { x: x + 0.5, y: y + 0.5 }).indoor).toBe(true);
    }
    // The empty berry plants, with exact ids and revisions; nothing behind the west wall.
    const cands = r.candidates as V7Data[];
    expect(cands.map((k) => k.id).sort()).toEqual([
      'wild-berry-0',
      'wild-berry-1',
    ]);
    for (const k of cands)
      expect(k).toMatchObject({
        revision: 'foundation-forest@1',
        resource: 'berry',
        stock: 0,
        status: 'empty',
        reference: 'observed reference, not inventory: not owned or reserved',
      });
    expect(str(cands[0]?.evidence)).toMatch(/observably empty/);
    expect(str(cands[0]?.light)).toMatch(/low light/);
    expect(str(cands[0]?.identification)).toMatch(
      /supports identification, not safety/,
    );
    expect(r.empty).toEqual(cands.map((k) => k.id));
    expect(JSON.stringify(r)).not.toContain('wild-berry-2');
    expect(
      v7Observe(ROOK, 'rook').objects.some((o) => o.id === 'wild-berry-2'),
    ).toBe(false);
    expect(plant(w, 'wild-berry-2').data.stock).toBe(2);
    // Dated leads from Rook's own records stay dated; the report is kept in memory.
    expect(reports(w)).toEqual([r]);
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      key: KNOWLEDGE,
      tick: w.tick,
      evidence: done.id,
      verified: false,
      value: { result: 'completed-negative', sector: 'all' },
    });
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      report: r.report,
      paidEnergy: 0.2,
    });
    // The visual says only what was examined; no highlight on empty plants.
    expect(done.data.visual).toMatchObject({
      component: 'local-search',
      state: 'completed-negative',
      label: 'no exposed food detected here (this footprint only)',
      highlight: 'none',
      animate: false,
      boundary: { center: CAVE, radius: 5, sector: 'all', from: 0, to: 360 },
    });
  });

  it('detects a candidate with real exposed stock only when it is actually in sight, as an observed reference, not inventory', () => {
    // From inside the cave wild-berry-2 stays unseen (above); outside, in sight, it is found.
    const w0 = rook();
    actor(w0).position = { ...OUTSIDE };
    expect(
      v7Observe(w0, 'rook').objects.some((o) => o.id === 'wild-berry-2'),
    ).toBe(true);
    const idle = step(w0).world;
    const w = ok(step(w0, { rook: scan({ sector: 'all', radius: 3 }) }));
    const r = report(one(w, 'search-completed'));
    expect(r.result).toBe('completed-candidates');
    const found = (r.candidates as V7Data[]).find(
      (k) => k.id === 'wild-berry-2',
    );
    expect(found).toMatchObject({
      revision: 'foundation-forest@1',
      resource: 'berry',
      stock: 2,
      status: 'exposed-units',
      light: 'lit',
      exposure: 'in open sight now',
      reference: 'observed reference, not inventory: not owned or reserved',
    });
    expect(str(found?.evidence)).toMatch(/2 ripe unit\(s\) in sight/);
    expect(one(w, 'search-completed').data.visual).toMatchObject({
      state: 'completed-candidates',
      label: 'observed candidates: not collected, not owned',
    });
    expect(one(w, 'search-completed').data.observedTargets).toContainEqual({
      id: 'wild-berry-2',
      revision: 'foundation-forest@1',
    });
    // Nothing collected: the plant keeps its stock and Rook owns nothing.
    expect(plant(w, 'wild-berry-2').data.stock).toBe(2);
    expect(w.stacks.filter((s) => s.owner === 'rook')).toEqual([]);
    expect(w.stacks).toEqual(idle.stacks);
    expect(food(w)).toBe(food(idle));
    expect(actor(w).position).toEqual(OUTSIDE);
    // An unowned item lying in sight is reported as a loose item; one behind the cave wall is not.
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const loose = v7Clone(w0);
    loose.stacks.push(
      {
        id: 'test-loose-berry',
        resource: 'berry',
        quantity: 1,
        position: { x: 31, y: 12.5 },
        owner: null,
        origin: 'test',
      },
      {
        id: 'test-hidden-berry',
        resource: 'berry',
        quantity: 1,
        position: { x: 34, y: 7.5 },
        owner: null,
        origin: 'test',
      },
    );
    handler({
      world: loose,
      actor: actor(loose),
      action: scan(),
      work: { remaining: 1, spend: () => undefined },
      emit: () => undefined,
    });
    const items = report(one(loose, 'search-completed')).candidates as V7Data[];
    expect(items.find((k) => k.id === 'test-loose-berry')).toMatchObject({
      kind: 'loose item',
      revision: null,
      stock: 1,
      status: 'exposed-units',
      exposure: 'lying exposed in sight now',
    });
    expect(items.some((k) => k.id === 'test-hidden-berry')).toBe(false);
    expect(loose.stacks.filter((s) => s.id.startsWith('test-'))).toHaveLength(
      2,
    );
    expect(loose.stacks.every((s) => s.owner !== 'rook')).toBe(true);
    // Seeking any source also reports non-food sources in the area.
    const any = ok(step(w0, { rook: scan({ sector: 'all', seek: 'any' }) }));
    const kinds = (
      report(one(any, 'search-completed')).candidates as V7Data[]
    ).map((k) => k.resource);
    expect(kinds).toContain('berry');
    expect(kinds.some((k) => !FOOD.includes(str(k)))).toBe(true);
  });

  it('refuses before any cost: collapsed, low energy, an area not in sight or lit, an invalid sector, radius, category or mode, and a dead body', () => {
    const weak = rook();
    actor(weak).vitals.health = 19.9;
    refused(weak, scan(), /health 19\.90 is below 20: the body has collapsed/);
    const poor = rook();
    actor(poor).vitals.energy = 10.1;
    refused(poor, scan(), /below 10\.2: a scan costs 0\.2 and keeps 10/);
    // North of Rook lies only cave wall and the low-light interior: blocked, free.
    const north = refused(
      rook(),
      scan({ sector: 'north' }),
      /in sight and lit/,
    );
    expect(one(north, 'search-failed').data.visual).toMatchObject({
      state: 'blocked',
    });
    // At night nothing is lit: blocked, free.
    const dark = rook();
    dark.time = NIGHT;
    actor(dark).position = { ...OUTSIDE };
    refused(dark, scan(), /in sight and lit/);
    // A missing sector is refused as an event.
    const none = refused(rook(), act('scan'), /choose a sector/);
    expect(one(none, 'search-failed').data.visual).toMatchObject({
      state: 'failed',
    });
    // Undeclared values fail validation before the handler, at no cost.
    for (const action of [
      scan({ sector: 'up' }),
      scan({ radius: 6 }),
      scan({ radius: 0.5 }),
      scan({ seek: 'water' }),
      act('search'),
      scan({ target: 'wild-berry-2' }),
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
    // An unknown mode reaching the handler is refused as an event at no cost.
    const odd = rook();
    call(odd, act('search'));
    expect(types(odd)).toEqual(['search-failed']);
    expect(vitals(odd)).toEqual(vitals(ROOK));
    // A dead body: the handler refuses at no cost (the kernel gives the dead no turn).
    const dead = rook();
    actor(dead).vitals.health = 0;
    call(dead, scan());
    expect(vitals(dead).energy).toBe(ROUND125.energy);
    expect(types(dead)).toEqual(['search-failed']);
    expect(one(dead, 'search-failed').data.reason).toBe('you are not alive');
    expect(reports(dead)).toEqual([]);
    expect(actor(dead).extensionState[STATE]).toBeUndefined();
  });

  it('repeats as a fresh paid scan from the current viewpoint; earlier reports stay dated', () => {
    const later = step(SCANNED).world;
    const idle = step(later).world;
    const w = ok(step(later, { rook: scan({ sector: 'south' }) }));
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    const [first, second] = reports(w);
    expect(reports(w)).toHaveLength(2);
    expect(first).toEqual(reports(SCANNED)[0]);
    expect(first?.observedAt).toBe(SCANNED.tick);
    expect(second?.observedAt).toBe(w.tick);
    expect(second?.previous).toMatchObject({
      report: first?.report,
      observedAt: SCANNED.tick,
      status: 'earlier dated footprint; not re-certified by this scan',
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      tick: w.tick,
      value: { report: second?.report, sector: 'south' },
    });
    // Remembered sources not reported now are dated leads, never refreshed.
    for (const lead of second?.datedLeads as V7Data[])
      expect(lead.status).toBe(
        'dated lead from your own records; not examined by this scan',
      );
  });

  it('cancels free, closes a scan cut short after payment without refund, starts afresh, and ends an open scan at death keeping completed reports', () => {
    // Nothing open: cancel is immediate and free.
    const w0 = rook(),
      idle = step(w0).world;
    const s = ok(step(w0, { rook: act('cancel') }));
    expect(vitals(s)).toEqual(vitals(idle));
    expect(types(s)).toEqual(['search-cancelled']);
    expect(one(s, 'search-cancelled').data).toMatchObject({
      completion: 'completed',
      paidEnergy: 0,
      visual: { state: 'cancelled' },
    });
    // A scan paid in a round cut short: cancel ends it free; its committed observation keeps
    // its date; no coverage is certified and nothing is refunded.
    const c = ok(step(open(rook(), ROOK.tick), { rook: act('cancel') }));
    expect(vitals(c)).toEqual(vitals(step(open(rook(), ROOK.tick)).world));
    expect(one(c, 'search-interrupted').data).toMatchObject({
      actionId: 'scan-test-open',
      completion: 'interrupted',
      cause: 'cancel',
      certified: false,
      paidEnergy: 0.2,
      committed: [
        { event: 'event-test', target: 'wild-berry-1', tick: ROOK.tick },
      ],
      visual: { state: 'partial' },
    });
    expect(reports(c)).toEqual([]);
    expect(actor(c).extensionState[STATE]).toMatchObject({
      status: 'interrupted',
    });
    // A new request is a fresh, paid scan with fresh checks.
    const fresh = open(rook(), ROOK.tick),
      freshIdle = step(open(rook(), ROOK.tick)).world;
    const f = ok(step(fresh, { rook: scan() }));
    expect(types(f)).toEqual([
      'search-interrupted',
      'search-started',
      'observation-recorded',
      'observation-recorded',
      'search-progress',
      'search-completed',
    ]);
    expect(one(f, 'search-interrupted').data.cause).toBe('superseded');
    expect(vitals(f).energy).toBeCloseTo(vitals(freshIdle).energy - 0.2, 8);
    // Death with an open scan: it ends unfinished, the cost stays, completed reports stay.
    const dying = open(v7Clone(SCANNED), SCANNED.tick);
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter((e) => e.type === 'search-interrupted');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      completion: 'interrupted',
      cause: 'death',
      certified: false,
      paidEnergy: 0.2,
    });
    expect(reports(d)).toEqual(reports(SCANNED));
    expect(mine(d).some((e) => e.type === 'search-completed')).toBe(false);
  });

  it('emits its events with their metadata, no reward event, no food-success visuals and no excluded word', () => {
    const w = SCANNED;
    for (const e of mine(w)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'rook',
        tick: w.tick,
        viewpoint: CAVE,
        reward: 'none',
        visual: { component: 'local-search', highlight: 'none' },
      });
      expect(e.data.actionId).toBe(report(one(w, 'search-completed')).report);
      expect(e.data.qualified).toBeUndefined();
    }
    for (const type of [
      'search-started',
      'observation-recorded',
      'search-progress',
    ])
      expect(one(w, type).data.visual).toMatchObject({
        state: 'scanning',
        animate: true,
      });
    expect(one(w, 'observation-recorded').data.observedTargets).toEqual([
      { id: 'wild-berry-0', revision: 'foundation-forest@1' },
    ]);
    expect(one(w, 'search-progress').data.visibilityLimits).toMatchObject({
      range: 5,
      sight: 5,
      lowLightLine: 0.1,
      occlusion: 'enclosure walls block the line of sight',
      blockers: [{ id: 'cave-1', revision: 'foundation-forest@1' }],
    });
    expect(one(w, 'search-completed').data.result).toBe('completed-negative');
    // No reward, satisfaction, confirmation or milestone of any kind this round.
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
    expect(extra).not.toContain('satisfaction');
    expect(extra).not.toContain('information-confirmed');
    expect(extra).not.toContain('trial-result');
    // Wellbeing gains nothing: it only reflects the 0.2 energy spent.
    expect(actor(w).wellbeing.total).toBeLessThanOrEqual(
      actor(idle).wellbeing.total,
    );
    // Every agent-visible text: no excluded word, no mention of places, groups or roles.
    const cut = ok(step(open(rook(), ROOK.tick), { rook: act('cancel') }));
    const blocked = step(rook(), { rook: scan({ sector: 'north' }) }).world;
    const text = JSON.stringify(
      [w, cut, blocked].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
