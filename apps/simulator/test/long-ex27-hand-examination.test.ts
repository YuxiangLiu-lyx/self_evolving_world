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

const id = 'examine-material-by-hand';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const KNOWLEDGE = `${id}:report`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'hand-examination-refused',
  'hand-examination-started',
  'hand-examination-completed',
  'hand-examination-interrupted',
  'hand-examination-cancelled',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 155 packages registered before this one. */
const EXISTING_DIGEST =
  '8607e3aba28b2dd6c66477df039b3856bbb5f2a768e779f556f55c3726167341';
/** The same map over the first 154, as asserted by assess-food-acquisition@1. */
const FOOD_ASSESSMENT_DIGEST =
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
  'assess-food-acquisition@1',
];
/** Rook's round-130 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND130 = {
  health: 50.81016006,
  energy: 18.10326896,
  satiety: 5,
  temperature: 1.08347678,
};
/** Summer noon: light inside cave-1 is about 0.15, above the 0.1 low-light line. At the
 * round-130 time of year it never passes 0.06 inside the cave. */
const NOON = 176;
const AUTUMN = 505;
/** Outside cave-1 in open daylight. */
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
  args: { mode, purpose: 'look for loose material within reach', ...args },
});
const vitals = (w: V7World) => actor(w).vitals;
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (w: V7World) =>
  one(w, 'hand-examination-completed').data.report as V7Data;
