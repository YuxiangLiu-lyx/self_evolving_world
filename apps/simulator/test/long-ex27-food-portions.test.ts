import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveFoodProfile,
  collectiveJobs,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Load,
  v7Signature,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Actor,
  V7Event,
  V7Package,
  V7Point,
  V7Stack,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'prepare-food-portions';
const REVISION = `${id}@1`;
const PORTION = 'raw-food-portion';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 142 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  '24d8cf2f64f897de72d274372a563e6c055a8635cc9861f6cae8f03497d404c6';
/** Real sources near Ivo's start, and spots from which he reaches them. */
const BERRIES = 'commons-berry-5-0';
const ROOTS = 'commons-root-4-0';
const TUBERS = 'forest-tuber-1';
const ACORNS = 'forest-acorn-1';
const AT_BERRIES = { x: 28.17, y: 32.49 };
const AT_ROOTS = { x: 29.57, y: 35.06 };
const AT_TUBERS = { x: 26.2, y: 30.6 };
const AT_ACORNS = { x: 23.5, y: 25.6 };

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const portionPackage = (): V7Package => {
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
const actor = (w: V7World, who = 'ivo'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'ivo') => {
  actor(w, who).position = { ...p };
  return w;
};
const item = (w: V7World, sid: string): V7Stack => {
  const s = w.stacks.find((s) => s.id === sid);
  if (!s) throw new Error(`Missing ${sid}.`);
  return s;
};
/** This package's events in the round. */
const mine = (w: V7World, who = 'ivo'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith('food-portion-'));
const types = (w: V7World, who = 'ivo') => mine(w, who).map((e) => e.type);
const of = (w: V7World, type: string) =>
  w.events.filter((e) => e.type === type);
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const portions = (w: V7World, who: string | null = 'ivo') =>
  w.stacks.filter((s) => s.owner === who && s.resource === PORTION);
/** Every tenth of a food the person holds: loose, set aside or inside a portion. */
const held = (w: V7World, resource: string, who = 'ivo') =>
  w.stacks
    .filter((s) => s.owner === who)
    .flatMap((s) => s.componentLots ?? [s])
    .filter((s) => s.resource === resource)
    .reduce((n, s) => n + Math.round(s.quantity * 10), 0);
const ok = (r: Round, who = 'ivo') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const going = (r: Round, who = 'ivo') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(false);
  return r.world;
};
const prepare = (mode: string, ingredients?: [string, number][]): V7Action => ({
  interface: id,
  args: {
    mode,
    ...(ingredients
      ? {
          ingredients: ingredients.map(([target, quantity]) => ({
            target,
            quantity,
          })),
        }
      : {}),
  },
});
const eat = (target: string, quantity: number): V7Action => ({
  interface: 'eat',
  args: { target, quantity },
});
const installed = () => {
  const g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  return v7Clone(v7Install(g, continuousRegistry(g), REVISION));
};
/** Ivo as he waits at round 21 of the run: 5 berries and 8 roots he gathered, energy 40, and
 * his own records of both foods. Energy is restored to 40 after the real gathering. */
function gathered() {
  let w = installed();
  w = ok(
    step(place(w, AT_BERRIES), {
      ivo: { interface: 'gather', args: { target: BERRIES, quantity: 5 } },
    }),
  );
  w = ok(
    step(place(w, AT_ROOTS), {
      ivo: { interface: 'gather', args: { target: ROOTS, quantity: 8 } },
    }),
  );
  actor(w).vitals.energy = 40;
  const own = (resource: string) => {
    const s = w.stacks.find(
      (s) => s.owner === 'ivo' && s.resource === resource,
    );
    if (!s) throw new Error(`Missing gathered ${resource}.`);
    return s.id;
  };
  return { w, berry: own('berry'), root: own('root') };
}
const BASE = (() => {
  const f = gathered();
  const w = ok(step(f.w, { ivo: LEARN }));
  expect(actor(w).mastered).toContain(id);
  return { ...f, w };
})();
const fresh = () => v7Clone(BASE.w);
const combine = (berry = 1, root = 1) =>
  prepare('combine', [
    [BASE.berry, berry],
    [BASE.root, root],
  ]);
/** A completed berry-and-root portion and the world after it. */
function made() {
  let w = going(step(fresh(), { ivo: combine() }));
  w = ok(step(w, { ivo: combine() }));
  const [p] = portions(w);
  if (!p) throw new Error('Missing portion.');
  return { w, portion: p.id };
}
/** A rejected attempt leaves the world exactly as an idle round would (an unfinished batch
 * pauses in both). */
