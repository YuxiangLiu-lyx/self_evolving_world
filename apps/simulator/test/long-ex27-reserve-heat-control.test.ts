import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestPhysiology,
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
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'bounded-reserve-heat-control';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const THERMO = 'reserve-thermoregulation';
const THERMO_STATE = `long:work:${THERMO}`;
const RULE = `result:${id}`;
/** reserve-thermoregulation@1's conversion: 0.35/3 degrees per energy, at most 0.5 a round. */
const HEAT = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const WAIT: V7Action = { interface: 'wait', args: {} };
const learn = (ability: string): V7Action => ({
  interface: 'learn',
  args: { ability },
});
const EVENTS = [
  'reserve-heat-assessment',
  'reserve-heat-trial-pending',
  'reserve-heat-trial',
  'reserve-heat-refused',
  'reserve-heat-stop',
  'reserve-heat-verified',
];
const MINE = new Set(EVENTS);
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
/** Wren's round-147 place in the open and vitals; Ivo's archived place 0.56 m away. */
const WREN_PLACE = { x: 33.5, y: 28.5 };
const IVO_PLACE = { x: 32.94452122, y: 28.41316227 };
const ROUND147 = {
  health: 100,
  energy: 40,
  satiety: 58.7,
  temperature: 8.36381621,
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
const actor = (w: V7World, who = 'wren'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'wren' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.wren?.success, r.outcomes.wren?.reason).toBe(true);
  expect(r.outcomes.wren?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const trial = (args: V7Data = {}) =>
  act('trial', { goalTemperature: 9, energy: 0.5, ...args });
const record = (w: V7World) => actor(w).extensionState[STATE] as V7Data;
const thermoStep = (w: V7World) =>
  (actor(w).extensionState[THERMO_STATE] as V7Data | undefined)?.lastStep as
    V7Data | undefined;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Wren learns reserve-thermoregulation, then this operation (one round each). */
const STUDIED = (() => {
  const a = step(installed(), { wren: learn(THERMO) });
  expect(actor(a.world).mastered).toContain(THERMO);
  const b = step(a.world, { wren: learn(id) });
  expect(b.outcomes.wren?.success).toBe(true);
  expect(actor(b.world).mastered).toContain(id);
  return b.world;
})();
/** Wren as at round 147 in the open, Ivo at his archived place; the clock at round 147's. */
const WREN = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 147;
  w.time = 522;
  actor(w).position = { ...WREN_PLACE };
  Object.assign(actor(w).vitals, ROUND147);
  actor(w, 'ivo').position = { ...IVO_PLACE };
  return w;
})();
const wren147 = (vitals: Partial<V7Actor['vitals']> = {}) => {
  const w = v7Clone(WREN);
  Object.assign(actor(w).vitals, vitals);
  return w;
};

/** A refused request spends nothing and leaves the world as an idle round would, apart from its
 * own refusal event. */
function refused(w: V7World, action: V7Action, why: RegExp, state = 'refused') {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  ok(r);
  expect(types(r.world)).toEqual(['reserve-heat-refused']);
  const e = one(r.world, 'reserve-heat-refused');
  expect(e.description).toMatch(why);
  expect(e.data).toMatchObject({ paidEnergy: 0, reward: 'none', state });
  expect((e.data.visual as V7Data).heatIndicator).toBeNull();
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).extensionState[STATE]).toEqual(
    actor(idle).extensionState[STATE],
  );
  expect(thermoStep(r.world)).toEqual(thermoStep(idle));
  return e;
}

