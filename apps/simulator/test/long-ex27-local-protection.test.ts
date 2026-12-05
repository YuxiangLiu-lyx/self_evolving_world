import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Actor,
  V7Data,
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

const id = 'bounded-local-thermal-protection';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'local-protection-assessed',
  'local-protection-quoted',
  'local-protection-acquired',
  'local-protection-step-completed',
  'local-protection-placement-validated',
  'local-protection-measured',
  'local-protection-paused',
  'local-protection-failed',
  'local-protection-cancelled',
  'local-protection-recovered',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 169 packages registered before development-26 (up to and
 * including capacity-checked-stationary-exertion@1). */
const EXISTING_DIGEST =
  'a487d4a7b58da08b4638f8d5349a196e4799d76baef805c9cab91ac60f275843';
/** The same map over the first 168, as asserted by capacity-checked-stationary-exertion@1. */
const CAPACITY_DIGEST =
  'c4b1fad474dd7d599bc6c4c332402314884ec7b704242fc734c896a3179aedc9';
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
  'bounded-measured-exertion@1',
  'inspect-plant-tissue@1',
  'audible-vocal-signal@1',
  'bounded-metabolic-rewarming@1',
  'bounded-reserve-heat-control@1',
  'bounded-stationary-exertion@1',
  'capacity-checked-stationary-exertion@1',
];
/** The dependencies Wren learned before round 150 (examine-material-by-hand@1 is not one). */
const LEARNED = [
  'prepare-insulating-material',
  'place-thermal-insulation',
  'assemble-weather-shelter',
];
/** Wren's archived round-150 place and vitals. */
const WREN_PLACE = { x: 33.5, y: 28.5 };
const ROUND150 = {
  health: 100,
  energy: 39.5,
  satiety: 57.8,
  temperature: 7.94865493,
};
/** Beside the bark source, with a body that leaves room for physical work. */
const BARK_PLACE = { x: 31.2, y: 24.2 };
const LIMITS = {
  maxRounds: 12,
  maxDistance: 3,
  maxEnergy: 8,
  minimumEnergy: 15,
};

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
type Round = ReturnType<typeof step>;
const actor = (w: V7World, who = 'wren'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World, tick: number): V7Event[] =>
  w.events.filter(
    (e) => e.actor === 'wren' && e.tick >= tick && MINE.has(e.type),
  );
const of = (w: V7World, tick: number, type: string): V7Event[] =>
  w.events.filter(
    (e) => e.actor === 'wren' && e.tick >= tick && e.type === type,
  );
