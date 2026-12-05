import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestClimate,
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
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'bounded-stationary-exertion';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const WORKLOAD = 'higher-output-in-place';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const REST: V7Action = { interface: 'rest', args: {} };
const EVENTS = [
  'stationary-workload-assessed',
  'stationary-effort-unavailable',
  'stationary-rest-round',
  'stationary-rest-measured',
  'stationary-cycle-evaluated',
  'stationary-exertion-stopped',
  'stationary-exertion-refused',
];
const MINE = new Set(EVENTS);
/** Events of the workloads and conversions this operation must never run. */
const NEVER = [
  'exertion-start',
  'exertion-measurement',
  'controlled-exertion-started',
  'controlled-exertion-measured',
  'rewarming-effort-step',
  'warming-started',
];
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 166 packages registered before development-24 (up to and
 * including bounded-metabolic-rewarming@1). */
const EXISTING_DIGEST =
  '125c15e823ad58048851b4994307ef5c9ebbf1bb8e2dd3ea52e48cade0e0f3bf';
/** The same map over the first 165, as asserted by bounded-metabolic-rewarming@1. */
const REWARMING_DIGEST =
  '61ea3e7dc95c1e14227fc082030604919b497334736b8036a2d1003cda2a915e';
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
];
/** Ivo's archived round-147 place and vitals; Wren about 0.56 m away; a clear place nearby. */
const ARCHIVED_PLACE = { x: 32.94452122, y: 28.41316227 };
const WREN_PLACE = { x: 33.5, y: 28.5 };
const CLEAR_PLACE = { x: 32.8, y: 29.2 };
const ROUND147 = {
  health: 100,
  energy: 33.99579092,
  satiety: 65.3,
  temperature: 8.23478126,
};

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
const actor = (w: V7World, who = 'ivo'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'ivo') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'ivo' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.ivo?.success, r.outcomes.ivo?.reason).toBe(true);
  expect(r.outcomes.ivo?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const record = (w: V7World) => actor(w).extensionState[STATE] as V7Data;
const steps = (w: V7World) => record(w).steps as V7Data[];
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNING = (() => {
  const r = step(installed(), { ivo: LEARN });
  expect(r.outcomes.ivo?.success).toBe(true);
  return r.world;
})();
const STUDIED = (() => {
  const r = step(LEARNING, { ivo: LEARN });
  expect(r.outcomes.ivo?.success).toBe(true);
  return r.world;
})();
/** Ivo as at round 147 at a clear place near his archived one, Wren at hers, everyone else far;
 * the clock set to round 147's (time 522), so the next round has round 148's cold air. */
const IVO = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 147;
  w.time = 522;
  place(w, CLEAR_PLACE);
  Object.assign(actor(w).vitals, ROUND147);
  place(w, WREN_PLACE, 'wren');
  return w;
})();
const ivo147 = (vitals: Partial<V7Actor['vitals']> = {}) => {
  const w = v7Clone(IVO);
  Object.assign(actor(w).vitals, vitals);
  return w;
};

/** A request that spends nothing and leaves the world as an idle round would, apart from its own
 * event. */
function free(w: V7World, action: V7Action, type: string, why: RegExp) {
  const r = step(w, { ivo: action }),
    idle = step(w).world;
  ok(r);
  expect(types(r.world)).toEqual([type]);
  const e = one(r.world, type);
  expect(e.description).toMatch(why);
  expect(e.data).toMatchObject({ paidEnergy: 0, reward: 'none' });
  expect((e.data.visual as V7Data).animate).toBe(false);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).extensionState[STATE]).toEqual(
    actor(idle).extensionState[STATE],
  );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(
    r.world.events.filter((e) => [...NEVER, 'rested'].includes(e.type)),
  ).toEqual([]);
  return e;
}