describe('bounded reserve-heat control in ex27', () => {
  it('is registered as scoped[24] for long-ex27 with new names, learning 1, a bounded result rule, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[24]).toBe(pkg);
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
      resources: [],
      processes: {},
    });
    for (const name of [
      'reserve-thermoregulation@1',
      'long.reserve-thermoregulation',
      'body:involuntary-thermoregulation:reserve-powered:1',
      'blocked()',
      'restedThisRound',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of ['THERMO', 'thermoRecord', 'blocked', 'v7Spend'])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(EVENTS);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded reserve-heat control',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      practiceEvidence: 'reserve-heat-trial',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['assess', 'trial', 'stop']);
    expect(props.goalTemperature).toEqual({
      type: 'number',
      minimum: 7,
      maximum: 9,
    });
    expect(props.energy).toEqual({ type: 'number', minimum: 0, maximum: 3 });
    expect(props.target).toBeUndefined();
    // The award rule: 0.04 at most, falling 0.002 a round (linear over 20), only on new results.
    expect(pkg.satisfaction).toEqual([
      expect.objectContaining({
        id: RULE,
        event: 'reserve-heat-verified',
        interface: id,
        conditions: [{ path: 'newFinding', comparison: 'eq', value: true }],
        amount: 0.04,
        cap: 0.04,
        duration: 20,
        mode: 'linear',
        repetition: 'refresh',
        cooldown: 1,
      }),
    ]);
    const rule = pkg.satisfaction[0];
    if (!rule) throw new Error('Missing rule.');
    expect(rule.cap / rule.duration).toBeCloseTo(0.002, 12);
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const s of p.satisfaction) {
        expect(s.id).not.toBe(RULE);
        expect(s.equivalence).not.toBe(rule.equivalence);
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
      satisfaction: pkg.satisfaction,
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
    expect(V7_PACKAGES[166]).toBe(pkg);
    expect(digest(165)).toBe(REWARMING_DIGEST);
    expect(digest(166)).toBe(EXISTING_DIGEST);
  });

  it('is learned in one round and cannot be used before it', () => {
    const before = step(installed(), { wren: act('assess') });
    expect(before.outcomes.wren?.success).toBe(false);
    expect(types(before.world)).toEqual([]);
    const a = step(installed(), { wren: learn(id) });
    expect(actor(a.world).mastered).toContain(id);
    // Study earns nothing.
    expect(
      a.world.events.filter(
        (e) => e.actor === 'wren' && e.type === 'satisfaction',
      ),
    ).toEqual([]);
  });

  it('assesses for 0.2 energy: fresh readings, the preview, reserves, the controller, the activation gate, costs and failed checks; no heat', () => {
    const w = wren147(),
      r = step(w, { wren: act('assess') }),
      idle = step(w).world,
      g = ok(r);
    const e = one(g, 'reserve-heat-assessment');
    expect(r8(actor(idle).vitals.energy - actor(g).vitals.energy)).toBe(0.2);
    expect(actor(g).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(actor(g).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(e.data).toMatchObject({
      mode: 'assess',
      body: ROUND147.temperature,
      energy: 39.8,
      paidEnergy: 0.2,
      activation: 'available now',
      failedChecks: [],
      state: 'completed',
      controller: {
        revision: 'reserve-thermoregulation@1',
        learned: true,
        automaticPredicted: false,
      },
    });
    const gate = e.data.gate as V7Data;
    expect(gate).toMatchObject({
      supported: true,
      unsupported: null,
      activation:
        'supported from an ordinary body of 7 up to a goal of at most 9',
    });
    expect(gate.conditions).toHaveLength(5);
    expect(gate.conversion).toMatchObject({
      efficiency: 1,
      maxDebit: 0.5,
      temperatureTerm: 'none',
    });
    const preview = e.data.preview as V7Data;
    expect(preview.label).toMatch(/model-derived/);
    // The preview is this round's ordinary update: exactly the idle round's body.
    expect(preview.ordinary).toBe(actor(idle).vitals.temperature);
    expect(e.data.reserves).toMatchObject({
      energyAboveFloor: 24.8,
      debitNow: 0.5,
      heatNow: r8(0.5 * HEAT),
      bound: 'request',
    });
    expect((e.data.visual as V7Data).heatIndicator).toBeNull();
    expect(e.description).toMatch(/not clearance and not heat/);
    // Unsupported where the person has no reserve conversion: reported, never heated.
    const none = wren147();
    actor(none).mastered = actor(none).mastered.filter((m) => m !== THERMO);
    const u = one(
      ok(step(none, { wren: act('assess') })),
      'reserve-heat-assessment',
    );
    expect(u.data.state).toBe('unsupported');
    expect((u.data.gate as V7Data).unsupported).toMatch(
      /not learned reserve-thermoregulation/,
    );
    expect(u.data.failedChecks).toEqual(
      expect.arrayContaining([expect.stringMatching(/^unsupported/)]),
    );
    refused(
      wren147({ energy: 15.1 }),
      act('assess'),
      /0\.2 energy above the 15 kept/,
    );
  });

  it('gives Wren as at round 147 one bounded trial: 0.5 energy for +0.0583 heat after the ordinary update, which only reduces cooling; hunger, health and the automatic controller unchanged', () => {
    const w = wren147(),
      r = step(w, { wren: trial({ energy: 3 }) }),
      idle = step(w).world,
      g = ok(r);
    expect(types(g)).toEqual([
      'reserve-heat-trial-pending',
      'reserve-heat-trial',
      'reserve-heat-verified',
    ]);
    const pending = one(g, 'reserve-heat-trial-pending');
    expect(pending.data).toMatchObject({ state: 'pending', paidEnergy: 0 });
    expect((pending.data.visual as V7Data).heatIndicator).toBeNull();
    const e = one(g, 'reserve-heat-trial');
    const m = e.data.measurement as V7Data;
    const ordinary = actor(idle).vitals.temperature;
    expect(m).toMatchObject({
      before: ROUND147.temperature,
      ordinary,
      automaticHeat: 0,
      debit: 0.5,
      heat: r8(0.5 * HEAT),
      bound: 'output ceiling 0.5',
      hunger: 0.9,
      healthChange: 0,
      energyChange: -0.5,
    });
    expect(m.label).toMatch(/model-derived/);
    expect(actor(g).vitals.temperature).toBe(r8(ordinary + r8(0.5 * HEAT)));
    expect(actor(g).vitals.energy).toBe(r8(actor(idle).vitals.energy - 0.5));
    expect(actor(g).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(actor(g).vitals.health).toBe(actor(idle).vitals.health);
    expect(Number(m.netChange)).toBeLessThan(-0.001);
    expect(Number(m.netChange)).toBeCloseTo(-0.101, 2);
    expect(e.data).toMatchObject({
      state: 'reduced-cooling',
      outcome: 'completed',
      stopReason: 'the one round ended',
      states: ['active', 'reduced-cooling', 'completed'],
    });
    expect(e.data.visual).toMatchObject({
      heatIndicator: { heat: r8(0.5 * HEAT), rounds: 1 },
      netWarmingShown: false,
      persistent: false,
    });
    expect(record(g)).toMatchObject({
      status: 'completed',
      committedTick: g.tick,
      debit: 0.5,
      trials: 1,
    });
    // The automatic controller saw the same ordinary body and stayed inactive.
    expect(thermoStep(g)).toEqual(thermoStep(idle));
    // Nothing continues: the next idle round has no event and no debit of this operation.
    const next = step(g).world,
      idleNext = step(idle).world;
    expect(types(next)).toEqual([]);
    expect(r8(actor(idleNext).vitals.energy - actor(next).vitals.energy)).toBe(
      0.5,
    );
  });

  it('bounds the debit by the goal and the floor, recording the source precision and the stop reason', () => {
    const w = wren147();
    const ordinary = actor(step(w).world).vitals.temperature;
    const goal = r8(ordinary + 0.03);
    const a = ok(step(w, { wren: trial({ goalTemperature: goal }) }));
    const ma = one(a, 'reserve-heat-trial').data.measurement as V7Data;
    expect(ma.bound).toBe('goal');
    expect(ma.debit).toBe(r8((goal - ordinary) / HEAT));
    expect(ma.heat).toBe(
      r8(Math.min(Number(ma.debit) * HEAT, goal - ordinary)),
    );
    expect(Number(ma.after)).toBeLessThanOrEqual(goal);
    expect(one(a, 'reserve-heat-trial').data.stopReason).toBe('goal reached');
    const f = ok(step(wren147({ energy: 15.3 }), { wren: trial() }));
    const mf = one(f, 'reserve-heat-trial').data.measurement as V7Data;
    expect(mf).toMatchObject({ bound: 'energy floor', debit: 0.3 });
    expect(one(f, 'reserve-heat-trial').data.stopReason).toBe(
      'reserve floor reached',
    );
    expect(actor(f).vitals.energy).toBe(15);
    const s = ok(step(w, { wren: trial({ energy: 0.2, floor: 20 }) }));
    expect(one(s, 'reserve-heat-trial').data.measurement).toMatchObject({
      bound: 'request',
      debit: 0.2,
      heat: r8(0.2 * HEAT),
    });
  });

  it('refuses before any cost on every failed check and rejects invalid goals', () => {
    refused(wren147(), trial({ energy: 0 }), /a positive requested energy/);
    refused(wren147({ energy: 15 }), trial(), /energy above the 15 floor/);
    refused(wren147(), trial({ floor: 40 }), /energy above the 40 floor/);
    refused(wren147({ health: 19 }), trial(), /health at least 20/);
    refused(
      wren147({ satiety: 10.5 }),
      trial(),
      /satiety at least 10 after hunger/,
    );
    refused(
      wren147({ temperature: 9.5 }),
      trial(),
      /predicted ordinary body below the goal/,
    );
    refused(
      wren147({ temperature: 6.6 }),
      trial(),
      /predicted ordinary body at least 7/,
    );
    const none = wren147();
    actor(none).mastered = actor(none).mastered.filter((m) => m !== THERMO);
    refused(none, trial(), /unsupported: you have not learned/, 'unsupported');
    for (const bad of [
      trial({ goalTemperature: 9.5 }),
      trial({ goalTemperature: 6 }),
      trial({ energy: 4 }),
      act('trial', { energy: 0.5 }),
      act('warm'),
    ]) {
      const r = step(wren147(), { wren: bad }),
        idle = step(wren147()).world;
      expect(r.outcomes.wren?.success).toBe(false);
      expect(types(r.world)).toEqual([]);
      expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
    }
  });

  it('shares one per-round reserve-heat ledger with the automatic controller: never stacked, never suppressed, committed once', () => {
    const pendingAt = (w: V7World, body: number) => {
      const g = v7Clone(w);
      g.tick += 1;
      const a = actor(g);
      a.vitals.temperature = body;
      a.extensionState[STATE] = {
        operation: id,
        actor: 'wren',
        actionId: 'test',
        status: 'pending',
        tick: g.tick,
        goal: 9,
        request: 0.5,
        floor: 15,
        pre: { body, energy: 40, satiety: 58.7, health: 100 },
        preview: {},
        committedTick: null,
        debit: 0,
        heat: 0,
        stopReason: null,
        trials: 0,
        totalDebit: 0,
        totalHeat: 0,
        findings: {},
      };
      g.events = [];
      return g;
    };
    // The ordinary update ends below 7: the automatic step commits and the manual round adds
    // nothing (it reports the automatic heat as the controller's own).
    const cold = pendingAt(WREN, 6.95);
    const plain = v7Clone(cold);
    actor(plain).extensionState = Object.fromEntries(
      Object.entries(actor(plain).extensionState).filter(([k]) => k !== STATE),
    );
    forestPhysiology(cold, actor(cold));
    forestPhysiology(plain, actor(plain));
    const auto = thermoStep(cold);
    expect(auto?.reserveDebit).toBe(0.5);
    expect(actor(cold).vitals).toEqual(actor(plain).vitals);
    expect(thermoStep(cold)).toEqual(thermoStep(plain));
    const e = cold.events.find((e) => e.type === 'reserve-heat-trial');
    expect(e?.data).toMatchObject({
      state: 'interrupted',
      outcome: 'interrupted',
    });
    expect(e?.data.failedChecks).toContain(
      'the automatic controller committed reserve heat this round',
    );
    expect((e?.data.measurement as V7Data).automaticHeat).toBe(
      auto?.generatedHeat,
    );
    expect((e?.data.visual as V7Data).heatIndicator).toBeNull();
    expect(record(cold)).toMatchObject({ status: 'interrupted', debit: 0 });
    // At 8.4 the manual round commits once; a second pass in the same round adds nothing.
    const warm = pendingAt(WREN, 8.4);
    forestPhysiology(warm, actor(warm));
    expect(thermoStep(warm)?.reserveDebit).toBe(0);
    expect(record(warm)).toMatchObject({ status: 'completed', debit: 0.5 });
    const after = { ...actor(warm).vitals };
    forestPhysiology(warm, actor(warm));
    expect(actor(warm).vitals.energy).toBe(after.energy);
    expect(
      warm.events.filter((e) => e.type === 'reserve-heat-trial'),
    ).toHaveLength(1);
  });

  it('leaves the automatic controller and the ordinary round unchanged where it is installed', () => {
    const base = (revisions: string[]) => {
      let w = step(installed(revisions), { wren: learn(THERMO) }).world;
      w = v7Clone(w);
      w.tick = 147;
      w.time = 522;
      actor(w).position = { ...WREN_PLACE };
      Object.assign(actor(w).vitals, { ...ROUND147, temperature: 6.8 });
      return w;
    };
    const without = step(base(EARLIER)).world,
      within = step(base([...EARLIER, REVISION])).world;
    expect(actor(within).vitals).toEqual(actor(without).vitals);
    expect(thermoStep(within)).toEqual(thermoStep(without));
    expect(thermoStep(within)?.reserveDebit).toBe(0.5);
  });

  it('awards at most 0.04 once per new verified result, falling 0.002 a round; repeats, stop and refusals earn nothing', () => {
    const rule = (w: V7World) =>
      actor(w).wellbeing.sources.find((s) => s.source === RULE);
    const rewards = (w: V7World) =>
      w.events.filter((e) => e.actor === 'wren' && e.type === 'satisfaction');
    const a = ok(step(wren147(), { wren: act('assess') }));
    expect(one(a, 'reserve-heat-verified').data).toMatchObject({
      finding: 'activation:supported from 7',
      newFinding: true,
    });
    expect(rewards(a)).toHaveLength(1);
    expect(rewards(a)[0]?.data).toMatchObject({ source: RULE, value: 0.04 });
    expect(rule(a)?.value).toBe(0.04);
    const later = step(a).world;
    expect(rule(later)?.value).toBeCloseTo(0.038, 10);
    // The same result again: no new evidence, no reward.
    const again = ok(step(later, { wren: act('assess') }));
    expect(types(again)).toEqual(['reserve-heat-assessment']);
    expect(rewards(again)).toEqual([]);
    // A first trial result is a distinct result; its repeat is not.
    const t1 = ok(step(again, { wren: trial() }));
    expect(one(t1, 'reserve-heat-verified').data.finding).toBe(
      'trial:reduced-cooling',
    );
    expect(rule(t1)?.value).toBe(0.04);
    const t2 = ok(step(t1, { wren: trial() }));
    expect(types(t2)).toEqual([
      'reserve-heat-trial-pending',
      'reserve-heat-trial',
    ]);
    expect(rewards(t2)).toEqual([]);
    const s = ok(step(t2, { wren: act('stop') }));
    expect(one(s, 'reserve-heat-stop').data).toMatchObject({ paidEnergy: 0 });
    expect(rewards(s)).toEqual([]);
    expect(record(s).findings).toEqual({
      'activation:supported from 7': a.tick,
      'trial:reduced-cooling': t1.tick,
    });
    // Refusals never qualify and no milestone or confirmed-information event is emitted.
    const f = ok(step(wren147({ energy: 15 }), { wren: trial() }));
    expect(rewards(f)).toEqual([]);
    for (const w of [a, again, t1, t2, s, f])
      expect(
        w.events.filter(
          (e) =>
            e.actor === 'wren' &&
            (['information-confirmed', 'practice-confirmed'].includes(e.type) ||
              e.data.qualified === true),
        ),
      ).toEqual([]);
    const text = JSON.stringify(
      [a, again, t1, t2, s, f].flatMap((w) =>
        w.events.filter((e) => e.actor === 'wren'),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