const one = (w: V7World, tick: number, type: string): V7Event => {
  const e = of(w, tick, type)[0];
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.wren?.success, r.outcomes.wren?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const run = (w: V7World) =>
  (actor(w).extensionState[STATE] as V7Data | undefined)?.run as
    V7Data | null | undefined;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNING = (() => {
  const r = step(installed(), { wren: LEARN });
  expect(r.outcomes.wren?.success).toBe(true);
  return r.world;
})();
const lot = (
  idOf: string,
  resource: string,
  quantity: number,
  origin: string,
  p: V7Point,
): V7Stack => ({
  id: idOf,
  resource,
  quantity,
  quantityTenths: Math.round(quantity * 10),
  position: { ...p },
  owner: 'wren',
  origin,
  harvestedAt: 100,
});
/** A Wren-like person at round 150: eight whole branch lots, a 0.6 branch sample, roots and a plum
 * (test lots), the bark source remembered at tick 100, the three dependencies she learned. */
const WREN = (() => {
  const w = v7Clone(LEARNING);
  w.tick = 150;
  w.time = 525;
  const a = actor(w);
  a.position = { ...WREN_PLACE };
  Object.assign(a.vitals, ROUND150);
  a.mastered.push(...LEARNED);
  for (let i = 1; i <= 8; i++)
    w.stacks.push(
      lot(
        `lot-branch-${String(i)}`,
        'branch',
        1,
        'forest-branch-1',
        WREN_PLACE,
      ),
    );
  w.stacks.push(
    lot('lot-branch-sample', 'branch', 0.6, 'canopy-70', WREN_PLACE),
  );
  w.stacks.push(lot('lot-plum', 'plum', 1, 'forest-plum-0', WREN_PLACE));
  w.stacks.push(lot('lot-root', 'root', 1, 'commons-root-5-0', WREN_PLACE));
  const bark = w.objects.find((o) => o.id === 'forest-bark-0');
  if (!bark) throw new Error('Missing bark source.');
  a.memory.objects = [
    ...a.memory.objects.filter((m) => m.object.id !== bark.id),
    { object: v7Clone(bark), seenAt: 100 },
  ];
  return w;
})();
const wren = (
  vitals: Partial<V7Actor['vitals']> = {},
  place: V7Point = WREN_PLACE,
) => {
  const w = v7Clone(WREN);
  actor(w).position = { ...place };
  Object.assign(actor(w).vitals, vitals);
  return w;
};
/** Beside the bark source with 1.5 units of owned dry grass, body 9. */
const NEAR = (() => {
  const w = wren({ temperature: 9 }, BARK_PLACE);
  w.stacks.push(
    lot('lot-grass', 'dry-grass', 1.5, 'forest-dry-grass-2', BARK_PLACE),
  );
  return w;
})();

/** A refusal before any cost: the round passes as an idle one would. */
function refused(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  expect(r.outcomes.wren?.success).toBe(false);
  expect(r.outcomes.wren?.reason).toMatch(why);
  expect(r.outcomes.wren?.reason).toMatch(/Nothing was spent/);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world).extensionState[STATE]).toEqual(
    actor(idle).extensionState[STATE],
  );
  expect(mine(r.world, w.tick)).toEqual([]);
}
/** A free quote: one quoted event and an idle round otherwise. */
function quote(w: V7World, action: V7Action): V7Data {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  ok(r);
  expect(mine(r.world, w.tick).map((e) => e.type)).toEqual([
    'local-protection-quoted',
  ]);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  const e = one(r.world, w.tick, 'local-protection-quoted');
  expect(e.data).toMatchObject({ paidEnergy: 0, reward: 'none' });
  return e.data.quote as V7Data;
}

