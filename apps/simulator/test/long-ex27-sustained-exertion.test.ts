import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestClimate,
  v7Clone,
  v7Install,
  v7Step,
  v7TerrainObstacles,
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

const id = 'capacity-bounded-sustained-work';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const LEDGER = 'capacity-checked-stationary-exertion';
const LEDGER_REVISION = `${LEDGER}@1`;
const LEDGER_STATE = `long:work:${LEDGER}`;
const MODE = 'steady-stepping-in-place';
const HEAT = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const REST: V7Action = { interface: 'rest', args: {} };
const OWN = [
  'sustained-work-assessed',
  'sustained-effort-started',
  'sustained-work-refused',
];
/** The ledger's measurement events this operation reuses and labels. */
const REUSED = [
  'capacity-effort-measured',
  'capacity-rest-recovered',
  'capacity-exertion-paused',
  'capacity-cycle-evaluated',
  'capacity-exertion-stopped',
  'capacity-exertion-interrupted',
  'capacity-exertion-refused',
];
const MINE = new Set([...OWN, ...REUSED]);
/** Events of the other workloads and conversions this operation must never run. */
const NEVER = [
  'exertion-start',
  'exertion-measurement',
  'controlled-exertion-started',
  'controlled-exertion-measured',
  'rewarming-effort-step',
  'rewarming-measured',
  'stationary-rest-measured',
  'capacity-effort-started',
  'capacity-exertion-assessed',
  'warming-started',
];
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 173 packages registered before development-30 (up to and
 * including search-vegetation-by-touch@1). */
const EXISTING_DIGEST =
  '0d4cba35214704a2fd74a8c87da407741f55f7c3f879f3815e742543822dd4ea';
/** The same map over the first 172, as asserted by search-vegetation-by-touch@1. */
const VEGETATION_DIGEST =
  'd68f7ef74d75fe857bedd72bb491e5167bbf72fe5be8ab2ce7ea969663149be1';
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
  'bounded-local-thermal-protection@1',
  'bounded-friction-ignition@1',
  'stationary-cold-thermogenesis@1',
  'search-vegetation-by-touch@1',
];
/** Ivo's archived round-169 place and vitals (outdoors, rain 0.8, air about 3.76). */
const IVO_PLACE = { x: 32.9, y: 29.2 };
const ROUND169 = {
  health: 100,
  energy: 19.81319228,
  satiety: 59.5,
  temperature: 7.50662117,
};
/** The rule's quantities from the 1080 s round and navigate's 1.6-energy round as 3.5 MET. */
const metOf = (debit: number) => r8(1 + (debit * 2.5) / 1.6);
const accrualOf = (debit: number) =>
  r8((1080 * Math.max(0, metOf(debit) - 3.5)) / 2.5);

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
const ledger = (w: V7World) => actor(w).extensionState[LEDGER_STATE] as V7Data;
const run = (w: V7World) => ledger(w).run as V7Data;
const steps = (w: V7World) => run(w).steps as V7Data[];
const fatigue = (w: V7World) => Number((ledger(w).fatigue as V7Data).seconds);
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
/** Ivo as at round 169 at his archived place, with the clock of round 169 (time 544). */
const IVO = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 169;
  w.time = 544;
  place(w, IVO_PLACE);
  Object.assign(actor(w).vitals, ROUND169);
  return w;
})();
const ivo169 = (vitals: Partial<V7Actor['vitals']> = {}) => {
  const w = v7Clone(IVO);
  Object.assign(actor(w).vitals, vitals);
  return w;
};
/** Ivo after one full effort round (2.13 energy) of a run with ceilings of 8. */
const AFTER_TRIAL = ok(
  step(ivo169(), { ivo: act('trial', { energyCeiling: 8, roundCeiling: 8 }) }),
);
/** Then one recovery round. */
const AFTER_REST = ok(step(AFTER_TRIAL, { ivo: act('recover') }));