describe('bounded stationary exertion in ex27', () => {
  it('is registered as scoped[25] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[25]).toBe(pkg);
    expect(scoped[23]?.id).toBe('bounded-metabolic-rewarming');
    expect(scoped.slice(0, 24)).toEqual(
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
      'controlled-exertion@1',
      'exertionHeat',
      'bounded-measured-exertion@1',
      'boundedCapacity',
      'boundedClass',
      'bounded-metabolic-rewarming@1',
      'rewarmingEvaluation',
      'reserve-thermoregulation@1',
      'forest.rest',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'room',
      'boundedCapacity',
      'rewarmingPreview',
      'rewarmingEvaluation',
      'thermoRecord',
      'FOREST_BASE forest.rest',
      'v7Spend',
      'forestEvent',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.reuse?.description).toMatch(/nothing is copied/);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded stationary exertion',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'stationary-rest-measured',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual([
      'assess',
      'trial',
      'recover',
      'evaluate',
      'stop',
    ]);
    // One named candidate only: no stepping workload is relabelled, 3.5 is never offered.
    expect(props.workload?.enum).toEqual([WORKLOAD]);
    expect(props.energy).toEqual({ type: 'number', minimum: 0, maximum: 3 });
    expect(props.floor).toEqual({ type: 'number', minimum: 15, maximum: 40 });
    expect(props.target).toBeUndefined();
    expect(JSON.stringify(props)).not.toMatch(/stepping|limbs|shiver/i);
    expect(ability.costs).toMatch(/trial .*unavailable/);
    expect(ability.costs).toMatch(/not relabelled; 3\.5 is never offered/);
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
    // Every package registered before development-24, by id@version, is byte-identical.
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[165]?.id).toBe('bounded-metabolic-rewarming');
    expect(V7_PACKAGES[167]).toBe(pkg);
    expect(digest(166)).toBe(EXISTING_DIGEST);
    expect(digest(165)).toBe(REWARMING_DIGEST);
  });

  it('is learned in two rounds and cannot be used before it', () => {
    const before = step(installed(), { ivo: act('assess') });
    expect(before.outcomes.ivo?.success).toBe(false);
    expect(types(before.world)).toEqual([]);
    expect(actor(LEARNING).learning).toMatchObject({
      ability: id,
      remaining: 1,
    });
    expect(actor(LEARNING).mastered).not.toContain(id);
    expect(actor(STUDIED).learning).toBeNull();
    expect(actor(STUDIED).mastered).toContain(id);
    expect(actor(STUDIED, 'wren').mastered).not.toContain(id);
  });

  it('assesses for 0.2 energy with fresh readings, actual clearance, the next ordinary update and the capacity result, and refuses below 15.2 energy or health 20 for free', () => {
    const w = ivo147();
    const r = step(w, { ivo: act('assess') }),
      idle = step(w).world;
    ok(r);
    expect(types(r.world)).toEqual(['stationary-workload-assessed']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(r.world).vitals.temperature).toBe(
      actor(idle).vitals.temperature,
    );
    expect(actor(r.world).position).toEqual(CLEAR_PLACE);
    const e = one(r.world, 'stationary-workload-assessed');
    const air = forestClimate(r.world, CLEAR_PLACE).temperature;
    expect(e.data).toMatchObject({
      mode: 'assess',
      paidEnergy: 0.2,
      body: ROUND147.temperature,
      satiety: ROUND147.satiety,
      air,
      indoor: false,
      trialAvailable: false,
      validatedCapacity: null,
      clearance: {
        stepping: { margin: 0.3, result: 'clear now' },
        limbs: { margin: 0.15, result: 'clear now' },
        larger: 'none defined: no larger movement is validated',
      },
      recovery: { handler: 'forest.rest', revision: 'foundation-forest@1' },
    });
    expect(air).toBeLessThan(5);
    // The preview of this round without effort is the ordinary update that happened.
    expect((e.data.preview as V7Data).ordinary).toBe(
      actor(idle).vitals.temperature,
    );
    // At this place only the capacity fails.
    expect(e.data.failedChecks).toEqual([
      expect.stringMatching(/^a validated capacity rule: unresolved/),
    ]);
    expect(e.description).toMatch(
      /unavailable, capacity unresolved.*3-energy round stays unresolved and 3\.5 disabled/,
    );
    expect((e.data.visual as V7Data).state).toBe('unavailable');
    // An assessment writes no record, memory or confirmed information.
    expect(actor(r.world).extensionState[STATE]).toBeUndefined();
    expect(actor(r.world).memory.knowledge).toEqual(
      actor(idle).memory.knowledge,
    );
    expect(
      r.world.events.filter((e) =>
        ['information-confirmed', 'rested', ...NEVER].includes(e.type),
      ),
    ).toEqual([]);
    // 15.2 is enough (15 kept); 15.19 and health 19 are refused before cost.
    const edge = step(ivo147({ energy: 15.2 }), { ivo: act('assess') });
    expect(types(ok(edge))).toEqual(['stationary-workload-assessed']);
    expect(actor(edge.world).vitals.energy).toBeCloseTo(15, 8);
    free(
      ivo147({ energy: 15.19 }),
      act('assess'),
      'stationary-exertion-refused',
      /at least 15\.2 energy/,
    );
    free(
      ivo147({ health: 19 }),
      act('assess'),
      'stationary-exertion-refused',
      /health at least 20/,
    );
  });

  it('reports the capacity as unresolved from what the world represents: navigate 1.6 unloaded, a carried-mass cost with no ceiling, no fatigue, effort duration or geometry', () => {
    const e = one(
      ok(step(ivo147(), { ivo: act('assess') })),
      'stationary-workload-assessed',
    );
    const capacity = e.data.capacity as V7Data;
    expect(capacity).toMatchObject({
      workload: WORKLOAD,
      available: false,
      validated: false,
      limit: null,
      status: 'unresolved',
      debitAt3: 'unresolved',
      debitAt35: 'disabled',
      fatigueAndRecovery: 'not represented',
      conditionalHeat: { heatPerEnergy: 0.11666667, at3: 0.35 },
    });
    expect(capacity.missing).toMatch(
      /work-capacity rule.*above 1\.6 energy a round.*geometry and clearance.*effort-duration limit.*fatigue and recovery state/,
    );
    const represented = capacity.represented as V7Data;
    // bounded-measured-exertion@1's moderate stepping bound, read and not raised.
    expect(represented.unloadedLocomotionRound).toBe(1.6);
    expect(represented.locomotionRule).toMatch(/not relabelled or raised/);
    expect(represented.carriedMass).toMatch(
      /1 \+ 0\.15 x 1\.2 .*no carrying limit.*not a body ceiling/,
    );
    expect(represented.limbOnly).toMatch(/no expenditure rate for limb/);
    expect(represented.bodyUpdate).toMatch(/no fatigue/);
    expect(represented.sourceOnly).toMatch(
      /active-warming@1.*not installed here/,
    );
    expect(capacity.geometry).toMatch(/not validated/);
    expect(capacity.effortDuration).toMatch(/not validated/);
    expect((capacity.conditionalHeat as V7Data).label).toMatch(
      /not observed and not offered/,
    );
  });

  it('refuses every trial for free with its checks: no debit, no heat, no movement and no stepping run under another name', () => {
    const w = ivo147();
    const e = free(
      w,
      act('trial', { workload: WORKLOAD, energy: 3, floor: 15 }),
      'stationary-effort-unavailable',
      /Higher-output effort unavailable: a validated capacity rule: unresolved/,
    );
    expect(e.data).toMatchObject({
      mode: 'trial',
      requested: { energy: 3, floor: 15, goal: null },
      debit: 0,
      grossHeat: 0,
      reserveHeat: 0,
      comparator: null,
      netChange: null,
      healthChange: 0,
      completion: 'not started',
      stopReason: 'the capacity is unresolved',
      capacity: { available: false, limit: null },
      visual: { state: 'unavailable', heatShown: false, motion: 'none' },
    });
    // The fresh checks are still listed: crowding, a low floor margin, cold and an injury.
    const crowded = place(ivo147({ health: 90, temperature: 6.9 }), {
      ...ARCHIVED_PLACE,
    });
    const c = free(
      crowded,
      act('trial', { floor: 34 }),
      'stationary-effort-unavailable',
      /unresolved/,
    );
    const failed = (c.data.failedChecks as string[]).join(' | ');
    expect(failed).toMatch(/no existing injury \(health 90\)/);
    expect(failed).toMatch(/body at least 7 and below 34/);
    expect(failed).toMatch(/energy above the 34 kept/);
    expect(failed).toMatch(/clearance of at least 0\.3 m: Wren is within/);
    const g = free(
      w,
      act('trial', { goal: 8 }),
      'stationary-effort-unavailable',
      /a goal above your body now/,
    );
    expect((g.data.requested as V7Data).goal).toBe(8);
    // Another workload name, 3.5 energy, a floor below 15 or another duration fail before cost.
    for (const args of [
      { workload: 'moderate-stepping' },
      { workload: 'gentle-stepping' },
      { energy: 3.5 },
      { floor: 10 },
      { duration: 2 },
    ]) {
      const r = step(w, { ivo: act('trial', args) }),
        idle = step(w).world;
      expect(r.outcomes.ivo?.success).toBe(false);
      expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
      expect(r.world.events.filter((e) => NEVER.includes(e.type))).toEqual([]);
    }
    const named = step(w, {
      ivo: act('trial', { workload: 'moderate-stepping' }),
    });
    // The declared schema rejects any other workload before the handler runs.
    expect(named.outcomes.ivo?.reason).toMatch(
      /workload is outside the declared choices/,
    );
  });

  it('recovers through the real rest once: the same vitals as rest itself, with credit, cooling and hunger recorded after the body update', () => {
    const w = ivo147();
    const r = step(w, { ivo: act('recover') }),
      plain = step(w, { ivo: REST }).world;
    ok(r);
    expect(actor(r.world).vitals).toEqual(actor(plain).vitals);
    expect(
      r.world.events.filter((e) => e.type === 'rested' && e.actor === 'ivo'),
    ).toHaveLength(1);
    expect(types(r.world)).toEqual([
      'stationary-rest-round',
      'stationary-rest-measured',
    ]);
    const s = steps(r.world).at(-1) as V7Data;
    expect(s).toMatchObject({
      kind: 'recovery',
      debit: 0,
      heat: 0,
      references: {
        operation: 'rest',
        handler: 'forest.rest',
        revision: 'foundation-forest@1',
        controller: REVISION,
      },
      pre: { body: ROUND147.temperature, energy: ROUND147.energy },
      post: { body: actor(plain).vitals.temperature },
      classification: 'cooling',
      healthChange: 0,
    });
    expect(Number(s.credit)).toBeGreaterThan(0);
    expect(Number(s.credit)).toBeCloseTo(
      actor(plain).vitals.energy - ROUND147.energy,
      8,
    );
    expect(Number(s.netChange)).toBeLessThan(-0.1);
    expect((s.contributions as V7Data).hunger).toBe(-0.9);
    expect(record(r.world)).toMatchObject({
      status: 'paused',
      rounds: 1,
      pending: null,
      settledTick: 148,
      workload: WORKLOAD,
    });
    const m = one(r.world, 'stationary-rest-measured');
    expect(m.data).toMatchObject({
      grossHeat: 0,
      comparator: s.ordinary,
      completion: 'measured',
      visual: { state: 'recovery-measured', heatShown: false },
    });
    const rec = one(r.world, 'stationary-rest-round');
    expect((rec.data.visual as V7Data).state).toBe('recovering');
    // Without rest among the person's abilities, recover is refused for free.
    const no = ivo147();
    actor(no).mastered = actor(no).mastered.filter((x) => x !== 'rest');
    free(no, act('recover'), 'stationary-exertion-refused', /rest is not one/);
  });

  it('evaluates recorded rounds only, for no energy: rest rounds make no cycle, hunger and food between rounds are read from the records, and no cycle badge is shown', () => {
    let w = ok(step(ivo147(), { ivo: act('recover') }));
    w = ok(step(w, { ivo: act('recover') }));
    // Food eaten between recorded rounds shows as satiety gained between them.
    actor(w).vitals.satiety += 5;
    w = ok(step(w, { ivo: act('recover') }));
    const before = actor(w).vitals;
    const r = step(w, { ivo: act('evaluate') }),
      idle = step(w).world;
    ok(r);
    expect(types(r.world)).toEqual(['stationary-cycle-evaluated']);
    expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
    expect(actor(r.world).vitals.energy).toBe(actor(idle).vitals.energy);
    expect(steps(r.world)).toHaveLength(3);
    const e = one(r.world, 'stationary-cycle-evaluated');
    expect(e.data).toMatchObject({
      mode: 'evaluate',
      paidEnergy: 0,
      status: 'paused',
      visual: { cycleBadge: false, animate: false },
      evaluation: {
        observedRounds: 3,
        effortRounds: 0,
        recoveryRounds: 3,
        completeCycles: [],
        candidateCycle: false,
        effortAvailable: false,
        hungerInRecordedRounds: -2.7,
        satietyGainedBetweenRounds: 5,
        source: 'bounded-metabolic-rewarming@1',
      },
    });
    const ev = e.data.evaluation as V7Data;
    expect(ev.verdict).toMatch(/0 complete effort-and-rest cycle/);
    expect(ev.sustainability).toMatch(/never claimed/);
    expect(e.description).toMatch(/nothing is called sustainable/);
    expect(before.energy).toBeGreaterThan(ROUND147.energy);
    // Nothing recorded yet: the evaluation says so.
    const empty = ok(step(ivo147(), { ivo: act('evaluate') }));
    expect(
      (one(empty, 'stationary-cycle-evaluated').data.evaluation as V7Data)
        .verdict,
    ).toBe('nothing observed yet');
  });

  it('closes on stop for free and on injury or death, never refunds, and resumes only as a new checked record', () => {
    const rested = ok(step(ivo147(), { ivo: act('recover') }));
    const energy = actor(rested).vitals.energy;
    const s = ok(step(rested, { ivo: act('stop') }));
    expect(types(s)).toEqual(['stationary-exertion-stopped']);
    expect(record(s)).toMatchObject({ status: 'stopped', rounds: 1 });
    expect(steps(s)).toHaveLength(1);
    // Stop is free: the wait-equivalent round, nothing refunded.
    expect(actor(s).vitals.energy).toBe(
      actor(step(rested).world).vitals.energy,
    );
    expect(actor(s).vitals.energy).toBeLessThanOrEqual(energy + 1e-9);
    const nothing = ok(step(s, { ivo: act('stop') }));
    expect(one(nothing, 'stationary-exertion-stopped').data.status).toBe(
      'nothing-open',
    );
    // A new recover opens a new record that keeps the closed one as an earlier observation.
    const again = ok(step(s, { ivo: act('recover') }));
    expect(record(again)).toMatchObject({ status: 'paused', rounds: 1 });
    expect(record(again).actionId).not.toBe(record(s).actionId);
    expect((record(again).earlier as V7Data[])[0]).toMatchObject({
      status: 'stopped',
    });
    // A rest round that ends below 7 injures: the record closes, nothing is undone.
    const cold = ok(
      step(ivo147({ temperature: 7.01 }), { ivo: act('recover') }),
    );
    expect(types(cold)).toEqual([
      'stationary-rest-round',
      'stationary-rest-measured',
      'stationary-exertion-stopped',
    ]);
    expect(record(cold)).toMatchObject({
      status: 'stopped',
      stopReason: 'stopped on injury',
    });
    expect(Number((steps(cold)[0] as V7Data).healthChange)).toBeLessThan(0);
    // Death closes an open record once.
    const pkg = pkgOf();
    const dying = v7Clone(rested);
    pkg.onDeath?.(dying, actor(dying));
    expect(record(dying)).toMatchObject({
      status: 'stopped',
      stopReason: 'ended by death',
    });
    const closed = dying.events.filter(
      (e) => e.type === 'stationary-exertion-stopped',
    );
    expect(closed).toHaveLength(1);
    pkg.onDeath?.(dying, actor(dying));
    expect(
      dying.events.filter((e) => e.type === 'stationary-exertion-stopped'),
    ).toHaveLength(1);
  });

  it('writes versioned event metadata, never animates or shows heat, and awards nothing', () => {
    const w = ivo147();
    const a = step(w, { ivo: act('assess') }),
      t = step(w, { ivo: act('trial') }),
      idle = step(w).world;
    const rest = ok(step(ok(a), { ivo: act('recover') }));
    const evaluated = ok(step(rest, { ivo: act('evaluate') }));
    const worlds = [ok(t), a.world, rest, evaluated];
    const all = worlds.flatMap(mine);
    expect(new Set(all.map((e) => e.type))).toEqual(
      new Set([
        'stationary-workload-assessed',
        'stationary-effort-unavailable',
        'stationary-rest-round',
        'stationary-rest-measured',
        'stationary-cycle-evaluated',
      ]),
    );
    for (const e of all) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        actor: 'ivo',
        tick: e.tick,
        workload: WORKLOAD,
        validatedCapacity: null,
        reward: 'none',
        sources: {
          conversion: 'controlled-exertion@1',
          measurement: 'bounded-measured-exertion@1',
          cycles: 'bounded-metabolic-rewarming@1',
          reserveHeat: 'reserve-thermoregulation@1',
        },
        visual: {
          component: id,
          animate: false,
          motion: 'none',
          heatShown: false,
          cycleBadge: false,
        },
      });
      expect(e.data.unit).toMatch(/body-temperature scale/);
      expect(typeof e.data.completion).toBe('string');
    }
    // The experience decision: no reward, information or practice event; no mood change.
    for (const world of worlds)
      expect(
        world.events.filter(
          (e) =>
            e.actor === 'ivo' &&
            ([
              'satisfaction',
              'information-confirmed',
              'practice-confirmed',
            ].includes(e.type) ||
              e.data.qualified === true),
        ),
      ).toEqual([]);
    for (const world of [a.world, t.world]) {
      expect(actor(world).experience?.mental).toBe(
        actor(idle).experience?.mental,
      );
      expect(actor(world).wellbeing.mental).toBe(actor(idle).wellbeing.mental);
      expect(actor(world).wellbeing.sources).toEqual(
        actor(idle).wellbeing.sources,
      );
      expect(actor(world).memory.knowledge).toEqual(
        actor(idle).memory.knowledge,
      );
    }
    // Each round is settled once: a wait round adds no event and no record.
    const quiet = step(rest).world;
    expect(types(quiet)).toEqual([]);
    expect(steps(quiet)).toEqual(steps(rest));
    const text = JSON.stringify(all);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('gives Ivo as at round 147: beside Wren the assessment lists the unresolved capacity and the crowded room, and a 3-energy trial is refused for free', () => {
    const w = place(ivo147(), ARCHIVED_PLACE);
    const a = ok(step(w, { ivo: act('assess') }));
    const e = one(a, 'stationary-workload-assessed');
    expect(e.data).toMatchObject({
      trialAvailable: false,
      body: ROUND147.temperature,
      energy: 33.79579092,
      satiety: ROUND147.satiety,
    });
    expect(Number(e.data.air)).toBeLessThan(4);
    const failed = e.data.failedChecks as string[];
    expect(failed).toHaveLength(2);
    expect(failed[0]).toMatch(/capacity rule: unresolved/);
    expect(failed[1]).toMatch(/Wren is within 0\.3 m/);
    expect(((e.data.clearance as V7Data).limbs as V7Data).result).toMatch(
      /Wren is within 0\.15 m/,
    );
    const preview = e.data.preview as V7Data;
    expect(Number(preview.change)).toBeLessThan(-0.1);
    expect(preview.coldDamagePredicted).toBe(false);
    const t = free(
      w,
      act('trial', { energy: 3 }),
      'stationary-effort-unavailable',
      /unresolved/,
    );
    expect(t.data.debit).toBe(0);
  });
});