describe('bounded local thermal protection in ex27', () => {
  it('is registered as scoped[27] for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[27]).toBe(pkg);
    expect(scoped[26]?.id).toBe('capacity-checked-stationary-exertion');
    expect(scoped.slice(0, 27)).toEqual(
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
      'prepare-insulating-material@1',
      'examine-material-by-hand@1',
      'place-thermal-insulation@1',
      'assemble-weather-shelter@1',
      'forest.gather',
      'forest.pickup',
      'forestPhysiology',
      'navigate stays separate',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'LEAN_TO_COST and LEAN_TO_STAGES, pure added exports',
      'foodAssessmentTravel',
      'rewarmingPreview',
      'layersOn',
      'leanToExposure',
      'one hook gated on this revision',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.reuse?.description).toMatch(
      /no mastery is inherited or granted/,
    );
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded local thermal protection',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: { target: 'optional-exact-visible', item: 'optional-owned' },
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'local-protection-measured',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual([
      'assess',
      'acquire-step',
      'place-step',
      'measure',
      'recover',
      'resume',
      'cancel',
    ]);
    expect(props.step?.enum).toEqual([
      'inspect',
      'sample',
      'separate',
      'examine',
      'gather',
      'pickup',
      'layer',
      'structure',
      'enter',
      'remove',
      'dismantle',
    ]);
    expect(props.minimumEnergy).toEqual({
      type: 'number',
      minimum: 15,
      maximum: 40,
    });
    for (const k of [
      'maxRounds',
      'maxDistance',
      'maxEnergy',
      'site',
      'confirm',
    ])
      expect(props[k]).toBeDefined();
    expect(ability.costs).toMatch(/Study 1 round/);
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const e of p.events ?? []) expect(EVENTS).not.toContain(e);
    }
    for (const e of EVENTS) expect(e.startsWith('vocal-')).toBe(false);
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
    // Every package registered before development-26, by id@version, is byte-identical.
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[168]?.id).toBe('capacity-checked-stationary-exertion');
    expect(V7_PACKAGES[169]).toBe(pkg);
    // Later developments register after it; the earlier 170 stay fixed.
    expect(V7_PACKAGES.length).toBeGreaterThanOrEqual(170);
    expect(digest(169)).toBe(EXISTING_DIGEST);
    expect(digest(168)).toBe(CAPACITY_DIGEST);
  });

  it('is learned in one round, cannot be used before it and grants no dependency', () => {
    const before = step(installed(), { wren: act('assess') });
    expect(before.outcomes.wren?.success).toBe(false);
    expect(mine(before.world, 0)).toEqual([]);
    const a = actor(LEARNING);
    expect(a.mastered).toContain(id);
    expect(a.learning).toBeNull();
    for (const d of [...LEARNED, 'examine-material-by-hand'])
      expect(a.mastered).not.toContain(d);
  });

  it("reports Wren's round-150 options from her accessible facts and the handlers' own costs, for 0.2 energy and no material", () => {
    const w = wren(),
      r = step(w, { wren: act('assess') }),
      idle = step(w).world;
    ok(r);
    expect(mine(r.world, w.tick).map((e) => e.type)).toEqual([
      'local-protection-assessed',
    ]);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(r.world.stacks).toEqual(idle.stacks);
    expect(r.world.objects).toEqual(idle.objects);
    const e = one(r.world, w.tick, 'local-protection-assessed'),
      report = e.data.report as V7Data,
      verified = report.verified as V7Data,
      owned = verified.owned as V7Data[];
    expect(e.data).toMatchObject({
      paidEnergy: 0.2,
      reward: 'none',
      outcome: 'none executable',
    });
    // Exact owned lots only; no fabricated identity.
    expect(owned.map((x) => x.item).sort()).toEqual(
      w.stacks
        .filter((s) => s.owner === 'wren')
        .map((s) => s.id)
        .sort(),
    );
    expect(owned.find((x) => x.item === 'lot-plum')?.use).toMatch(/food/);
    expect(owned.find((x) => x.item === 'lot-branch-sample')?.use).toMatch(
      /not a whole member/,
    );
    // Perceived now versus dated leads; nothing outside sight or memory.
    const perceived = verified.perceived as V7Data[];
    const resin = perceived.find((x) => x.id === 'forest-resin-0');
    expect(resin).toMatchObject({ kind: 'tree', inReach: true });
    expect(resin?.observedTick).toBe(r.world.tick);
    expect(perceived.find((x) => x.id === 'canopy-22')).toBeDefined();
    const leads = report.leads as V7Data[];
    expect(leads.find((x) => x.id === 'forest-bark-0')).toMatchObject({
      resource: 'bark',
      rememberedStock: 11,
      seenAt: 100,
      status: expect.stringMatching(/dated lead/) as unknown,
    });
    expect(perceived.find((x) => x.id === 'forest-bark-0')).toBeUndefined();
    const text = JSON.stringify(report);
    expect(text).not.toMatch(/forest-dry-grass|forest-moss/);
    // Options with the handlers' own costs and their failed checks.
    const options = report.options as V7Data[];
    const layer = options.find((o) => o.option === 'loose-layer'),
      leanTo = options.find((o) => o.option === 'lean-to');
    expect(layer).toMatchObject({
      revision: 'place-thermal-insulation@1',
      learned: true,
      executable: false,
      cost: 'unknown: no qualifying fibre to price',
    });
    expect((layer?.failedChecks as string[]).join(' ')).toMatch(
      /no owned dry-grass or moss lot/,
    );
    expect(leanTo).toMatchObject({
      revision: 'assemble-weather-shelter@1',
      learned: true,
      studyRounds: 0,
      executable: false,
      materials: { wholeMembers: 8, barkUnits: 0, barkNeeded: 5.2 },
      cost: { workRounds: 12, energy: 23, enterEnergy: 0.5, learningRounds: 0 },
    });
    expect(leanTo?.failedChecks).toEqual(
      expect.arrayContaining([
        '8 whole members of the 9 needed (1 ridge, 8 ribs); a partial branch is not a member',
        '0 bark cover units of 5.2',
      ]),
    );
    const support = (leanTo?.supports as V7Data[])[0];
    expect(support).toMatchObject({ support: 'forest-resin-0', inReach: true });
    expect(support?.handlerResponse).toMatch(/Measured shortfall/);
    expect(report.unresolved).toMatchObject({
      'bark-loose-cover': expect.arrayContaining([
        expect.stringMatching(/accepts only owned dry-grass or moss/),
      ]) as unknown,
      'low-ground-refuge': expect.any(Array) as unknown,
    });
    const f = report.forecast as V7Data;
    expect(f.label).toMatch(/modelled, not a guarantee/);
    expect(f.bodies).toHaveLength(24);
    expect((f.bodies as number[])[0]).toBeLessThan(ROUND150.temperature);
    expect(report.energyAboveFloor).toBeCloseTo(24.3, 8);
    expect(report.next).toMatch(
      /forest-bark-0.*a lead, not an available solution/,
    );
    expect(report.warning).toMatch(/no option here guarantees staying above 7/);
    expect(report.binding).toEqual(
      expect.arrayContaining(['lean-to: 0 bark cover units of 5.2']),
    );
    const all = `${e.description} ${JSON.stringify(e.data)}`;
    expect(all).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(all).not.toMatch(EXTRA_EXCLUDED);
    expect(all).not.toMatch(MENTION);
  });

  it('refuses assess before any cost at the floor or below health 20', () => {
    refused(wren({ energy: 15.1 }), act('assess'), /at least 15 energy kept/);
    refused(wren({ health: 19 }), act('assess'), /health at least 20/);
  });

  it("quotes a step for free and requires each dependency's own learning, a resolved contract and a fair test input", () => {
    const exam = quote(
      wren(),
      act('acquire-step', { step: 'examine', target: 'lot-branch-sample' }),
    );
    expect(exam.executable).toBe(false);
    expect((exam.failedChecks as string[]).join(' ')).toMatch(
      /examine-material-by-hand is not one of your abilities: learn it first/,
    );
    refused(
      wren(),
      act('acquire-step', {
        step: 'examine',
        target: 'lot-branch-sample',
        confirm: true,
        ...LIMITS,
      }),
      /learn it first/,
    );
    refused(
      wren(),
      act('acquire-step', {
        step: 'sample',
        target: 'lot-plum',
        quantity: 0.1,
        confirm: true,
        ...LIMITS,
      }),
      /lot-plum is food/,
    );
    refused(
      wren(),
      act('acquire-step', {
        step: 'separate',
        target: 'lot-branch-1',
        quantity: 0.1,
        confirm: true,
        ...LIMITS,
      }),
      /whole structural branch/,
    );
    // Separation of wood fails in its own handler before any work: no fibre is made.
    const wood = quote(
      wren(),
      act('acquire-step', {
        step: 'separate',
        target: 'lot-branch-sample',
        quantity: 0.1,
        ...LIMITS,
      }),
    );
    expect((wood.failedChecks as string[]).join(' ')).toMatch(
      /prepare-insulating-material@1: No bare-hand separation/,
    );
    // A contract that cannot be resolved makes the step unavailable, never free.
    const w = wren();
    w.abilities = w.abilities.filter(
      (a) => a.id !== 'prepare-insulating-material',
    );
    const missing = quote(
      w,
      act('acquire-step', { step: 'inspect', target: 'lot-branch-sample' }),
    );
    expect(missing.debit).toBeNull();
    expect((missing.failedChecks as string[]).join(' ')).toMatch(
      /unresolved contract: prepare-insulating-material is not registered/,
    );
  });

  it('acquires through the foundation gather handler at its own cost after a quote, within the ceilings', () => {
    const q = quote(
      NEAR,
      act('acquire-step', {
        step: 'gather',
        target: 'forest-bark-0',
        quantity: 1,
      }),
    );
    expect(q).toMatchObject({
      debit: 2,
      duration: '1 round',
      dependency: { revision: 'foundation-forest@1', handler: 'forest.gather' },
    });
    expect((q.failedChecks as string[]).join(' ')).toMatch(
      /explicit maxRounds, maxDistance, maxEnergy and minimumEnergy/,
    );
    const go = act('acquire-step', {
      step: 'gather',
      target: 'forest-bark-0',
      quantity: 1,
      confirm: true,
      ...LIMITS,
    });
    const r = step(NEAR, { wren: go }),
      idle = step(NEAR).world;
    ok(r);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 2,
      8,
    );
    expect(of(r.world, NEAR.tick, 'gathered')).toHaveLength(1);
    const e = one(r.world, NEAR.tick, 'local-protection-acquired');
    expect(e.data).toMatchObject({
      dependency: 'foundation-forest@1',
      outcome: 'transferred',
      paidEnergy: 2,
      cumulative: { paidRounds: 1, energy: 2, distance: 0 },
    });
    const got = (e.data.transferred as V7Data[])[0];
    expect(got).toMatchObject({
      resource: 'bark',
      quantity: 1,
      origin: 'forest-bark-0',
    });
    expect(
      r.world.stacks.find((s) => s.id === got?.item && s.owner === 'wren'),
    ).toBeDefined();
    expect(run(r.world)).toMatchObject({
      status: 'paused',
      energy: 2,
      rounds: 1,
    });
    // Ceilings, floor and body checks refuse before any cost.
    refused(
      NEAR,
      act('acquire-step', { ...go.args, maxEnergy: 1 }),
      /beyond maxEnergy 1/,
    );
  });

  it('refuses physical work below body 7, with a predicted crossing, below health 20 or under the floor', () => {
    const go = act('acquire-step', {
      step: 'gather',
      target: 'forest-bark-0',
      quantity: 1,
      confirm: true,
      ...LIMITS,
    });
    const at = (vitals: Partial<V7Actor['vitals']>) => {
      const w = v7Clone(NEAR);
      Object.assign(actor(w).vitals, vitals);
      return w;
    };
    refused(at({ temperature: 6.9 }), go, /body at least 7 for physical work/);
    refused(
      at({ temperature: 7.01 }),
      go,
      /next ordinary update predicted at 7/,
    );
    refused(at({ health: 19 }), go, /health at least 20/);
    refused(
      at({ energy: 16.5 }),
      go,
      /at least 15 energy kept after the 2 debit/,
    );
  });

  it('places only through the insulation handler, pauses between paid rounds and resumes without repeating paid work', () => {
    const bad = quote(
      NEAR,
      act('place-step', {
        step: 'layer',
        item: 'lot-branch-sample',
        quantity: 0.6,
        placement: 'cover',
        ...LIMITS,
      }),
    );
    expect((bad.failedChecks as string[]).join(' ')).toMatch(
      /place-thermal-insulation@1: Not usable/,
    );
    const place = act('place-step', {
      step: 'layer',
      item: 'lot-grass',
      quantity: 1.5,
      placement: 'cover',
      ...LIMITS,
    });
    const q = quote(NEAR, place);
    expect(q).toMatchObject({ debit: 1, executable: true });
    const r1 = step(NEAR, {
        wren: { ...place, args: { ...place.args, confirm: true } },
      }),
      idle = step(NEAR).world;
    const w1 = ok(r1);
    expect(actor(w1).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 1,
      8,
    );
    expect(mine(w1, NEAR.tick).map((e) => e.type)).toEqual([
      'local-protection-step-completed',
      'local-protection-placement-validated',
      'local-protection-paused',
    ]);
    expect(
      of(w1, NEAR.tick, 'place-thermal-insulation-transferred'),
    ).toHaveLength(1);
    const v = one(w1, NEAR.tick, 'local-protection-placement-validated');
    expect((v.data.visual as V7Data).active).toBe(true);
    const processId = one(w1, NEAR.tick, 'local-protection-paused').data
      .processId;
    expect(typeof processId).toBe('string');
    expect(run(w1)).toMatchObject({ energy: 1, rounds: 1 });
    expect((run(w1)?.reservations as string[]).length).toBe(1);
    const rq = quote(w1, act('resume'));
    expect(rq).toMatchObject({ debit: 0.5, executable: true });
    const r2 = step(w1, { wren: act('resume', { confirm: true }) }),
      idle2 = step(w1).world;
    const w2 = ok(r2);
    expect(actor(w2).vitals.energy).toBeCloseTo(
      actor(idle2).vitals.energy - 0.5,
      8,
    );
    expect(of(w2, w1.tick, 'place-thermal-insulation-completed')).toHaveLength(
      1,
    );
    expect(run(w2)).toMatchObject({ energy: 1.5, rounds: 2, reservations: [] });
    // The paid work is done: nothing is repeated.
    refused(w2, act('resume', { confirm: true }), /No open dependency process/);
  });

  it('inspects and contact-tests material through prepare-insulating-material@1 at its own costs, with its light check', () => {
    const inspect = act('acquire-step', {
      step: 'inspect',
      target: 'lot-grass',
      confirm: true,
      ...LIMITS,
    });
    // At round 150 it is dark there: the dependency's own light check refuses before any cost.
    refused(NEAR, inspect, /low-light line/);
    const day = v7Clone(NEAR);
    day.time = 500;
    const r1 = step(day, { wren: inspect }),
      idle1 = step(day).world;
    const w1 = ok(r1);
    expect(actor(w1).vitals.energy).toBeCloseTo(
      actor(idle1).vitals.energy - 0.2,
      8,
    );
    expect(of(w1, day.tick, 'insulating-material-inspected')).toHaveLength(1);
    expect(
      one(w1, day.tick, 'local-protection-step-completed').data,
    ).toMatchObject({
      dependency: 'prepare-insulating-material@1',
      paidEnergy: 0.2,
    });
    const contact = act('acquire-step', {
      step: 'sample',
      target: 'lot-grass',
      quantity: 0,
      confirm: true,
    });
    const r2 = step(w1, { wren: contact }),
      idle2 = step(w1).world;
    const w2 = ok(r2);
    expect(actor(w2).vitals.energy).toBeCloseTo(
      actor(idle2).vitals.energy - 0.5,
      8,
    );
    expect(of(w2, w1.tick, 'insulating-material-contact')).toHaveLength(1);
    expect(w2.stacks.find((s) => s.id === 'lot-grass')?.quantity).toBe(1.5);
    expect(run(w2)).toMatchObject({ energy: 0.7, rounds: 2 });
  });

  it('recovers through the insulation handler at its own cost, returning only what it returns', () => {
    const place = act('place-step', {
      step: 'layer',
      item: 'lot-grass',
      quantity: 1,
      placement: 'cover',
      confirm: true,
      ...LIMITS,
    });
    const w1 = ok(step(NEAR, { wren: place }));
    const layer = w1.objects.find((o) => o.kind === 'loose-thermal-layer');
    if (!layer) throw new Error('Missing layer.');
    const r = step(w1, {
        wren: act('recover', {
          step: 'remove',
          target: layer.id,
          quantity: 0.5,
          confirm: true,
        }),
      }),
      idle = step(w1).world;
    const w2 = ok(r);
    expect(actor(w2).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.5,
      8,
    );
    expect(of(w2, w1.tick, 'place-thermal-insulation-removed')).toHaveLength(1);
    expect(one(w2, w1.tick, 'local-protection-recovered').data).toMatchObject({
      dependency: 'place-thermal-insulation@1',
      outcome: 'recovered',
      paidEnergy: 0.5,
    });
    const back = w2.stacks.filter(
      (s) => s.owner === 'wren' && s.resource === 'dry-grass' && !s.reservedFor,
    );
    expect(back.reduce((n, s) => n + s.quantity, 0)).toBeCloseTo(1, 8);
  });

  it("measures already-active protection once, from the handler's same-round record, without double credit", () => {
    refused(NEAR, act('measure'), /active represented protection on you/);
    const place = act('place-step', {
      step: 'layer',
      item: 'lot-grass',
      quantity: 1,
      placement: 'cover',
      confirm: true,
      ...LIMITS,
    });
    const w1 = ok(step(NEAR, { wren: place }));
    const r = step(w1, { wren: act('measure') }),
      idle = step(w1).world;
    const w2 = ok(r);
    expect(actor(w2).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    // The layer acts identically with or without the measurement: no extra shielding.
    expect(actor(w2).vitals.temperature).toBe(actor(idle).vitals.temperature);
    const own = of(w2, w1.tick, 'place-thermal-insulation-measured');
    expect(own).toHaveLength(1);
    const e = one(w2, w1.tick, 'local-protection-measured'),
      m = (own[0]?.data.measurement ?? {}) as V7Data,
      c = (e.data.components as V7Data[])[0];
    expect(e.data.components).toHaveLength(1);
    expect(c).toMatchObject({
      source: 'place-thermal-insulation@1',
      withProtection: m.body,
      withoutProtection: m.withoutLayers,
      avoided: m.modelledDifference,
    });
    expect(e.data).toMatchObject({
      after: actor(w2).vitals.temperature,
      healthAfter: actor(w2).vitals.health,
      paidEnergy: 0.2,
      reward: 'none',
      outcome: 'measured',
    });
    expect(e.data.counterfactual).toMatch(/modelled.*never summed/);
    expect(e.description).toMatch(/reduced cooling is not warming/);
  });

  it("cancels once, releasing the set-aside part by the dependency's own rule, with no refund", () => {
    const place = act('place-step', {
      step: 'layer',
      item: 'lot-grass',
      quantity: 1.5,
      placement: 'cover',
      confirm: true,
      ...LIMITS,
    });
    const w1 = ok(step(NEAR, { wren: place }));
    const r = step(w1, { wren: act('cancel') }),
      idle = step(w1).world;
    const w2 = ok(r);
    expect(actor(w2).vitals.energy).toBe(actor(idle).vitals.energy);
    expect(
      of(w2, w1.tick, 'place-thermal-insulation-interrupted'),
    ).toHaveLength(1);
    const e = one(w2, w1.tick, 'local-protection-cancelled');
    expect(e.data).toMatchObject({ status: 'cancelled', refund: 0, energy: 1 });
    const back = w2.stacks.filter(
      (s) => s.owner === 'wren' && s.resource === 'dry-grass' && !s.reservedFor,
    );
    expect(back.reduce((n, s) => n + s.quantity, 0)).toBeCloseTo(0.5, 8);
    expect(run(w2)).toBeNull();
    // The layer placed before stays; a second cancel finds nothing.
    expect(w2.objects.some((o) => o.kind === 'loose-thermal-layer')).toBe(true);
    refused(w2, act('cancel'), /No open run of yours to cancel/);
  });

  it('ends the run at death without touching dependency material, which keeps its own death rule', () => {
    const place = act('place-step', {
      step: 'layer',
      item: 'lot-grass',
      quantity: 1.5,
      placement: 'cover',
      confirm: true,
      ...LIMITS,
    });
    const w = v7Clone(ok(step(NEAR, { wren: place })));
    const reserved = w.stacks
      .filter((s) => s.reservedFor)
      .map((s) => ({ ...s }));
    pkgOf().onDeath?.(w, actor(w));
    const e = one(w, NEAR.tick, 'local-protection-cancelled');
    expect(e.data).toMatchObject({
      outcome: 'ended by death',
      released: [],
      status: 'ended',
    });
    expect(run(w)).toBeNull();
    expect(w.stacks.filter((s) => s.reservedFor)).toEqual(reserved);
    // A second call finds no run and adds nothing.
    const n = w.events.length;
    pkgOf().onDeath?.(w, actor(w));
    expect(w.events.length).toBe(n);
  });

  it('emits only its declared events with complete metadata, no reward and no excluded word', () => {
    const go = act('acquire-step', {
      step: 'gather',
      target: 'forest-bark-0',
      quantity: 1,
      confirm: true,
      ...LIMITS,
    });
    const events: V7Event[] = [];
    let w = NEAR;
    for (const action of [act('assess'), go, act('cancel')]) {
      const tick = w.tick;
      w = ok(step(w, { wren: action }));
      events.push(...mine(w, tick));
    }
    expect(events.map((e) => e.type)).toEqual([
      'local-protection-assessed',
      'local-protection-acquired',
      'local-protection-cancelled',
    ]);
    for (const e of events) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        actor: 'wren',
        reward: 'none',
      });
      expect(typeof e.data.tick).toBe('number');
      expect(e.data.site).toBeDefined();
      expect((e.data.visual as V7Data).component).toBe(
        'thermal-protection-plan',
      );
      const text = `${e.description} ${JSON.stringify(e.data)}`;
      expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
      expect(text).not.toMatch(EXTRA_EXCLUDED);
      expect(text).not.toMatch(MENTION);
    }
    // Plan markers and assessments never display active protection.
    expect((events[0]?.data.visual as V7Data).active).toBe(false);
    // No experience rule of its own: only the framework's generic practice rule names it, and its
    // evidence event never carries the qualified flag that rule needs.
    expect(pkgOf().satisfaction).toEqual([]);
    expect(
      w.satisfaction.filter((s) => s.interface === id).map((s) => s.id),
    ).toEqual([`practice:${id}`]);
    for (const e of events) expect(e.data.qualified).toBeUndefined();
    expect(
      w.events.filter(
        (e) => e.type === 'practice-confirmed' && e.data.ability === id,
      ),
    ).toEqual([]);
  });
});