function refused(
  w: V7World,
  action: V7Action,
  reason: RegExp,
  who = 'ivo',
): void {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(collectiveJobs(r.world, id)).toEqual(collectiveJobs(idle, id));
}

describe('preparing edible portions in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, one portion resource, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = portionPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[0]).toBe(pkg);
    expect(pkg).toMatchObject({
      id,
      version: 1,
      scope: 'long-ex27',
      dependencies: ['foundation-forest@1', 'foundation-open@1'],
      visualComponents: [],
      satisfaction: [],
      processes: {},
      events: [
        'food-portion-started',
        'food-portion-paused',
        'food-portion-resumed',
        'food-portion-cancelled',
        'food-portion-failed',
        'food-portion-completed',
      ],
    });
    // The portion's identity only; its values come from its own constituents.
    expect(pkg.resources).toEqual([
      {
        id: PORTION,
        name: 'Raw assembled food portion',
        mass: 0,
        nutrition: 0,
        toxicity: 0,
        color: '#b98a63',
      },
    ]);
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
      references: { ingredients: 'owned' },
      practiceEvidence: 'food-portion-completed',
      execution: { duration: null, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'ingredients',
      'processId',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'portion',
      'combine',
      'resume',
      'cancel',
    ]);
    expect(ability.costs).toContain('one round of hand assembly at 1 energy');
    expect(ability.costs).toContain('exactly 1 or 2 food units');
    // New package, ability, equivalence, handler, resource and event names.
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      expect(Object.keys(p.handlers)).not.toContain(ability.handler);
      expect(p.resources.map((r) => r.id)).not.toContain(PORTION);
      for (const e of p.events ?? [])
        expect(e.startsWith('food-portion-')).toBe(false);
    }
    const g = installed();
    for (const a of g.abilities.filter((a) => a.id !== id))
      expect(a.equivalence).not.toBe(ability.equivalence);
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
      resources: pkg.resources,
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
    expect(Object.keys(map)).toHaveLength(142);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope can install it.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
    expect(() => v7Install(other, continuousRegistry(), REVISION)).toThrow(
      /not approved/,
    );
    // Installing changes no person, object, item, process or state.
    const before = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
    expect(v7Signature(g.actors)).toBe(v7Signature(before.actors));
    expect(v7Signature(g.objects)).toBe(v7Signature(before.objects));
    expect(v7Signature(g.stacks)).toBe(v7Signature(before.stacks));
    expect(v7Signature(g.state)).toBe(v7Signature(before.state));
    expect(g.processes).toEqual(before.processes);
  });

  it('takes one study round without study energy and refuses before mastery at no cost', () => {
    const { w: w0 } = gathered();
    refused(w0, combine(), /not mastered/);
    const r = step(w0, { ivo: LEARN }),
      idle = step(w0).world;
    const w = ok(r);
    expect(actor(w).mastered).toContain(id);
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    expect(actor(w).wellbeing).toEqual(actor(idle).wellbeing);
    expect(
      w.events.filter(
        (e) =>
          e.actor === 'ivo' &&
          ['satisfaction', 'practice-confirmed'].includes(e.type),
      ),
    ).toEqual([]);
  });

  it('combines 1 berry and 1 root: a set-aside round at no energy, then one round of hand assembly at 1 energy, conserving every constituent', () => {
    const w0 = fresh();
    const load = v7Load(w0, actor(w0));
    const berry = item(w0, BASE.berry),
      root = item(w0, BASE.root);
    expect([berry.quantity, root.quantity]).toEqual([5, 8]);
    // Round 1: everything is checked and the exact food is set aside; no energy.
    const first = step(w0, { ivo: combine() });
    let w = going(first);
    const idle1 = step(w0).world;
    expect(actor(w).vitals).toEqual(actor(idle1).vitals);
    expect(types(w)).toEqual(['food-portion-started']);
    const started = mine(w)[0];
    const j = job(w);
    expect(started?.target).toBe(j?.id);
    expect(started?.data).toMatchObject({
      operation: id,
      workId: j?.id,
      actor: 'ivo',
      mode: 'combine',
      status: 'active',
      inputs: [
        { itemId: BASE.berry, quantity: 1, resource: 'berry' },
        { itemId: BASE.root, quantity: 1, resource: 'root' },
      ],
      recipe: [
        { resource: 'berry', quantity: 1 },
        { resource: 'root', quantity: 1 },
      ],
      quantity: 2,
      workRounds: 1,
      completedRounds: 0,
      paidEnergy: 0,
      output: null,
      visual: { label: 'raw assembled food', cooked: false },
    });
    const aside = w.stacks.filter((s) => s.reservedFor === j?.id);
    expect(aside.map((s) => [s.resource, s.quantity, s.owner])).toEqual([
      ['berry', 1, 'ivo'],
      ['root', 1, 'ivo'],
    ]);
    expect(item(w, BASE.berry).quantity).toBe(4);
    expect(item(w, BASE.root).quantity).toBe(7);
    // Still owned, carried and counted.
    expect(v7Load(w, actor(w))).toBeCloseTo(load, 8);
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([50, 80]);
    // Round 2: the same action is the one paid round of assembly.
    const second = step(w, { ivo: combine() });
    const idle2 = step(idle1).world;
    w = ok(second);
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle2).vitals.energy - 1,
      8,
    );
    expect(types(w)).toEqual(['food-portion-completed']);
    expect(of(w, 'process-progress')).toHaveLength(1);
    const [p] = portions(w);
    if (!p) throw new Error('Missing portion.');
    const done = mine(w)[0];
    expect(done?.target).toBe(p.id);
    expect(done?.data).toMatchObject({
      status: 'completed',
      output: p.id,
      workRounds: 1,
      completedRounds: 1,
      remainingRounds: 0,
      paidEnergy: 1,
      nominalNutrition: 22,
      toxicity: 0,
      mass: 0.6,
      visual: { state: 'portion', cooked: false },
    });
    expect(p).toMatchObject({
      resource: PORTION,
      quantity: 2,
      quantityTenths: 20,
      owner: 'ivo',
      position: actor(w).position,
      origin: j?.id,
      processing: {
        foodPortion: {
          workId: j?.id,
          mode: 'combine',
          preparedBy: 'ivo',
          raw: true,
          heated: false,
        },
      },
    });
    // The constituents are the set-aside lots themselves: their food, origin, harvest time.
    expect(
      p.componentLots?.map((l) => [l.id, l.resource, l.quantity, l.origin]),
    ).toEqual([
      [aside[0]?.id, 'berry', 1, BERRIES],
      [aside[1]?.id, 'root', 1, ROOTS],
    ]);
    expect(p.componentLots?.[0]?.harvestedAt).toBe(berry.harvestedAt);
    expect(p.componentLots?.[1]?.harvestedAt).toBe(root.harvestedAt);
    expect(p.componentLots?.some((l) => l.reservedFor)).toBe(false);
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    // Exactly 4 berries and 7 roots remain loose; nothing was created or lost.
    expect(item(w, BASE.berry).quantity).toBe(4);
    expect(item(w, BASE.root).quantity).toBe(7);
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([50, 80]);
    expect(v7Load(w, actor(w))).toBeCloseTo(load, 8);
    expect(collectiveFoodProfile(w, p)).toMatchObject({
      id: PORTION,
      mass: 0.3,
      nutrition: 11,
      toxicity: 0,
    });
    expect(job(w)?.status).toBe('completed');
  });

  it('portions part of one stack, re-portions a portion, and enforces the modes and the two-unit cap before any cost', () => {
    let w = fresh();
    w = going(step(w, { ivo: prepare('portion', [[BASE.root, 2]]) }));
    w = ok(step(w, { ivo: prepare('portion', [[BASE.root, 2]]) }));
    const [p] = portions(w);
    if (!p) throw new Error('Missing portion.');
    expect(p.quantity).toBe(2);
    expect(p.componentLots?.map((l) => [l.resource, l.quantity])).toEqual([
      ['root', 2],
    ]);
    expect(item(w, BASE.root).quantity).toBe(6);
    expect(held(w, 'root')).toBe(80);
    // A portion can itself be portioned: its first unit, nothing multiplied.
    w = going(step(w, { ivo: prepare('portion', [[p.id, 1]]) }));
    w = ok(step(w, { ivo: prepare('portion', [[p.id, 1]]) }));
    expect(
      portions(w)
        .map((s) => s.quantity)
        .sort(),
    ).toEqual([1, 1]);
    expect(held(w, 'root')).toBe(80);
    // Modes and totals are checked before anything is set aside or spent.
    const w0 = fresh();
    refused(w0, combine(2, 1), /exactly 1 or 2 food units.*not 3/);
    refused(w0, combine(1, 0.5), /exactly 1 or 2 food units.*not 1\.5/);
    refused(w0, prepare('portion', [[BASE.berry, 3]]), /not 3/);
    refused(w0, prepare('portion', [[BASE.berry, 0.5]]), /not 0\.5/);
    refused(w0, prepare('portion', [[BASE.berry, 1.05]]), /tenths/);
    refused(
      w0,
      prepare('portion', [
        [BASE.berry, 1],
        [BASE.root, 1],
      ]),
      /portion takes exactly one ingredient entry/,
    );
    refused(
      w0,
      prepare('combine', [[BASE.berry, 2]]),
      /combine takes two or more/,
    );
    refused(w0, prepare('combine'), /at least one ingredient/);
    refused(
      w0,
      prepare('combine', [
        [BASE.berry, 1],
        [BASE.berry, 1],
      ]),
      /different stack/,
    );
  });

  it('refuses unknown edibility, spoiled food, foreign, missing or reserved stacks and too little energy before any cost', () => {
    // A real tuber Ivo has never eaten: no record of his own, so not established as edible.
    let t = v7Clone(BASE.w);
    t = ok(
      step(place(t, AT_TUBERS), {
        ivo: { interface: 'gather', args: { target: TUBERS, quantity: 1 } },
      }),
    );
    const tuber = t.stacks.find(
      (s) => s.owner === 'ivo' && s.resource === 'tuber',
    );
    if (!tuber) throw new Error('Missing tuber.');
    expect(actor(t).memory.discoveries?.tuber).toBeUndefined();
    refused(
      t,
      prepare('combine', [
        [tuber.id, 1],
        [BASE.berry, 1],
      ]),
      /no record of your own that eating tuber gave nutrition/,
    );
    // Food at the end of its existing lifetime (berries: 100) is spoiled.
    const spoiled = fresh();
    item(spoiled, BASE.berry).decay = 100;
    refused(spoiled, combine(), /berry in .* is spoiled/);
    // Another person's food: Wren's own berries are not Ivo's to reference.
    let o = place(fresh(), { x: 34.2, y: 31.3 }, 'wren');
    o = ok(
      step(o, {
        wren: {
          interface: 'gather',
          args: { target: 'commons-berry-4-0', quantity: 1 },
        },
      }),
      'wren',
    );
    const hers = o.stacks.find((s) => s.owner === 'wren');
    if (!hers) throw new Error('Missing Wren berry.');
    refused(
      o,
      prepare('combine', [
        [hers.id, 1],
        [BASE.root, 1],
      ]),
      /Reference unavailable/,
    );
    refused(
      fresh(),
      prepare('combine', [
        ['item-0-nobody-0', 1],
        [BASE.root, 1],
      ]),
      /Reference unavailable/,
    );
    refused(fresh(), combine(6, 1), /insufficient-quantity/);
    // Too little energy for the assembly round sets nothing aside.
    const tired = fresh();
    actor(tired).vitals.energy = 0.5;
    refused(tired, combine(), /needs 1 energy; you have 0\.5/);
    // Food already set aside is reserved, and an unfinished batch blocks another.
    const busy = going(
      step(fresh(), { ivo: prepare('portion', [[BASE.berry, 1]]) }),
    );
    const aside = busy.stacks.find((s) => s.reservedFor);
    if (!aside) throw new Error('Missing set-aside food.');
    const before = v7Clone(busy);
    refused(busy, prepare('portion', [[aside.id, 1]]), /reserved/);
    expect(types(step(busy).world)).toEqual(['food-portion-paused']);
    const second = step(busy, { ivo: prepare('portion', [[BASE.root, 1]]) });
    expect(second.outcomes.ivo?.success).toBe(false);
    expect(second.outcomes.ivo?.reason).toMatch(/Unfinished preparation/);
    expect(
      second.world.stacks.filter((s) => s.reservedFor).map((s) => s.id),
    ).toEqual(before.stacks.filter((s) => s.reservedFor).map((s) => s.id));
  });

  it('is eaten through eat by its exact constituents, once, with the ordinary eat cost and satiety cap', () => {
    const { w: w0, portion } = made();
    actor(w0).vitals.satiety = 50;
    const loose = [held(w0, 'berry'), held(w0, 'root')];
    // The same eat of one plain berry, for its cost.
    const plain = step(w0, { ivo: eat(BASE.berry, 1) }).world;
    const idle = step(w0).world;
    const r = step(w0, { ivo: eat(portion, 2) });
    const w = ok(r);
    const ate = of(w, 'ate');
    expect(ate).toHaveLength(1);
    expect(ate[0]?.target).toBe(portion);
    expect(ate[0]?.data).toMatchObject({
      quantity: 2,
      resource: PORTION,
      nutrition: 22,
      realized: 22,
      constituents: [
        { resource: 'berry', quantity: 1, unitNutrition: 8, unitToxicity: 0 },
        { resource: 'root', quantity: 1, unitNutrition: 14, unitToxicity: 0 },
      ],
    });
    expect(actor(w).vitals.satiety).toBeCloseTo(
      actor(idle).vitals.satiety + 22,
      8,
    );
    expect(actor(w).vitals.energy).toBe(actor(plain).vitals.energy);
    expect(actor(w).vitals.health).toBe(actor(idle).vitals.health);
    expect(portions(w)).toEqual([]);
    // Only the portion's own constituents were eaten.
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([
      (loose[0] ?? 0) - 10,
      (loose[1] ?? 0) - 10,
    ]);
    expect(item(w, BASE.berry).quantity).toBe(4);
    expect(item(w, BASE.root).quantity).toBe(7);
    // One meal of its real foods, unprocessed, like eating them raw together.
    const meal = actor(w).experience?.meals.at(-1);
    expect(meal?.tick).toBe(w.tick);
    expect(meal?.methods).toEqual(['unprocessed']);
    expect(meal?.composition.berry).toBeCloseTo(8, 8);
    expect(meal?.composition.root).toBeCloseTo(14, 8);
    expect(Object.keys(meal?.composition ?? {})).toEqual(['berry', 'root']);
    // Each eaten food is recorded as eating it alone records it; the portion is not a food record.
    expect(actor(w).memory.discoveries).toMatchObject({
      berry: { nutrition: 8, toxicity: 0, observedAt: w.tick },
      root: { nutrition: 14, toxicity: 0, observedAt: w.tick },
    });
    expect(actor(w).memory.discoveries?.[PORTION]).toBeUndefined();
    // In part: the first unit is the berry, the next the root.
    let part = ok(step(w0, { ivo: eat(portion, 1) }));
    expect(of(part, 'ate')[0]?.data).toMatchObject({
      nutrition: 8,
      constituents: [{ resource: 'berry', quantity: 1 }],
    });
    expect(
      item(part, portion).componentLots?.map((l) => [l.resource, l.quantity]),
    ).toEqual([['root', 1]]);
    part = ok(step(part, { ivo: eat(portion, 1) }));
    expect(of(part, 'ate')[0]?.data).toMatchObject({
      nutrition: 14,
      constituents: [{ resource: 'root', quantity: 1 }],
    });
    expect(portions(part)).toEqual([]);
    // More than the portion holds is refused as for any food.
    refused(w0, eat(portion, 3), /insufficient-quantity|unavailable/);
    // Near-full satiety caps the usable nourishment as for any food.
    const full = v7Clone(w0);
    actor(full).vitals.satiety = 90;
    const capped = ok(step(full, { ivo: eat(portion, 2) }));
    expect(actor(capped).vitals.satiety).toBeLessThanOrEqual(100);
    expect(Number(of(capped, 'ate')[0]?.data.realized)).toBeLessThan(22);
    expect(portions(capped)).toEqual([]);
  });

  it('applies the real toxicity of a known but toxic constituent through eat', () => {
    // Ivo gathers real acorns and eats one: his own record shows nutrition 16 and toxicity 5.
    let w = place(fresh(), AT_ACORNS);
    w = ok(
      step(w, {
        ivo: { interface: 'gather', args: { target: ACORNS, quantity: 2 } },
      }),
    );
    const acorn = w.stacks.find(
      (s) => s.owner === 'ivo' && s.resource === 'acorn',
    );
    if (!acorn) throw new Error('Missing acorns.');
    w = ok(step(w, { ivo: eat(acorn.id, 1) }));
    expect(actor(w).memory.discoveries?.acorn).toMatchObject({
      nutrition: 16,
      toxicity: 5,
    });
    actor(w).vitals.energy = 40;
    const mix = prepare('combine', [
      [acorn.id, 1],
      [BASE.berry, 1],
    ]);
    w = going(step(w, { ivo: mix }));
    w = ok(step(w, { ivo: mix }));
    const [p] = portions(w);
    if (!p) throw new Error('Missing portion.');
    expect(of(w, 'food-portion-completed')[0]?.data).toMatchObject({
      nominalNutrition: 24,
      toxicity: 5,
    });
    actor(w).vitals.satiety = 40;
    const idle = step(w).world;
    const after = ok(step(w, { ivo: eat(p.id, 2) }));
    expect(actor(after).vitals.health).toBeCloseTo(
      actor(idle).vitals.health - 5,
      8,
    );
    expect(actor(after).vitals.satiety).toBeCloseTo(
      actor(idle).vitals.satiety + 24,
      8,
    );
    expect(of(after, 'injured')[0]?.data).toMatchObject({
      cause: 'food toxicity',
    });
  });

  it('keeps ageing each constituent by its own rule, and a spoiled constituent leaves the portion', () => {
    const m = made();
    const portion = m.portion;
    let w = m.w;
    const lots = () => item(w, portion).componentLots ?? [];
    for (let i = 0; i < 3; i++) {
      const before = {
        berryLot: lots()[0]?.decay ?? 0,
        rootLot: lots()[1]?.decay ?? 0,
        berry: item(w, BASE.berry).decay ?? 0,
        root: item(w, BASE.root).decay ?? 0,
      };
      w = step(w).world;
      // The same food carried by the same person ages by the same amount, inside or not.
      expect((lots()[0]?.decay ?? 0) - before.berryLot).toBeCloseTo(
        (item(w, BASE.berry).decay ?? 0) - before.berry,
        8,
      );
      expect((lots()[1]?.decay ?? 0) - before.rootLot).toBeCloseTo(
        (item(w, BASE.root).decay ?? 0) - before.root,
        8,
      );
      expect((lots()[0]?.decay ?? 0) - before.berryLot).toBeGreaterThan(0);
      // The portion shows its oldest constituent; no freshness is averaged or reset.
      expect(item(w, portion).decay).toBe(
        Math.max(lots()[0]?.decay ?? 0, lots()[1]?.decay ?? 0),
      );
    }
    // The berry reaches its lifetime: it spoils under the existing rule and leaves the portion.
    const berryLot = lots()[0];
    if (!berryLot) throw new Error('Missing berry lot.');
    berryLot.decay = 99.99;
    w = step(w).world;
    expect(of(w, 'spoiled').map((e) => e.target)).toContain(berryLot.id);
    expect(item(w, portion).quantity).toBe(1);
    expect(lots().map((l) => l.resource)).toEqual(['root']);
    expect(collectiveFoodProfile(w, item(w, portion))?.nutrition).toBe(14);
    const ate = ok(step(w, { ivo: eat(portion, 1) }));
    expect(of(ate, 'ate')[0]?.data).toMatchObject({
      nutrition: 14,
      constituents: [{ resource: 'root' }],
    });
    // A portion whose every constituent spoils is gone.
    const all = v7Clone(w);
    const root = item(all, portion).componentLots?.[0];
    if (root) root.decay = 239.99;
    const gone = step(all).world;
    expect(portions(gone)).toEqual([]);
  });

  it('pauses when the assembly round is not worked and resumes after rechecking, paying the one round once', () => {
    let w = going(step(fresh(), { ivo: combine() }));
    const aside = w.stacks.filter((s) => s.reservedFor).map((s) => s.id);
    const decay = item(w, aside[0] ?? '').decay ?? 0;
    const r = step(w);
    w = r.world;
    expect(types(w)).toEqual(['food-portion-paused']);
    expect(mine(w)[0]?.interface).toBe(id);
    expect(job(w)).toMatchObject({ status: 'paused', paidEnergy: 0 });
    // The food stays set aside, owned and ageing.
    expect(w.stacks.filter((s) => s.reservedFor).map((s) => s.id)).toEqual(
      aside,
    );
    expect(item(w, aside[0] ?? '').decay ?? 0).toBeGreaterThan(decay);
    // More idle rounds bring no progress and no further event.
    w = step(w).world;
    expect(mine(w)).toEqual([]);
    expect(job(w)?.status).toBe('paused');
    const idle = step(w).world;
    const resumed = step(w, { ivo: prepare('resume') });
    w = ok(resumed);
    expect(types(w)).toEqual([
      'food-portion-resumed',
      'food-portion-completed',
    ]);
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 1,
      8,
    );
    expect(job(w)).toMatchObject({ status: 'completed', paidEnergy: 1 });
    expect(portions(w)).toHaveLength(1);
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([50, 80]);
    // Nothing is left to resume or cancel.
    refused(
      w,
      prepare('resume'),
      /No unfinished preparation of yours to resume/,
    );
    // Too little energy at the assembly round pauses without spending anything.
    let low = going(step(fresh(), { ivo: combine() }));
    actor(low).vitals.energy = 0.5;
    low = ok(step(low, { ivo: combine() }));
    expect(types(low)).toEqual(['food-portion-paused']);
    expect(actor(low).vitals.energy).toBe(0.5);
    expect(portions(low)).toEqual([]);
    expect(job(low)?.status).toBe('paused');
    actor(low).vitals.energy = 5;
    low = ok(step(low, { ivo: prepare('resume') }));
    expect(types(low)).toEqual([
      'food-portion-resumed',
      'food-portion-completed',
    ]);
    expect(actor(low).vitals.energy).toBe(4);
  });

  it('cancels by returning the surviving set-aside food once, without refunds', () => {
    let w = going(step(fresh(), { ivo: combine() }));
    w = step(w).world;
    const aside = w.stacks.filter((s) => s.reservedFor);
    const idle = step(w).world;
    const r = step(w, { ivo: prepare('cancel') });
    w = ok(r);
    expect(types(w)).toEqual(['food-portion-cancelled']);
    const e = mine(w)[0];
    expect(e?.data).toMatchObject({ status: 'cancelled', output: null });
    expect(e?.data.returned).toMatchObject(
      aside.map((s) => ({ item: s.id, quantity: 1, owner: 'ivo' })),
    );
    expect(job(w)?.status).toBe('cancelled');
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    for (const s of aside)
      expect(item(w, s.id)).toMatchObject({ owner: 'ivo', quantity: 1 });
    expect(portions(w)).toEqual([]);
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([50, 80]);
    // No energy was spent, and none is refunded; the elapsed rounds stay elapsed.
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    // Released once: there is nothing left to cancel.
    refused(
      w,
      prepare('cancel'),
      /No unfinished preparation of yours to cancel/,
    );
    // The returned food is ordinary food again.
    ok(step(w, { ivo: eat(aside[0]?.id ?? '', 1) }));
  });

  it('fails when set-aside food spoils, returning only the survivors', () => {
    let w = going(step(fresh(), { ivo: combine() }));
    const aside = w.stacks.filter((s) => s.reservedFor);
    const berry = aside.find((s) => s.resource === 'berry');
    const root = aside.find((s) => s.resource === 'root');
    if (!berry || !root) throw new Error('Missing set-aside food.');
    berry.decay = 99.99;
    w = step(w).world;
    expect(types(w)).toEqual(['food-portion-failed']);
    expect(of(w, 'spoiled').map((e) => e.target)).toContain(berry.id);
    expect(mine(w)[0]?.data).toMatchObject({
      status: 'failed',
      output: null,
      returned: [{ item: root.id, quantity: 1, owner: 'ivo' }],
    });
    expect(job(w)?.status).toBe('failed');
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    expect(w.stacks.some((s) => s.id === berry.id)).toBe(false);
    expect(item(w, root.id).owner).toBe('ivo');
    expect(portions(w)).toEqual([]);
    expect([held(w, 'berry'), held(w, 'root')]).toEqual([40, 80]);
    refused(w, prepare('resume'), /No unfinished preparation/);
  });

  it('at death leaves the surviving set-aside food on the ground where the person died, once', () => {
    let w = going(step(fresh(), { ivo: combine() }));
    const aside = w.stacks.filter((s) => s.reservedFor).map((s) => s.id);
    const where = { ...actor(w).position };
    // Starvation this round, in which he does not assemble: the existing physiology kills Ivo.
    actor(w).vitals.health = 0.01;
    actor(w).vitals.satiety = 0;
    w = step(w).world;
    expect(of(w, 'died').map((e) => e.actor)).toEqual(['ivo']);
    const ended = mine(w);
    expect(ended.map((e) => e.type)).toEqual([
      'food-portion-paused',
      'food-portion-cancelled',
    ]);
    expect(ended[1]?.data).toMatchObject({
      cause: 'death',
      status: 'cancelled',
      output: null,
    });
    expect(job(w)?.status).toBe('cancelled');
    for (const sid of aside)
      expect(item(w, sid)).toMatchObject({
        owner: null,
        quantity: 1,
        position: where,
      });
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    expect(w.stacks.filter((s) => s.resource === PORTION)).toEqual([]);
    // Nobody inherits the food: it lies on the ground.
    expect(w.stacks.filter((s) => aside.includes(s.id) && s.owner)).toEqual([]);
    expect(collectiveJobs(w, id).filter((j) => j.status === 'paused')).toEqual(
      [],
    );
  });

  it('awards nothing for preparing: no satisfaction, milestone or meal, and no excluded word in any event', () => {
    const w0 = fresh();
    let w = going(step(w0, { ivo: combine() }));
    let idle = step(w0).world;
    const seen: V7Event[] = [...w.events];
    w = ok(step(w, { ivo: combine() }));
    idle = step(idle).world;
    seen.push(...w.events);
    for (const e of seen.filter((e) => e.actor === 'ivo'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'meal-experience',
        'ate',
      ]).not.toContain(e.type);
    // Only the physical state differs, by the 1 energy of real work; no source or mental gain.
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
    expect(actor(w).wellbeing.mental).toBe(actor(idle).wellbeing.mental);
    expect(actor(w).wellbeing.physical).toBeLessThan(
      actor(idle).wellbeing.physical,
    );
    expect(actor(w).experience?.mental).toBe(actor(idle).experience?.mental);
    expect(actor(w).experience?.meals).toEqual(actor(idle).experience?.meals);
    expect(actor(w).experience?.pleasure).toBe(
      actor(idle).experience?.pleasure,
    );
    expect(actor(w).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(JSON.stringify(actor(w).wellbeing.sources)).not.toContain(id);
    // Every event text of the operation and of eating a portion.
    const { w: m, portion } = made();
    let text = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith('food-portion-')),
      ...of(ok(step(m, { ivo: eat(portion, 2) })), 'ate'),
    ]);
    let p = going(step(fresh(), { ivo: combine() }));
    p = step(p).world;
    text += JSON.stringify(mine(p));
    p = ok(step(p, { ivo: prepare('cancel') }));
    text += JSON.stringify(mine(p));
    expect(text).toContain('food-portion-paused');
    expect(text).toContain('food-portion-cancelled');
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('changes nothing where the revision is not installed: mixed foods stay invalid there', () => {
    const forge = (w: V7World, resource: string) => {
      const a = actor(w);
      const lot = (food: string, n: number): V7Stack => ({
        id: `forged-${food}`,
        resource: food,
        quantity: 1,
        quantityTenths: 10,
        position: { ...a.position },
        owner: 'ivo',
        origin: 'fixture',
        harvestedAt: 0,
        decay: n,
      });
      w.stacks.push({
        ...lot(resource, 0),
        id: 'forged-mix',
        quantity: 2,
        quantityTenths: 20,
        componentLots: [lot('berry', 0), lot('root', 0)],
      });
      return w;
    };
    // Without the revision the same portion-shaped stack is invalid, and has no food profile.
    const bare = forge(
      v7Clone(initialLongWorld('long-ex27', 'long-culture-v2-showcase')),
      PORTION,
    );
    expect(
      collectiveFoodProfile(bare, item(bare, 'forged-mix')),
    ).toBeUndefined();
    expect(() => step(bare)).toThrow(/Invalid original material components/);
    // With it, only a portion may hold different foods; any other stack still may not.
    const other = forge(installed(), 'berry');
    expect(() => step(other)).toThrow(/Invalid original material components/);
    const own = forge(installed(), PORTION);
    expect(() => step(own)).not.toThrow();
    // An ordinary meal is recorded exactly as before: no constituents, the food's own record.
    const w = ok(step(fresh(), { ivo: eat(BASE.berry, 1) }));
    expect(Object.keys(of(w, 'ate')[0]?.data ?? {})).toEqual([
      'quantity',
      'resource',
      'nutrition',
      'realized',
      'origin',
    ]);
    expect(actor(w).memory.discoveries?.berry).toMatchObject({
      nutrition: 8,
      toxicity: 0,
      observedAt: w.tick,
    });
  });
});