const codes = (w: V7World) =>
  one(w, 'hand-examination-refused').data.reasonCodes as string[];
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
function refused(w: V7World, action: V7Action, code: string) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(r.outcomes.rook?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), 'hand-examination-refused']);
  expect(codes(r.world)).toContain(code);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  const data = one(r.world, 'hand-examination-refused').data;
  expect(data).toMatchObject({ status: 'refused', paidEnergy: 0 });
  return r.world;
}
/** A loose item lying at a place, as a drop would leave it. */
function lay(w: V7World, resource: string, at = CAVE, quantity = 1) {
  w.stacks.push({
    id: `test-loose-${resource}`,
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
/** Rook inside cave-1 with nothing owned, warm enough for hand work, at summer noon. */
const WARM = (() => {
  const w = v7Clone(STUDIED);
  w.time = NOON;
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, { ...ROUND130, temperature: 20 });
  a.memory.discoveries = {
    ...a.memory.discoveries,
    berry: { nutrition: 8, toxicity: 0, observedAt: 7 },
  };
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  return w;
})();
const warm = () => v7Clone(WARM);
/** Rook as at round 130: body 1.08, low light in the cave. */
const rook130 = () => {
  const w = warm();
  w.time = AUTUMN;
  Object.assign(actor(w).vitals, ROUND130);
  return w;
};
/** An examination opened in an earlier round that never completed. */
function opened(w: V7World, mode: string, committed: boolean, signature = '') {
  actor(w).extensionState[STATE] = {
    operation: id,
    actionId: 'examination-test-open',
    actor: 'rook',
    mode,
    status: mode === 'inspect' ? 'inspecting' : 'testing',
    purpose: 'look for loose material within reach',
    target: null,
    patch: { ...CAVE, side: 0.1, area: 0.01, depth: 0.01 },
    signature,
    startTick: w.tick - 1,
    endTick: null,
    paidEnergy: committed ? 0.5 : 0,
    committed,
    report: null,
    stopReason: null,
  };
  return w;
}
const TRIED = ok(step(warm(), { rook: act('hand-trial') }));

describe('examining material by hand in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[13]).toBe(pkg);
    expect(scoped.slice(0, 14)).toEqual([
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
      'open.probe',
      'scan-local-surroundings@1',
      'controlled-exertion@1',
      'assess-cold-response@1',
      'assess-food-acquisition@1',
      'base:pickup:1',
      'base:gather:1',
      'base:eat:1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'forestPhysiology',
      'foodAssessmentRehearse',
      'LOCAL_SCAN',
      'v7Spend',
      'openRemember',
      'forestEvent',
      'v7Reach',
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
      references: { target: 'optional-exact-visible' },
      practiceEvidence: 'hand-examination-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'inspect',
      'hand-trial',
      'resume',
      'cancel',
    ]);
    expect(ability.parameters.properties?.side).toMatchObject({
      minimum: 0.01,
      maximum: 0.1,
    });
    expect(ability.parameters.properties?.depth).toMatchObject({
      minimum: 0,
      maximum: 0.01,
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
    // Every package registered before this one, by id@version, is byte-identical.
    const digest = (list: V7Package[]) =>
      sha(
        Object.fromEntries(
          list
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    expect(existing).toHaveLength(155);
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 154))).toBe(FOOD_ASSESSMENT_DIGEST);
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
    const early = step(g, { rook: act('inspect') });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('inspects a lit reachable patch for one round and 0.2 energy, below body 7 too, reporting what is seen apart from what stays unknown', () => {
    for (const temperature of [20, 1.08347678]) {
      const w0 = warm();
      vitals(w0).temperature = temperature;
      const idle = step(w0).world,
        w = ok(step(w0, { rook: act('inspect') }));
      expect(w.tick).toBe(w0.tick + 1);
      expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
      expect(vitals(w).temperature).toBe(vitals(idle).temperature);
      expect(vitals(w).health).toBe(vitals(idle).health);
      expect(actor(w).position).toEqual(CAVE);
      expect(types(w)).toEqual([
        'hand-examination-started',
        'hand-examination-completed',
      ]);
      const r = report(w);
      expect(r).toMatchObject({
        mode: 'inspect',
        observedAt: w.tick,
        subject: 'surface patch',
        patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0.01 },
        inside: { id: 'cave-1', revision: 'foundation-forest@1' },
        result: 'completed-negative',
        exposed: [],
        changedGeometry: null,
        displacement: { measured: 0 },
        paid: { energy: 0.2, rounds: 1 },
      });
      expect(r.surface).toMatchObject({
        appearance: 'rocky ground inside cave-1',
        safeEdibility: 'not food',
        acquisition: 'nothing acquired',
      });
      expect(r.unknown).toEqual(
        expect.arrayContaining([
          'composition below the visible surface is not observed',
          'safety to touch or to eat is not established by looking',
        ]),
      );
      expect(actor(w).memory.knowledge?.[KNOWLEDGE]?.verified).toBe(false);
      expect(w.stacks).toEqual(idle.stacks);
      expect(w.objects).toEqual(idle.objects);
    }
  });

  it('refuses inspection without cost in low light, out of reach, out of sight, on water, without a purpose, out of bounds, or with nothing new to see', () => {
    const dim = warm();
    dim.time = AUTUMN;
    refused(dim, act('inspect'), 'low-light');
    refused(warm(), act('inspect', { x: CAVE.x + 1.2 }), 'out-of-reach');
    // Just inside the south wall; the patch lies just outside it, within arm's reach.
    const wall = warm();
    actor(wall).position = { x: 33.5, y: 9.3 };
    refused(wall, act('inspect', { x: 33.5, y: 10.05 }), 'not-in-sight');
    refused(warm(), act('inspect', { purpose: '' }), 'no-purpose');
    // Beyond 0.01 m2 or 0.01 m deep the request is rejected by its schema, at no cost.
    for (const args of [{ side: 0.2 }, { depth: 0.02 }]) {
      const r = step(warm(), { rook: act('inspect', args) });
      expect(r.outcomes.rook?.success).toBe(false);
      expect(r.outcomes.rook?.reason).toMatch(/side|depth/);
      expect(vitals(r.world)).toEqual(vitals(step(warm()).world));
      expect(types(r.world)).toEqual([]);
    }
    // Water in the next cell east, clear of the body but within reach.
    const wet = warm();
    const row = wet.terrain[9] ?? '';
    wet.terrain[9] = `${row.slice(0, 35)}~${row.slice(36)}`;
    refused(wet, act('inspect', { x: 35.1 }), 'not-a-surface');
    const low = warm();
    vitals(low).energy = 10.1;
    refused(low, act('inspect'), 'energy-below-10.2');
    const weak = warm();
    vitals(weak).health = 19.5;
    refused(weak, act('inspect'), 'health-below-20');
    // Once inspected, the unchanged patch offers nothing new; a changed surface does.
    const done = ok(step(warm(), { rook: act('inspect') }));
    refused(done, act('inspect'), 'nothing-new');
    const changed = lay(v7Clone(done), 'stone');
    const again = ok(step(changed, { rook: act('inspect') }));
    expect(report(again).result).toBe('observed-material');
  });

  it('tries an unchanged sheltered patch once by hand for one round and 0.5 energy: depth 0, displacement 0, loose-soil testing unavailable', () => {
    const idle = step(warm()).world,
      w = TRIED;
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(vitals(w).temperature).toBe(vitals(idle).temperature);
    expect(actor(w).position).toEqual(CAVE);
    const r = report(w);
    expect(r).toMatchObject({
      mode: 'hand-trial',
      result: 'completed-negative',
      stopReason:
        'resistance at the surface: rocky ground; no digging through rock',
      measured: {
        areaExamined: 0.01,
        depthReached: 0,
        depthLimit: 0.01,
        displacement: 0,
        looseItemsHandled: 0,
      },
      unavailable: [
        'loose-soil testing: no ground kind has a represented loose layer',
      ],
      exposed: [],
      changedGeometry: null,
      paid: { energy: 0.5, rounds: 1 },
    });
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    expect(food(w)).toBe(food(idle));
    // One trial per unchanged patch and method, kept beyond the report window; a smaller
    // bound is a fresh patch.
    expect(actor(w).extensionState[`long:${id}:done`]).toEqual([
      `hand-trial|${r.signature as string}`,
    ]);
    refused(w, act('hand-trial'), 'already-tried');
    ok(step(w, { rook: act('hand-trial', { side: 0.05, depth: 0.005 }) }));
    // A materially changed surface permits one new, separately checked trial.
    const changed = lay(v7Clone(w), 'stone');
    const again = ok(step(changed, { rook: act('hand-trial') }));
    expect(report(again).result).toBe('observed-material');
    refused(again, act('hand-trial'), 'already-tried');
  });

  it('handles loose items where they lie: lifts one and sets it back, never moves, labels unknown material food or spawns anything', () => {
    for (const resource of ['stone', 'mushroom', 'berry']) {
      const w0 = lay(warm(), resource, { x: CAVE.x + 0.3, y: CAVE.y }, 2),
        idle = step(w0).world;
      const w = ok(
        step(w0, {
          rook: act('hand-trial', { target: `test-loose-${resource}` }),
        }),
      );
      const r = report(w);
      expect(r.result).toBe('observed-material');
      expect(r.stopReason).toBe(
        'first limit: one loose piece lifted and set back where it lay',
      );
      expect((r.measured as V7Data).displacement).toBe(0);
      expect((r.measured as V7Data).massHandled).toBeGreaterThan(0);
      expect(w.stacks).toEqual(idle.stacks);
      expect(food(w)).toBe(food(idle));
      const seen = (r.observed as V7Data[])[0];
      expect(seen).toMatchObject({
        id: `test-loose-${resource}`,
        kind: 'loose item',
        accessibility: 'within reach',
      });
      if (resource === 'berry') {
        expect(seen?.identity).toMatch(/your own eating records/);
        expect(seen?.safeEdibility).toMatch(/^not certified/);
        expect(seen?.acquisition).toMatch(
          /^not acquired; a separate pickup request would decide it: its contract is "1 \+ 0\.2 times transferred mass energy\."; its own live checks for 1 unit\(s\) pass now/,
        );
      } else {
        expect(seen?.identity).toMatch(/unknown material is not food/);
        expect(seen?.safeEdibility).toBe('not established');
        expect(seen?.acquisition).toBe(
          'not acquired: this examination transfers nothing',
        );
      }
    }
    // A fixed source is not a loose piece; inspect may look at it.
    refused(warm(), act('hand-trial', { target: 'wild-berry-1' }), 'not-loose');
    const look = ok(
      step(warm(), { rook: act('inspect', { target: 'wild-berry-1' }) }),
    );
    expect(report(look).result).toBe('observed-material');
    expect(one(look, 'hand-examination-completed').data).toMatchObject({
      sourceId: 'wild-berry-1',
      sourceRevision: 'foundation-forest@1',
    });
  });

  it('refuses a hand-trial without cost below body 7, when the next body update would fall below 7, below health 20 or energy 10.5, outdoors, or on a plant', () => {
    const cold = warm();
    vitals(cold).temperature = 6.9;
    refused(cold, act('hand-trial'), 'body-below-7');
    // The same body at 7.0 in colder air: the ordinary update would take it below 7.
    const chill = warm();
    vitals(chill).temperature = 7;
    if (!chill.config.development)
      throw new Error('Missing development configuration.');
    chill.config.development.climateOffset = -30;
    refused(chill, act('hand-trial'), 'predicted-below-7');
    const weak = warm();
    vitals(weak).health = 19.9;
    refused(weak, act('hand-trial'), 'health-below-20');
    const low = warm();
    vitals(low).energy = 10.4;
    refused(low, act('hand-trial'), 'energy-below-10.5');
    // Inspection at 10.4 is still allowed: it needs 10.2.
    ok(step(low, { rook: act('inspect') }));
    const out = warm();
    actor(out).position = { ...OUTSIDE };
    refused(out, act('hand-trial'), 'not-sheltered');
    const plant = warm();
    actor(plant).position = { x: 34.2, y: 8.75 };
    refused(
      plant,
      act('hand-trial', { x: 33.85, y: 8.75 }),
      'roots-or-structure',
    );
  });

  it('gives Rook at round 130 a free refusal of both modes: the trial below body 7, inspection in low light', () => {
    const w = rook130();
    const t = refused(w, act('hand-trial'), 'body-below-7');
    expect(codes(t)[0]).toBe('body-below-7');
    expect(codes(t)).toContain('low-light');
    const i = refused(w, act('inspect'), 'low-light');
    expect(codes(i)).toEqual(['low-light']);
  });

  it('resumes only an open step after fresh checks, never repeats paid work, cancels free, supersedes and ends at death', () => {
    refused(warm(), act('resume'), 'nothing-open');
    refused(TRIED, act('resume'), 'nothing-open');
    // An unpaid open trial on the unchanged patch: resume checks and performs it once.
    const sig = report(TRIED).signature as string;
    const w0 = opened(warm(), 'hand-trial', false, sig),
      idle = step(w0).world;
    const w = ok(step(w0, { rook: act('resume') }));
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(report(w).report).toBe('examination-test-open');
    refused(w, act('resume'), 'nothing-open');
    refused(w, act('hand-trial'), 'already-tried');
    // Resume revalidates the body and the patch.
    const cold = opened(warm(), 'hand-trial', false, sig);
    vitals(cold).temperature = 5;
    refused(cold, act('resume'), 'body-below-7');
    refused(
      opened(warm(), 'hand-trial', false, 'other'),
      act('resume'),
      'changed',
    );
    // A step already paid is closed without a new charge, a repeat or a report.
    const paid = opened(warm(), 'hand-trial', true, sig);
    const closed = ok(step(paid, { rook: act('resume') }));
    expect(vitals(closed)).toEqual(vitals(step(paid).world));
    expect(types(closed)).toEqual(['hand-examination-interrupted']);
    expect(one(closed, 'hand-examination-interrupted').data).toMatchObject({
      status: 'interrupted',
      paidEnergy: 0.5,
    });
    expect(one(closed, 'hand-examination-interrupted').data.cause).toMatch(
      /already committed; nothing is repeated or charged/,
    );
    expect(reports(closed)).toEqual([]);
    // Cancel is immediate and free and refunds nothing.
    const c = ok(
      step(opened(warm(), 'hand-trial', true, sig), { rook: act('cancel') }),
    );
    expect(vitals(c)).toEqual(
      vitals(step(opened(warm(), 'hand-trial', true, sig)).world),
    );
    expect(one(c, 'hand-examination-cancelled').data).toMatchObject({
      actionId: 'examination-test-open',
      status: 'cancelled',
      paidEnergy: 0.5,
    });
    const none = ok(step(warm(), { rook: act('cancel') }));
    expect(vitals(none)).toEqual(vitals(step(warm()).world));
    expect(one(none, 'hand-examination-cancelled').data.paidEnergy).toBe(0);
    // A new request supersedes an open step: it is interrupted, not refunded.
    const s = ok(
      step(opened(warm(), 'inspect', false), { rook: act('hand-trial') }),
    );
    expect(types(s)).toEqual([
      'hand-examination-interrupted',
      'hand-examination-started',
      'hand-examination-completed',
    ]);
    // Death ends an open step; completed reports stay.
    const dying = opened(v7Clone(TRIED), 'inspect', false);
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter(
      (e) => e.type === 'hand-examination-interrupted',
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({ cause: 'ended by death' });
    expect(reports(d)).toEqual(reports(TRIED));
  });

  it('emits its events with their metadata, no reward event, no edible icon or success visuals and no excluded word', () => {
    const w = TRIED,
      actionId = report(w).report;
    for (const e of mine(w)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'rook',
        actionId,
        mode: 'hand-trial',
        sourceId: 'cave-1',
        sourceRevision: 'foundation-forest@1',
        patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0.01 },
        startTick: w.tick,
        displacement: { measured: 0, unit: 'm' },
        examinedFootprint: { side: 0.1, area: 0.01 },
        safetyStatus: 'not established',
        transferStatus: 'none: nothing transferred',
        reward: 'none',
        visual: {
          component: 'hand-examination',
          patchHighlight: true,
          handMotion: true,
          disturbedGeometry: false,
          edibleIcon: false,
          animate: false,
        },
      });
      expect(Array.isArray(e.data.evidenceRefs)).toBe(true);
      expect(Array.isArray(e.data.reasonCodes)).toBe(true);
      expect(e.data.qualified).toBeUndefined();
    }
    expect(one(w, 'hand-examination-started').data.status).toBe('testing');
    const done = one(w, 'hand-examination-completed').data;
    expect(done).toMatchObject({
      status: 'completed-negative',
      endTick: w.tick,
      visual: { state: 'completed-negative' },
    });
    expect(Object.keys(done.measured as V7Data)).toContain('depthReached');
    expect(done.unknown).toEqual(
      expect.arrayContaining([
        'sharpness, irritation and pain are not represented: unknown, never presumed safe',
      ]),
    );
    const no = rook130();
    const r = step(no, { rook: act('hand-trial') }).world;
    expect(one(r, 'hand-examination-refused').data).toMatchObject({
      status: 'refused',
      visual: { patchHighlight: false, handMotion: false, edibleIcon: false },
    });
    // No reward, satisfaction, confirmation, trial or milestone event this round.
    const idle = step(warm()).world;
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
    const text = JSON.stringify(
      [w, r].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
