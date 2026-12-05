import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Reach,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Actor,
  V7Data,
  V7Event,
  V7Object,
  V7Package,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'inspect-plant-tissue';
const REVISION = `${id}@1`;
const REPORTS = `long:${id}:reports`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'tissue-inspection',
  'tissue-inspection-refused',
  'extraction-refused',
  'tissue-detached',
  'food-consumed',
  'consumption-refused',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 162 packages registered before development-21 (up to and
 * including apply-basal-fuel-support@1). */
const EXISTING_DIGEST =
  '31a7440b6a4f85c7b3d69ed50e1aee1833f074737d4a17333cb506bd0382cbb7';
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
  'prepare-insulating-material@1',
  'search-surfaces-by-touch@1',
  'apply-basal-fuel-support@1',
];
/** Tarn's round-140 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 35.3, y: 9 };
const ROUND140 = {
  health: 25.26364966,
  energy: 17.76643314,
  satiety: 0,
  temperature: 1.95238212,
};
/** Beside the root plant east of the cave, within its interaction reach. */
const BESIDE_ROOT = { x: 42.22, y: 9.3 };
const NO_TISSUE =
  'no separately represented accessible edible non-fruit tissue is established';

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
const actor = (w: V7World, who = 'tarn'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const plant = (w: V7World, key: string): V7Object => {
  const o = w.objects.find((o) => o.id === key);
  if (!o) throw new Error(`Missing ${key}.`);
  return o;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'tarn' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const act = (mode: string, extra: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...extra },
});
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const STUDIED = (() => {
  const r = step(installed(), { tarn: LEARN });
  expect(r.outcomes.tarn?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Tarn as at round 140: inside cave-1, starving, body 1.95, nothing owned; both cave berry
 * plants mature on poor soil with fruit stock 0; the root plant east of the cave in his records
 * as empty when last seen. */
const TARN = (() => {
  const w = v7Clone(STUDIED);
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, ROUND140);
  a.memory.discoveries = {
    root: { nutrition: 14, toxicity: 0, observedAt: 7 },
    berry: { nutrition: 8, toxicity: 0, observedAt: 67 },
  };
  w.stacks = w.stacks.filter((s) => s.owner !== 'tarn');
  for (const key of ['wild-berry-0', 'wild-berry-1'])
    Object.assign(plant(w, key).data, {
      stock: 0,
      capacity: 2,
      stage: 'mature',
      soil: 0.25,
    });
  // His records of both cave plants as seen this round, and of the root plant.
  const seen = ['wild-berry-0', 'wild-berry-1'].map((key) => ({
    object: v7Clone(plant(w, key)),
    seenAt: w.tick,
  }));
  const root = v7Clone(plant(w, 'commons-root-7-0'));
  root.data.stock = 0;
  a.memory.objects = [
    ...a.memory.objects.filter(
      (m) => ![root.id, 'wild-berry-0', 'wild-berry-1'].includes(m.object.id),
    ),
    ...seen,
    { object: root, seenAt: 125 },
  ];
  return w;
})();
const tarn140 = () => v7Clone(TARN);
/** A rested person beside the root plant with whole root units, warm enough for work. */
const besideRoot = (stock = 2) => {
  const w = tarn140();
  const a = actor(w);
  a.position = { ...BESIDE_ROOT };
  Object.assign(a.vitals, {
    health: 80,
    energy: 30,
    satiety: 10,
    temperature: 20,
  });
  plant(w, 'commons-root-7-0').data.stock = stock;
  return w;
};
/** A refused request spends nothing and leaves the world as an idle round would, apart from its
 * own event. */
function free(w: V7World, action: V7Action, type: string) {
  const r = step(w, { tarn: action }),
    idle = step(w).world;
  expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
  expect(types(r.world)).toEqual([...types(idle), type]);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  expect(actor(r.world).extensionState[REPORTS]).toEqual(
    actor(idle).extensionState[REPORTS],
  );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(
    r.world.events.filter((e) => e.type === 'gathered' || e.type === 'ate'),
  ).toEqual([]);
  const e = mine(r.world).at(-1);
  expect(e?.type).toBe(type);
  expect(e?.data).toMatchObject({
    paid: { energy: 0, rounds: 0 },
    verifiedOutcome: 'refused',
    reward: 'none',
    visual: { success: false, animate: false, foliageShown: false },
  });
  return e?.data.failedChecks as string[];
}

describe('inspecting and acquiring represented plant tissue in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[21]).toBe(pkg);
    expect(scoped.slice(0, 20)).toEqual(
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
      'assess-food-acquisition@1',
      'forest.gather',
      'forest.eat',
      'open.probe',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'foodAssessmentRehearse',
      'foodAssessmentTravel',
      'v7Observe',
      'v7Reach',
      'forestEvent',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Inspect and acquire represented plant tissue',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'tissue-inspection',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['inspect', 'extract', 'eat']);
    expect(props.tissue?.enum).toEqual([
      'any',
      'root',
      'tuber',
      'stem',
      'leaf',
      'bark',
    ]);
    expect(props.quantity).toEqual({ type: 'integer', minimum: 1, maximum: 1 });
    expect(props.target).toBeUndefined();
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
    // Every package registered before development-21, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, 162);
    expect(existing.at(-1)?.id).toBe('apply-basal-fuel-support');
    expect(
      sha(
        Object.fromEntries(
          existing
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      ),
    ).toBe(EXISTING_DIGEST);
  });

  it('inspects Tarn in cave-1 for one round and 0.2 energy below body 7: both berry plants carry only depleted fruit and no other tissue; nothing is detached, created or eaten', () => {
    const w = tarn140();
    const r = step(w, { tarn: act('inspect') }),
      idle = step(w).world;
    expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
    expect(types(r.world)).toEqual(['tissue-inspection']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(r.world).position).toEqual(CAVE);
    expect(r.world.objects).toEqual(idle.objects);
    expect(r.world.stacks).toEqual(idle.stacks);
    expect(
      r.world.events.filter((e) =>
        ['gathered', 'ate', 'information-confirmed'].includes(e.type),
      ),
    ).toEqual([]);
    const e = one(r.world, 'tissue-inspection');
    expect(e.interface).toBe(id);
    expect(e.data).toMatchObject({
      operation: id,
      revision: REVISION,
      actor: 'tarn',
      mode: 'inspect',
      tissue: 'any',
      tick: r.world.tick,
      position: CAVE,
      verifiedOutcome: 'no edible non-fruit tissue established',
      paid: { energy: 0.2, rounds: 1 },
      reward: 'none',
      visual: {
        component: 'plant-tissue',
        state: 'none-established',
        success: false,
        animate: false,
        foliageShown: false,
        harvestShown: false,
        mealShown: false,
        healingShown: false,
      },
    });
    expect(e.description).toContain(NO_TISSUE);
    const report = e.data.report as V7Data;
    const plants = report.plants as V7Data[];
    expect(plants.map((p) => p.plant)).toEqual([
      'wild-berry-0',
      'wild-berry-1',
    ]);
    for (const p of plants) {
      expect(p).toMatchObject({
        revision: 'foundation-forest@1',
        ledger: {
          resource: 'berry',
          part: 'fruit',
          stock: 0,
          capacity: 2,
          stage: 'mature',
          soil: 0.25,
        },
        fruit: 'fruit stock observed depleted',
        identity: { status: 'identified-safe', nutrition: 8, toxicity: 0 },
        edibleNonFruit: false,
      });
      expect(p.tissues).toEqual(
        ['root', 'tuber', 'stem', 'leaf', 'bark'].map((kind) => ({
          kind,
          status: 'not represented',
        })),
      );
    }
    expect(report.statement).toEqual([
      `wild-berry-0 (foundation-forest@1): only a berry ledger (fruit), stock 0; ${NO_TISSUE}`,
      `wild-berry-1 (foundation-forest@1): only a berry ledger (fruit), stock 0; ${NO_TISSUE}`,
    ]);
    expect(report.representation as string).toContain(
      'no plant carries a second tissue ledger',
    );
    expect(report.leads).toEqual([
      expect.objectContaining({
        id: 'commons-root-7-0',
        resource: 'root',
        lastSeen: 125,
        stockThen: 0,
      }),
    ]);
    expect(actor(r.world).extensionState[REPORTS]).toEqual([report]);
    expect(actor(r.world).memory.knowledge?.[`${id}:report`]).toMatchObject({
      verified: false,
    });
  });

  it('refuses a repeated paid inspect on unchanged plants, revisions and evidence at no cost, and charges again once the evidence changes', () => {
    const w = tarn140();
    actor(w).vitals.health = 60;
    const first = step(w, { tarn: act('inspect') }).world;
    const earlier = one(first, 'tissue-inspection').data.report as V7Data;
    const why = free(first, act('inspect'), 'tissue-inspection-refused');
    expect(why[0]).toBe(
      `unchanged: report ${earlier.report as string} of round ${String(earlier.observedAt as number)} already covers these plants, revisions and your evidence; a repeat is not charged`,
    );
    // A narrower request already covered by that report is refused free as well.
    expect(
      free(
        first,
        act('inspect', { plant: 'wild-berry-1', tissue: 'root' }),
        'tissue-inspection-refused',
      ),
    ).toEqual(why);
    const changed = v7Clone(first);
    plant(changed, 'wild-berry-0').data.stock = 1;
    const again = step(changed, { tarn: act('inspect') });
    expect(types(again.world).at(-1)).toBe('tissue-inspection');
    expect(actor(again.world).vitals.energy).toBeCloseTo(
      actor(step(changed).world).vitals.energy - 0.2,
      8,
    );
  });

  it('refuses inspect at no cost below health 20 or 10.2 energy, but not for a cold body alone', () => {
    const low = tarn140();
    actor(low).vitals.health = 19;
    expect(free(low, act('inspect'), 'tissue-inspection-refused')).toEqual([
      'health 19.00 is below 20',
    ]);
    const tired = tarn140();
    actor(tired).vitals.energy = 10.1;
    expect(free(tired, act('inspect'), 'tissue-inspection-refused')[0]).toMatch(
      /^energy 10\.10 is below 10\.2/,
    );
    const far = tarn140();
    expect(
      free(
        far,
        act('inspect', { plant: 'commons-root-7-0' }),
        'tissue-inspection-refused',
      ),
    ).toEqual(['commons-root-7-0 is not a plant in your sight now']);
  });

  it("refuses Tarn's extraction now at no cost: body 1.95, no root ledger on a berry plant and out of reach, with distance and navigate cost and no travel", () => {
    const w = tarn140();
    const why = free(
      w,
      act('extract', { plant: 'wild-berry-0', tissue: 'root' }),
      'extraction-refused',
    );
    expect(why[0]).toBe('body 1.95 is below 7: no physical work');
    expect(why[1]).toBe(
      'no root ledger is represented on wild-berry-0: it carries only its berry (fruit) stock 0; fruit is never subtracted to make another tissue',
    );
    expect(why[2]).toMatch(
      /^out of reach: [\d.]+ to the reachable boundary \(navigate \d+ round\(s\), [\d.]+ energy\)$/,
    );
    expect(why).toHaveLength(3);
    const r = step(w, {
      tarn: act('extract', { plant: 'wild-berry-0', tissue: 'root' }),
    });
    const e = one(r.world, 'extraction-refused');
    expect(e.data).toMatchObject({
      mode: 'extract',
      source: 'wild-berry-0',
      tissue: 'root',
      quantity: 0,
    });
    expect((e.data.travel as { note: string }).note).toContain(
      'travel is a separate navigate',
    );
    expect(actor(r.world).position).toEqual(CAVE);
    // Health and energy gates.
    const weak = tarn140();
    Object.assign(actor(weak).vitals, { health: 15, energy: 11 });
    const both = free(
      weak,
      act('extract', { plant: 'wild-berry-0', tissue: 'root' }),
      'extraction-refused',
    );
    expect(both.slice(0, 3)).toEqual([
      'health 15.00 is below 20',
      'body 1.95 is below 7: no physical work',
      'energy 11.00 is below 12: detaching costs 2 and keeps 10',
    ]);
    // Malformed requests.
    expect(
      free(
        w,
        act('extract', { plant: 'wild-berry-0', tissue: 'any' }),
        'extraction-refused',
      ),
    ).toEqual(['tissue is one of root, tuber, stem, leaf, bark']);
    // More than one whole unit is refused by the parameter contract before the handler runs.
    const many = step(w, {
        tarn: act('extract', {
          plant: 'wild-berry-0',
          tissue: 'root',
          quantity: 2,
        }),
      }),
      idle = step(w).world;
    expect(many.outcomes.tarn?.success).toBe(false);
    expect(many.outcomes.tarn?.reason).toMatch(/quantity/);
    expect(types(many.world)).toEqual(types(idle));
    expect(actor(many.world).vitals).toEqual(actor(idle).vitals);
    expect(many.world.objects).toEqual(idle.objects);
  });

  it('never subtracts fruit to make another tissue, even with ripe fruit within reach', () => {
    const w = besideRoot();
    const a = actor(w);
    const berry = plant(w, 'commons-berry-7-0');
    berry.data.stock = 2;
    a.position = { x: 42.9, y: 4.6 };
    expect(v7Reach(a, berry.spatial)).toBe(true);
    const why = free(
      w,
      act('extract', { plant: 'commons-berry-7-0', tissue: 'leaf' }),
      'extraction-refused',
    );
    expect(why).toEqual([
      'no leaf ledger is represented on commons-berry-7-0: it carries only its berry (fruit) stock 2; fruit is never subtracted to make another tissue',
    ]);
  });

  it('detaches exactly one whole root unit through the real harvest transfer only where a root ledger is represented, then eats it only through eat', () => {
    const w = besideRoot(2);
    expect(v7Reach(actor(w), plant(w, 'commons-root-7-0').spatial)).toBe(true);
    // Refusals first: unidentified, wrong tissue, revision, empty ledger.
    const stranger = v7Clone(w);
    actor(stranger).memory.discoveries = {};
    expect(
      free(
        stranger,
        act('extract', { plant: 'commons-root-7-0', tissue: 'root' }),
        'extraction-refused',
      ),
    ).toEqual(['root on commons-root-7-0: unidentified']);
    expect(
      free(
        w,
        act('extract', { plant: 'commons-root-7-0', tissue: 'bark' }),
        'extraction-refused',
      ),
    ).toEqual([
      'no bark ledger is represented on commons-root-7-0: it carries only its root (root) stock 2; fruit is never subtracted to make another tissue',
    ]);
    expect(
      free(
        w,
        act('extract', {
          plant: 'commons-root-7-0',
          tissue: 'root',
          revision: 'foundation-forest@2',
        }),
        'extraction-refused',
      ),
    ).toEqual([
      'revision foundation-forest@1 differs from the expected foundation-forest@2',
    ]);
    expect(
      free(
        besideRoot(0),
        act('extract', { plant: 'commons-root-7-0', tissue: 'root' }),
        'extraction-refused',
      ),
    ).toEqual(['root on commons-root-7-0: observed empty: no whole unit now']);
    // The real transfer.
    const r = step(w, {
        tarn: act('extract', {
          plant: 'commons-root-7-0',
          tissue: 'root',
          quantity: 1,
          revision: 'foundation-forest@1',
        }),
      }),
      idle = step(w).world;
    expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
    expect(plant(r.world, 'commons-root-7-0').data.stock).toBe(1);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 2,
      8,
    );
    expect(actor(r.world).vitals.satiety).toBe(actor(idle).vitals.satiety);
    const items = r.world.stacks.filter((s) => s.owner === 'tarn');
    expect(items).toHaveLength(1);
    const item = items[0];
    if (!item) throw new Error('Missing item.');
    expect(item).toMatchObject({
      resource: 'root',
      quantity: 1,
      origin: 'commons-root-7-0',
    });
    expect(
      r.world.events.filter((e) => e.actor === 'tarn').map((e) => e.type),
    ).toEqual(expect.arrayContaining(['gathered', 'tissue-detached']));
    expect(r.world.events.some((e) => e.type === 'ate')).toBe(false);
    expect(one(r.world, 'tissue-detached').data).toMatchObject({
      actor: 'tarn',
      mode: 'extract',
      source: 'commons-root-7-0',
      sourceRevision: 'foundation-forest@1',
      tissue: 'root',
      quantity: 1,
      verifiedOutcome: 'detached',
      ledger: { before: 2, after: 1, resource: 'root' },
      item: {
        id: item.id,
        origin: 'commons-root-7-0',
        resource: 'root',
        quantity: 1,
        mass: 0.4,
        nutrition: 14,
        toxicity: 0,
        spoilage: 240,
      },
      paid: { energy: 2, rounds: 1 },
      reward: 'none',
      visual: { state: 'detached', success: true, mealShown: false },
    });
    // eat refuses an item it did not detach, then eats the detached unit through forest.eat.
    const other = v7Clone(r.world);
    other.stacks.push({
      ...item,
      id: 'item-not-detached',
    });
    expect(
      free(
        other,
        act('eat', { item: 'item-not-detached' }),
        'consumption-refused',
      ),
    ).toEqual([
      'item-not-detached was not detached by this operation; use eat',
    ]);
    const meal = step(r.world, { tarn: act('eat', { item: item.id }) }),
      rest = step(r.world).world;
    expect(meal.outcomes.tarn?.success, meal.outcomes.tarn?.reason).toBe(true);
    expect(meal.world.stacks.find((s) => s.id === item.id)?.quantity ?? 0).toBe(
      0,
    );
    expect(actor(meal.world).vitals.satiety).toBeCloseTo(
      actor(rest).vitals.satiety + 14,
      6,
    );
    expect(actor(meal.world).vitals.health).toBeLessThanOrEqual(
      actor(rest).vitals.health + 1e-9,
    );
    expect(meal.world.events.some((e) => e.type === 'ate')).toBe(true);
    expect(one(meal.world, 'food-consumed').data).toMatchObject({
      mode: 'eat',
      source: 'commons-root-7-0',
      tissue: 'root',
      quantity: 1,
      item: item.id,
      verifiedOutcome: 'consumed',
      reward: 'none',
      visual: { state: 'consumed', healingShown: false },
    });
    // Nothing remains to eat: a fresh invocation is refused at no cost.
    expect(
      free(meal.world, act('eat', { item: item.id }), 'consumption-refused'),
    ).toEqual([`${item.id} is not one of your own unreserved items`]);
  });

  it('gives Tarn a paid report that no edible non-fruit tissue is established and a free extraction refusal; no food, healing or reward', () => {
    const w = tarn140();
    const r = step(w, {
      tarn: act('inspect', { plant: 'wild-berry-1', tissue: 'root' }),
    });
    const e = one(r.world, 'tissue-inspection');
    expect(e.data).toMatchObject({
      source: 'wild-berry-1',
      sourceRevision: 'foundation-forest@1',
      tissue: 'root',
      reward: 'none',
    });
    expect((e.data.report as V7Data).statement).toEqual([
      `wild-berry-1 (foundation-forest@1): only a berry ledger (fruit), stock 0; ${NO_TISSUE}`,
    ]);
    expect(r.world.stacks.filter((s) => s.owner === 'tarn')).toEqual([]);
    expect(actor(r.world).vitals.satiety).toBe(0);
    expect(actor(r.world).vitals.health).toBeLessThan(ROUND140.health);
    expect(
      r.world.events.some(
        (e) => e.actor === 'tarn' && e.data.qualified === true,
      ),
    ).toBe(false);
    // Only the ordinary physical state differs from an idle round: no mental award or source.
    const idle = actor(step(w).world).wellbeing;
    expect(actor(r.world).wellbeing.mental).toEqual(idle.mental);
    expect(actor(r.world).wellbeing.sources).toEqual(idle.sources);
  });
});