/** A refusal before any cost: the world is the idle round's apart from the refusal event. */
function refused(w: V7World, action: V7Action, why: RegExp): V7Event {
  const r = step(w, { ivo: action }),
    idle = step(w).world;
  ok(r);
  const own = mine(r.world).filter(
    (e) => !mine(w).some((old) => old.id === e.id),
  );
  expect(own.map((e) => e.type)).toEqual(['sustained-work-refused']);
  const e = own[0] as V7Event;
  expect(e.description).toMatch(why);
  expect(e.data).toMatchObject({
    paidEnergy: 0,
    debit: 0,
    exertionHeat: 0,
    reward: 'none',
    outcome: 'refused',
  });
  expect((e.data.visual as V7Data).animate).toBe(false);
  expect((e.data.visual as V7Data).warmingShown).toBe(false);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).extensionState[LEDGER_STATE]).toEqual(
    actor(idle).extensionState[LEDGER_STATE],
  );
  expect(r.world.objects).toEqual(idle.objects);
  expect(
    r.world.events.filter((e) => [...NEVER, 'rested'].includes(e.type)),
  ).toEqual([]);
  return e;
}

describe('capacity-bounded sustained work in ex27', () => {
  it('is registered as scoped[31] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[31]).toBe(pkg);
    expect(scoped[30]?.id).toBe('search-vegetation-by-touch');
    expect(scoped.slice(0, 31)).toEqual(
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
      'capacity-checked-stationary-exertion@1',
      'long.capacity-checked-stationary-exertion',
      'capacityExertionHeat',
      'forest.rest',
      'controlled-exertion@1',
      '0.35/3',
      'bounded-metabolic-rewarming@1',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'capacityLimit',
      'capacityRoom',
      'capacityEvaluation',
      'capacitySafety',
      'capacityRecover',
      'capacityEvaluate',
      'capacityStop',
      'rewarmingPreview',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(OWN);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Capacity-bounded sustained work',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'sustained-effort-started',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual([
      'assess',
      'trial',
      'continue',
      'recover',
      'evaluate',
      'stop',
    ]);
    // One available mode only; continuous vigorous stepping is never offered.
    expect(props.movement?.enum).toEqual([MODE]);
    expect(props.energy).toEqual({ type: 'number', minimum: 0, maximum: 3 });
    expect(props.energyCeiling).toEqual({
      type: 'number',
      minimum: 0,
      maximum: 8,
    });
    expect(props.roundCeiling).toEqual({
      type: 'integer',
      minimum: 1,
      maximum: 8,
    });
    expect(props.floor).toEqual({ type: 'number', minimum: 15, maximum: 40 });
    expect(props.target).toBeUndefined();
    expect(ability.costs).toMatch(/Study: 2 rounds, no energy/);
    expect(ability.costs).toMatch(/at most 4\.33 MET, 2\.13 energy/);
    expect(ability.costs).toMatch(
      /Continuous vigorous stepping is unavailable/,
    );
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const e of p.events ?? []) expect(OWN).not.toContain(e);
    }
    for (const e of OWN) expect(e.startsWith('vocal-')).toBe(false);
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
    // Every package registered before development-30, by id@version, is byte-identical.
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[172]?.id).toBe('search-vegetation-by-touch');
    expect(V7_PACKAGES[173]).toBe(pkg);
    expect(digest(173)).toBe(EXISTING_DIGEST);
    expect(digest(172)).toBe(VEGETATION_DIGEST);
  });

  it('is learned in two rounds without energy and cannot be used before it', () => {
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
    expect(actor(STUDIED).vitals.energy).toBe(actor(installed()).vitals.energy);
    // No earlier exertion ability is required or granted.
    for (const other of [
      LEDGER,
      'controlled-exertion',
      'bounded-measured-exertion',
    ])
      expect(actor(STUDIED).mastered).not.toContain(other);
  });

  it('assesses for 0.2 energy with fresh readings, the published mode rule and its derivation, and refuses below 15.2 energy or health 20 for free', () => {
    const w = ivo169();
    const r = step(w, { ivo: act('assess') }),
      idle = step(w).world;
    ok(r);
    expect(types(r.world)).toEqual(['sustained-work-assessed']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(r.world).vitals.temperature).toBe(
      actor(idle).vitals.temperature,
    );
    const e = one(r.world, 'sustained-work-assessed');
    expect(e.data).toMatchObject({
      mode: 'assess',
      paidEnergy: 0.2,
      body: ROUND169.temperature,
      satiety: ROUND169.satiety,
      air: forestClimate(r.world, IVO_PLACE).temperature,
      indoor: false,
      permitted: 2.13,
      allowedNow: true,
      failedChecks: [],
      room: 'clear now',
      recovery: { handler: 'forest.rest', revision: 'foundation-forest@1' },
      vigorousIntervals: { revision: LEDGER_REVISION, permitted: 2.19 },
    });
    // The published rule: duration, intensity, cadence, energy, fatigue and heat, with basis.
    const rule = e.data.rule as V7Data;
    expect(rule).toMatchObject({
      mode: MODE,
      revision: REVISION,
      duration: { roundSeconds: 1080, effortSeconds: 1080, pauses: 'none' },
      intensity: {
        unit: 'MET',
        minimum: metOf(1.61),
        ceiling: r8(3.5 + (2.5 * 360) / 1080),
        permittedNow: metOf(2.13),
        fatigueFreeLine: 3.5,
      },
      energy: { minimum: 1.61, ceiling: 2.13, permitted: 2.13 },
      fatigue: {
        seconds: 0,
        limit: 1800,
        room: 1800,
        accrualAtCeiling: accrualOf(2.13),
        recoveryPerRound: 360,
      },
      heat: { perEnergy: r8(HEAT), atMost: r8(2.13 * HEAT), cap: 34 },
      available: true,
      unavailable: [
        { mode: 'continuous-vigorous-stepping', status: 'unavailable' },
      ],
    });
    expect(accrualOf(2.13)).toBeLessThanOrEqual(360);
    expect(accrualOf(2.14)).toBeGreaterThan(360);
    const basis = rule.basis as V7Data;
    expect(basis.intensity as string).toMatch(/Garber et al\. 2011/);
    expect(basis.cadence as string).toMatch(/Tudor-Locke et al\. 2018/);
    expect(basis.anchor as string).toContain(LEDGER_REVISION);
    expect(basis.assumptions).toHaveLength(5);
    // The preview is the ordinary update that happened, labelled modelled.
    const preview = e.data.preview as V7Data;
    expect(preview.ordinary).toBe(actor(idle).vitals.temperature);
    expect(preview.label).toMatch(/^modelled/);
    const model = e.data.modelledCycle as V7Data;
    expect(model.label).toMatch(/^modelled, not observed/);
    expect(model.heat).toBe(r8(2.13 * HEAT));
    expect(e.data.visual).toMatchObject({
      component: id,
      phase: 'assessing',
      warmingShown: false,
      sustainabilityShown: false,
      heatShown: false,
    });
    // Eligibility checks of the existing assessment, refused for free.
    refused(ivo169({ energy: 15.1 }), act('assess'), /at least 15\.2 energy/);
    refused(ivo169({ health: 19 }), act('assess'), /health at least 20/);
  });

  it('derives the capacity from the anchor and fatigue: fatigue lowers the permitted debit, exhaustion leaves none, and no raised limit or other mode is accepted', () => {
    // Fatigue 1600: room 200 s allows 3.5 + 2.5 x 200 / 1080 MET.
    const tired = v7Clone(AFTER_REST);
    (ledger(tired).fatigue as V7Data).seconds = 1600;
    const a = one(
      ok(step(tired, { ivo: act('assess') })),
      'sustained-work-assessed',
    );
    const permitted = Number(a.data.permitted);
    expect(permitted).toBeLessThan(2.13);
    expect(permitted).toBeGreaterThanOrEqual(1.61);
    expect(accrualOf(permitted)).toBeLessThanOrEqual(200);
    expect(accrualOf(r8(permitted + 0.01))).toBeGreaterThan(200);
    // Fatigue 1795: less room than the 1.61 minimum needs; the mode is unavailable, not assessed
    // as a success.
    const spent = v7Clone(AFTER_REST);
    (ledger(spent).fatigue as V7Data).seconds = 1795;
    const b = one(
      ok(step(spent, { ivo: act('assess') })),
      'sustained-work-assessed',
    );
    expect(b.data.permitted).toBe(0);
    expect((b.data.rule as V7Data).available).toBe(false);
    expect(b.data.allowedNow).toBe(false);
    expect(b.data.outcome).toBe('not allowed now');
    // No raised limit: above 2.13 is refused, as is moderate stepping's 1.6.
    refused(ivo169(), act('trial', { energy: 2.14 }), /at most 2\.13/);
    refused(ivo169(), act('trial', { energy: 1.6 }), /at least 1\.61/);
    // Continuous vigorous stepping is unavailable; it is refused before cost, never assessed.
    const w = ivo169();
    w.abilities = w.abilities.map((x) =>
      x.id === id
        ? {
            ...x,
            parameters: {
              ...x.parameters,
              properties: {
                ...(x.parameters.properties ?? {}),
                movement: { type: 'string' },
              },
            },
          }
        : x,
    );
    refused(
      w,
      act('trial', { movement: 'continuous-vigorous-stepping' }),
      /unavailable: a whole round at 6 MET would debit 3\.2/,
    );
  });

  it('commits one checked debit and its heat exactly once after the ordinary update, with hunger unchanged', () => {
    const w = ivo169(),
      idle = step(w).world;
    expect(types(AFTER_TRIAL)).toEqual([
      'sustained-effort-started',
      'capacity-effort-measured',
      'capacity-exertion-paused',
    ]);
    const a = actor(AFTER_TRIAL),
      i = actor(idle);
    expect(a.vitals.energy).toBeCloseTo(ROUND169.energy - 2.13, 8);
    expect(a.vitals.temperature).toBeCloseTo(
      i.vitals.temperature + 2.13 * HEAT,
      7,
    );
    expect(a.vitals.satiety).toBe(i.vitals.satiety);
    expect(a.vitals.health).toBe(i.vitals.health);
    expect(a.position).toEqual(i.position);
    expect(fatigue(AFTER_TRIAL)).toBe(accrualOf(2.13));
    const m = one(AFTER_TRIAL, 'capacity-effort-measured');
    expect(m.data).toMatchObject({
      debit: 2.13,
      exertionHeat: r8(2.13 * HEAT),
      capLimitedHeat: 0,
      ordinaryCounterfactual: i.vitals.temperature,
      ordinaryBaseline: i.vitals.temperature,
      classification: 'actual warming',
      movement: MODE,
      sustainedMode: MODE,
      capacityRule: REVISION,
      elapsedEffortSeconds: 1080,
      weather: {
        air: forestClimate(AFTER_TRIAL, IVO_PLACE).temperature,
        indoor: false,
      },
      intensity: metOf(2.13),
      fatigueAccrued: accrualOf(2.13),
      postState: {
        body: a.vitals.temperature,
        energy: a.vitals.energy,
        satiety: a.vitals.satiety,
        health: a.vitals.health,
      },
    });
    expect(m.interface).toBe(id);
    expect(m.data.visual).toMatchObject({
      phase: 'exerting',
      warmingShown: true,
      sustainabilityShown: false,
    });
    // Nothing else converts the debit: no other exertion event and one heat contribution.
    expect(AFTER_TRIAL.events.filter((e) => NEVER.includes(e.type))).toEqual(
      [],
    );
    const s = steps(AFTER_TRIAL)[0] as V7Data;
    expect(s.contributions).toMatchObject({
      workloadHeat: r8(2.13 * HEAT),
      reserveHeat: 0,
    });
    expect(Math.abs(Number((s.contributions as V7Data).residual))).toBeLessThan(
      1e-7,
    );
  });

  it('limits the heat at 34 and reports the clipped part', () => {
    const w = ivo169({ temperature: 33.9, energy: 30 });
    const dev = w.config.development;
    if (!dev) throw new Error('Missing development configuration.');
    dev.climateOffset += 33.9 - forestClimate(w, IVO_PLACE).temperature;
    const r = ok(step(w, { ivo: act('trial', { energy: 1.61 }) }));
    const m = one(r, 'capacity-effort-measured');
    const heat = Number(m.data.exertionHeat);
    expect(heat).toBeLessThan(r8(1.61 * HEAT));
    expect(Number(m.data.capLimitedHeat)).toBeCloseTo(
      r8(1.61 * HEAT) - heat,
      7,
    );
    expect(actor(r).vitals.temperature).toBe(34);
    expect(run(r).stopReason).toMatch(/body outside 7 to 34/);
    expect(one(r, 'capacity-exertion-interrupted').data).toMatchObject({
      capacityRule: REVISION,
      stopReason: run(r).stopReason,
    });
  });

  it('refuses before any cost on each failed check, the 15-40 floor, room and ceilings', () => {
    const w = ivo169();
    refused(ivo169({ health: 19 }), act('trial'), /health at least 20/);
    refused(ivo169({ temperature: 6.9 }), act('trial'), /body at least 7/);
    refused(ivo169({ temperature: 34 }), act('trial'), /below 34/);
    refused(ivo169({ satiety: 0 }), act('trial'), /satiety above 0/);
    refused(
      ivo169({ temperature: 7.05 }),
      act('trial'),
      /next ordinary update is predicted below 7/,
    );
    // The selected floor counts after the debit, without prospective recovery.
    refused(ivo169({ energy: 17 }), act('trial'), /at least 15 energy kept/);
    refused(
      ivo169(),
      act('trial', { floor: 18 }),
      /at least 18 energy kept after the 2\.13 debit/,
    );
    for (const floor of [14, 41])
      expect(
        step(w, { ivo: act('trial', { floor }) }).outcomes.ivo?.success,
      ).toBe(false);
    // A new injury in the last round's body update, as the person remembers it.
    const hurt = ivo169();
    actor(hurt).memory.important = [
      ...(actor(hurt).memory.important ?? []),
      {
        tick: hurt.tick,
        event: 'event-test-injury',
        type: 'injured',
        summary: 'Physiological damage: thermal exposure.',
      },
    ];
    refused(hurt, act('trial'), /no new injury/);
    // Room: another person within 0.5 m (Wren 0.92 m away, as in the archive), or water.
    const crowded = place(ivo169(), { x: 33.5, y: 28.5 }, 'wren');
    refused(crowded, act('trial'), /Wren is within 0\.5 m of your body/);
    const wet = ivo169();
    const water = v7TerrainObstacles(wet)[0];
    if (!water) throw new Error('Missing water.');
    place(wet, { x: water.x - 0.8, y: water.y });
    refused(wet, act('trial'), /free room of 0\.5 m/);
    // Ceilings.
    refused(
      w,
      act('trial', { energy: 2, energyCeiling: 1.9 }),
      /within the energy ceiling 1\.9/,
    );
    expect(
      step(w, { ivo: act('trial', { roundCeiling: 9 }) }).outcomes.ivo?.success,
    ).toBe(false);
    // An open run must be continued, recovered or stopped first.
    refused(AFTER_TRIAL, act('trial'), /is still open/);
  });

  it('keeps fatigue persistent: rest recovers it by the existing rule with its actual credit, stop never resets it, and a capacity limit closes the run', () => {
    // The recovery round is one real forest.rest with its actual credit and cap.
    const restIdle = step(AFTER_TRIAL, { ivo: REST }).world;
    expect(actor(AFTER_REST).vitals).toEqual(actor(restIdle).vitals);
    expect(types(AFTER_REST).slice(-2)).toEqual([
      'capacity-rest-recovered',
      'capacity-exertion-paused',
    ]);
    const s = steps(AFTER_REST)[1] as V7Data;
    expect(s.credit).toBe(
      r8(actor(restIdle).vitals.energy - actor(AFTER_TRIAL).vitals.energy),
    );
    expect(fatigue(AFTER_REST)).toBe(Math.max(0, accrualOf(2.13) - 360));
    const rec = one(AFTER_REST, 'capacity-rest-recovered');
    expect(rec.data).toMatchObject({
      capacityRule: REVISION,
      movement: MODE,
      elapsedEffortSeconds: 0,
      fatigueAccrued: 0,
    });
    expect(rec.data.visual).toMatchObject({
      phase: 'recovering',
      warmingShown: false,
    });
    // Stop keeps fatigue (only the recovery rule of a round without effort lowers it) and
    // refunds nothing.
    const busy = v7Clone(AFTER_TRIAL);
    (ledger(busy).fatigue as V7Data).seconds = 1000;
    const stopped = ok(step(busy, { ivo: act('stop') }));
    expect(fatigue(stopped)).toBe(640);
    expect(fatigue(stopped)).toBe(fatigue(step(busy).world));
    expect(actor(stopped).vitals.energy).toBe(
      actor(step(busy).world).vitals.energy,
    );
    expect(run(stopped)).toMatchObject({ status: 'stopped' });
    // A capacity limit on continue closes the run with nothing spent.
    const tired = v7Clone(AFTER_REST);
    (ledger(tired).fatigue as V7Data).seconds = 1795;
    const closed = ok(step(tired, { ivo: act('continue') }));
    expect(run(closed).status).toBe('stopped');
    expect(run(closed).stopReason).toMatch(/fatigue capacity/);
    expect(actor(closed).vitals.energy).toBe(
      actor(step(tired).world).vitals.energy,
    );
    expect(one(closed, 'capacity-exertion-interrupted').data).toMatchObject({
      capacityRule: REVISION,
      cause: 'check',
    });
    // Fatigue persists, lowered only by the round's recovery of 360 s.
    expect(fatigue(closed)).toBe(1795 - 360);
  });

  it('pauses between rounds, resumes only by a new command with fresh checks, and closes on stop, a failed check or death', () => {
    expect(run(AFTER_TRIAL)).toMatchObject({
      status: 'paused',
      movement: MODE,
      rounds: 1,
    });
    // Nothing runs by itself: a waiting round leaves the run paused and spends nothing.
    const waited = step(AFTER_TRIAL).world;
    expect(run(waited)).toMatchObject({ status: 'paused', rounds: 1 });
    expect(actor(waited).vitals.energy).toBe(actor(AFTER_TRIAL).vitals.energy);
    // Continue: a new effort round with fresh checks.
    const again = ok(step(AFTER_REST, { ivo: act('continue') }));
    expect(run(again)).toMatchObject({ status: 'paused', rounds: 3 });
    // A failed fresh check on continue closes the run free.
    const crowded = place(v7Clone(AFTER_REST), { x: 33.5, y: 28.5 }, 'wren');
    const closed = ok(step(crowded, { ivo: act('continue') }));
    expect(run(closed).status).toBe('stopped');
    expect(actor(closed).vitals.energy).toBe(
      actor(step(crowded).world).vitals.energy,
    );
    // A closed run does not resume.
    refused(closed, act('continue'), /a paused run of this operation/);
    refused(closed, act('recover'), /a paused run of this operation/);
    // Death closes an open run once, labelled.
    const dying = v7Clone(AFTER_TRIAL);
    actor(dying).vitals.health = 0;
    for (const p of V7_PACKAGES.filter((p) => p.id === LEDGER || p.id === id))
      p.onDeath?.(dying, actor(dying));
    const ended = dying.events.filter(
      (e) => e.type === 'capacity-exertion-interrupted',
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      capacityRule: REVISION,
      stopReason: 'ended by death',
      visual: { phase: 'interrupted', sustainabilityShown: false },
    });
  });

  it('reports whole-cycle balances and labels sustainability only after two qualifying cycles', () => {
    // Alternating 2.13 with rest at Ivo's round-169 conditions: the body cools over each cycle.
    let w = AFTER_REST;
    w = ok(step(w, { ivo: act('continue') }));
    w = ok(step(w, { ivo: act('recover') }));
    const even = one(
      ok(step(w, { ivo: act('evaluate') })),
      'capacity-cycle-evaluated',
    );
    const e1 = even.data.sustainedEvaluation as V7Data;
    expect(e1.candidateCycle).toBe(false);
    expect(e1.qualifyingCycles).toBe(false);
    expect(e1.sustainedLabel).toBe(
      'no sustainable unaided cycle has been established',
    );
    for (const c of e1.completeCycles as V7Data[]) {
      expect(Number(c.bodyChange)).toBeLessThan(0);
      expect(Number(c.energyChange)).toBeGreaterThan(0);
    }
    expect(e1.fatigueChangeByCycle).toEqual([0, 0]);
    expect((even.data.visual as V7Data).sustainabilityShown).toBe(false);
    // Two effort rounds of 1.86 per rest round: within one recovery round's fatigue, energy and
    // body rise over each cycle here; two such cycles are recorded as qualifying evidence only.
    let v = ok(
      step(ivo169(), {
        ivo: act('trial', { energy: 1.86, energyCeiling: 8, roundCeiling: 8 }),
      }),
    );
    for (const mode of [
      'continue',
      'recover',
      'continue',
      'continue',
      'recover',
    ])
      v = ok(
        step(v, {
          ivo: act(mode, mode === 'continue' ? { energy: 1.86 } : {}),
        }),
      );
    const done = ok(step(v, { ivo: act('evaluate') }));
    const ev = one(done, 'capacity-cycle-evaluated');
    const e2 = ev.data.sustainedEvaluation as V7Data;
    expect(e2.candidateCycle).toBe(true);
    expect(e2.qualifyingCycles).toBe(true);
    expect(e2.fatigueChangeByCycle).toEqual([0, 0]);
    expect(e2.interveningRoundsByCycle).toEqual([0, 0]);
    expect(e2.sustainedLabel as string).toMatch(
      /necessary evidence .* limited duration; not proof/,
    );
    expect(Number(e2.hungerInRecordedRounds)).toBeLessThan(0);
    for (const c of e2.completeCycles as V7Data[]) {
      expect(c.rounds).toBe(3);
      expect(Number(c.bodyChange)).toBeGreaterThan(0);
      expect(Number(c.energyChange)).toBeGreaterThan(0);
      expect(c.injured).toBe(false);
    }
    expect(ev.data.visual).toMatchObject({
      phase: 'paused',
      sustainabilityShown: true,
    });
    expect(ev.description).toMatch(/Fatigue change by cycle: \[0,0\]/);
    // The ledger's own verdict and air are reported alongside.
    expect(e2.air).toBeDefined();
    expect(e2.source).toBe('bounded-metabolic-rewarming@1');
  });

  it('leaves hunger, the vigorous intervals and the reserve-heat hooks unchanged', () => {
    // A vigorous-interval run of the ledger's own operation is the same with or without this
    // revision installed.
    const base = (revisions: string[]) => {
      let g = installed(revisions);
      for (let i = 0; i < 2; i++)
        g = step(g, {
          ivo: { interface: 'learn', args: { ability: LEDGER } },
        }).world;
      g.tick = 169;
      g.time = 544;
      place(g, IVO_PLACE);
      Object.assign(actor(g).vitals, ROUND169);
      return g;
    };
    const trial: V7Action = {
      interface: LEDGER,
      args: { mode: 'trial', energy: 2 },
    };
    const withIt = step(base([...EARLIER, REVISION]), { ivo: trial }).world,
      without = step(base(EARLIER), { ivo: trial }).world;
    expect(actor(withIt).vitals).toEqual(actor(without).vitals);
    expect(actor(withIt).extensionState[LEDGER_STATE]).toEqual(
      actor(without).extensionState[LEDGER_STATE],
    );
    expect(actor(withIt).extensionState[STATE]).toBeUndefined();
    const strip = (w: V7World) =>
      w.events
        .filter((e) => e.actor === 'ivo')
        .map((e) => ({ type: e.type, data: e.data, interface: e.interface }));
    expect(strip(withIt).slice(-3)).toEqual(strip(without).slice(-3));
    // Below 7, the automatic reserve heat of an idle round is the same with or without it.
    const cold = (revisions: string[]) => {
      const g = base(revisions);
      Object.assign(actor(g).vitals, { temperature: 6.8 });
      actor(g).mastered.push('reserve-thermoregulation');
      return step(g).world;
    };
    expect(actor(cold([...EARLIER, REVISION])).vitals).toEqual(
      actor(cold(EARLIER)).vitals,
    );
  });

  it('writes versioned event metadata, animates only a committed effort round and awards nothing', () => {
    const w = ivo169();
    const a = ok(step(w, { ivo: act('assess') }));
    const refusal = ok(step(w, { ivo: act('trial', { energy: 1.6 }) }));
    const evaluated = ok(step(AFTER_REST, { ivo: act('evaluate') }));
    const stopped = ok(step(evaluated, { ivo: act('stop') }));
    const worlds = [a, refusal, AFTER_TRIAL, AFTER_REST, evaluated, stopped];
    const all = worlds.flatMap(mine);
    expect(new Set(all.map((e) => e.type))).toEqual(
      new Set([
        ...OWN,
        ...REUSED.filter(
          (e) =>
            e !== 'capacity-exertion-interrupted' &&
            e !== 'capacity-exertion-refused',
        ),
      ]),
    );
    for (const e of all) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        actor: 'ivo',
        movement: MODE,
        sustainedMode: MODE,
        capacityRule: REVISION,
        round: e.tick,
        reward: 'none',
        sources: { conversion: 'controlled-exertion@1' },
      });
      expect(typeof e.data.outcome).toBe('string');
      const visual = e.data.visual as V7Data;
      expect(typeof visual.phase).toBe('string');
      expect(visual.animate).toBe(e.type === 'sustained-effort-started');
      expect(visual.warmingShown).toBe(
        e.type === 'capacity-effort-measured' &&
          e.data.classification === 'actual warming',
      );
      expect(visual.sustainabilityShown).toBe(false);
    }
    expect(
      Object.fromEntries(
        all.map((e) => [e.type, (e.data.visual as V7Data).phase]),
      ),
    ).toMatchObject({
      'sustained-work-assessed': 'assessing',
      'sustained-effort-started': 'exerting',
      'sustained-work-refused': 'refused',
      'capacity-effort-measured': 'exerting',
      'capacity-rest-recovered': 'recovering',
      'capacity-exertion-paused': 'paused',
      'capacity-exertion-stopped': 'completed',
    });
    const stop = one(stopped, 'capacity-exertion-stopped');
    expect(stop.data.stopReason).toMatch(/stopped by you/);
    // The experience decision: the started event never qualifies, so nothing is awarded for
    // requesting, development, assessment, learning or practice.
    for (const world of worlds) {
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
      expect(
        actor(world).wellbeing.sources.filter((s) =>
          JSON.stringify(s).includes(id),
        ),
      ).toEqual([]);
    }
    expect(actor(AFTER_TRIAL).wellbeing.mental).toBe(
      actor(step(w).world).wellbeing.mental,
    );
    const text = JSON.stringify(all);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('gives an Ivo-like person at round 169: 2.13 a round permitted, an effort round warms, a pair with rest still cools, and no sustainable cycle is claimed from assessment', () => {
    const a = one(
      ok(step(ivo169(), { ivo: act('assess') })),
      'sustained-work-assessed',
    );
    expect(a.data).toMatchObject({ permitted: 2.13, allowedNow: true });
    expect(Number(a.data.air)).toBeLessThan(5);
    const model = a.data.modelledCycle as V7Data;
    expect(Number(model.effortRoundNet)).toBeGreaterThan(0);
    expect(Number(model.effortAndRestNet)).toBeLessThan(0);
    expect((a.data.visual as V7Data).sustainabilityShown).toBe(false);
    const m = one(AFTER_TRIAL, 'capacity-effort-measured');
    expect(m.data.classification).toBe('actual warming');
    const pair = steps(AFTER_REST);
    expect(
      Number((pair[1]?.post as V7Data).body) -
        Number((pair[0]?.pre as V7Data).body),
    ).toBeLessThan(0);
  });
});
