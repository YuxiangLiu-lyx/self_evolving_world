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

const id = 'capacity-checked-stationary-exertion';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const MOVEMENT = 'vigorous-stepping-intervals';
const HEAT = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const REST: V7Action = { interface: 'rest', args: {} };
const EVENTS = [
  'capacity-exertion-assessed',
  'capacity-effort-started',
  'capacity-effort-measured',
  'capacity-rest-recovered',
  'capacity-exertion-paused',
  'capacity-cycle-evaluated',
  'capacity-exertion-stopped',
  'capacity-exertion-interrupted',
  'capacity-exertion-refused',
];
const MINE = new Set(EVENTS);
/** Events of the other workloads and conversions this operation must never run. */
const NEVER = [
  'exertion-start',
  'exertion-measurement',
  'controlled-exertion-started',
  'controlled-exertion-measured',
  'rewarming-effort-step',
  'rewarming-measured',
  'stationary-rest-measured',
  'warming-started',
];
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 168 packages registered before development-25 (up to and
 * including bounded-stationary-exertion@1). */
const EXISTING_DIGEST =
  'c4b1fad474dd7d599bc6c4c332402314884ec7b704242fc734c896a3179aedc9';
/** The same map over the first 166, as asserted by bounded-stationary-exertion@1. */
const STATIONARY_DIGEST =
  '125c15e823ad58048851b4994307ef5c9ebbf1bb8e2dd3ea52e48cade0e0f3bf';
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
];
/** Kai's archived round-149 place and vitals; nobody within 6 m, the nearest solid 1.8 m away. */
const KAI_PLACE = { x: 13.12451742, y: 12.01858844 };
const ROUND149 = {
  health: 100,
  energy: 39.6,
  satiety: 77.9,
  temperature: 7.98559636,
};
/** The capacity rule's quantities, from the 80-round day and navigate's 1.6-energy round. */
const ROUND_SECONDS = 1080;
const energyOf = (work: number) =>
  r8((1.6 * (work * 5 + (ROUND_SECONDS - work) * 0.3)) / (ROUND_SECONDS * 2.5));
const workFor = (debit: number) =>
  r8(((debit * ROUND_SECONDS * 2.5) / 1.6 - ROUND_SECONDS * 0.3) / 4.7);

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
const actor = (w: V7World, who = 'kai'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'kai') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'kai' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.kai?.success, r.outcomes.kai?.reason).toBe(true);
  expect(r.outcomes.kai?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const record = (w: V7World) => actor(w).extensionState[STATE] as V7Data;
const run = (w: V7World) => record(w).run as V7Data;
const steps = (w: V7World) => run(w).steps as V7Data[];
const fatigue = (w: V7World) => Number((record(w).fatigue as V7Data).seconds);
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNING = (() => {
  const r = step(installed(), { kai: LEARN });
  expect(r.outcomes.kai?.success).toBe(true);
  return r.world;
})();
const STUDIED = (() => {
  const r = step(LEARNING, { kai: LEARN });
  expect(r.outcomes.kai?.success).toBe(true);
  return r.world;
})();
/** Kai as at round 149 at his archived place, with the clock of round 149 (time 524). */
const KAI = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 149;
  w.time = 524;
  place(w, KAI_PLACE);
  Object.assign(actor(w).vitals, ROUND149);
  return w;
})();
const kai149 = (vitals: Partial<V7Actor['vitals']> = {}) => {
  const w = v7Clone(KAI);
  Object.assign(actor(w).vitals, vitals);
  return w;
};
/** Kai after one full effort round (2.19 energy) of a run with ceilings of 8. */
const AFTER_TRIAL = ok(
  step(kai149(), { kai: act('trial', { energyCeiling: 8, roundCeiling: 8 }) }),
);

/** A request that spends nothing and leaves the world as an idle round would, apart from its own
 * event. */
function free(w: V7World, action: V7Action, type: string, why: RegExp) {
  const r = step(w, { kai: action }),
    idle = step(w).world;
  ok(r);
  expect(types(r.world)).toEqual([type]);
  const e = one(r.world, type);
  expect(e.description).toMatch(why);
  expect(e.data).toMatchObject({ paidEnergy: 0, reward: 'none' });
  expect((e.data.visual as V7Data).animate).toBe(false);
  expect((e.data.visual as V7Data).heatShown).toBe(false);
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

describe('capacity-checked stationary exertion in ex27', () => {
  it('is registered as scoped[26] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[26]).toBe(pkg);
    expect(scoped[25]?.id).toBe('bounded-stationary-exertion');
    expect(scoped.slice(0, 26)).toEqual(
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
      'bounded-measured-exertion@1',
      'boundedCapacity',
      'boundedClass',
      'bounded-metabolic-rewarming@1',
      'rewarmingEvaluation',
      'bounded-stationary-exertion@1',
      'reserve-thermoregulation@1',
      'forest.rest',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    expect(pkg.reuse?.experiment).toMatch(/exertionHeat itself is not called/);
    for (const name of [
      'rewarmingPreview',
      'rewarmingEvaluation',
      'STATIONARY_MISSING',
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
      name: 'Capacity-checked stationary exertion',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'capacity-effort-measured',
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
    // One movement only: moderate or gentle stepping is never offered under this name.
    expect(props.movement?.enum).toEqual([MOVEMENT]);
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
    expect(ability.costs).toMatch(/Moderate stepping \(1\.6\) is unchanged/);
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
    // Every package registered before development-25, by id@version, is byte-identical.
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[167]?.id).toBe('bounded-stationary-exertion');
    expect(V7_PACKAGES[168]).toBe(pkg);
    expect(digest(168)).toBe(EXISTING_DIGEST);
    expect(digest(166)).toBe(STATIONARY_DIGEST);
  });

  it('is learned in two rounds without energy and cannot be used before it', () => {
    const before = step(installed(), { kai: act('assess') });
    expect(before.outcomes.kai?.success).toBe(false);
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
      'controlled-exertion',
      'bounded-measured-exertion',
      'bounded-metabolic-rewarming',
      'bounded-stationary-exertion',
    ])
      expect(actor(STUDIED).mastered).not.toContain(other);
    expect(actor(STUDIED, 'moss').mastered).not.toContain(id);
  });

  it('assesses for 0.2 energy with fresh readings, the envelope, a modelled preview and the derived capacity, and refuses below 15.2 energy or health 20 for free', () => {
    const w = kai149();
    const r = step(w, { kai: act('assess') }),
      idle = step(w).world;
    ok(r);
    expect(types(r.world)).toEqual(['capacity-exertion-assessed']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(r.world).vitals.temperature).toBe(
      actor(idle).vitals.temperature,
    );
    const e = one(r.world, 'capacity-exertion-assessed');
    expect(e.data).toMatchObject({
      mode: 'assess',
      paidEnergy: 0.2,
      body: ROUND149.temperature,
      satiety: ROUND149.satiety,
      air: forestClimate(r.world, KAI_PLACE).temperature,
      indoor: false,
      permitted: 2.19,
      allowedNow: true,
      failedChecks: [],
      clearance: {
        envelope: { margin: 0.5, result: 'clear now' },
        stepping: { margin: 0.3, result: 'clear now' },
      },
      recovery: { handler: 'forest.rest', revision: 'foundation-forest@1' },
      priorFindings: { source: 'bounded-stationary-exertion@1' },
    });
    expect((e.data.priorFindings as V7Data).missing).toMatch(
      /work-capacity rule/,
    );
    // The preview of this round without effort is the ordinary update that happened; it is
    // labelled modelled, and so is the effort-round preview.
    const preview = e.data.preview as V7Data;
    expect(preview.ordinary).toBe(actor(idle).vitals.temperature);
    expect(preview.label).toMatch(/^modelled/);
    expect((e.data.modelledRound as V7Data).label).toMatch(
      /^modelled, not observed/,
    );
    expect((e.data.modelledRound as V7Data).heat).toBe(r8(2.19 * HEAT));
    expect((e.data.visual as V7Data).state).toBe('assessed');
    // An assessment writes no record and no knowledge: it is dated evidence, not clearance.
    expect(actor(r.world).extensionState[STATE]).toBeUndefined();
    expect(actor(r.world).memory.knowledge).toEqual(
      actor(idle).memory.knowledge,
    );
    const edge = step(kai149({ energy: 15.2 }), { kai: act('assess') });
    expect(types(ok(edge))).toEqual(['capacity-exertion-assessed']);
    expect(actor(edge.world).vitals.energy).toBeCloseTo(15, 8);
    free(
      kai149({ energy: 15.19 }),
      act('assess'),
      'capacity-exertion-refused',
      /at least 15\.2 energy/,
    );
    free(
      kai149({ health: 19 }),
      act('assess'),
      'capacity-exertion-refused',
      /health at least 20/,
    );
  });

  it('derives the permitted debit from the round duration, the work and rest schedule, the cadence, the envelope and fatigue, with cited bases labelled as assumptions', () => {
    const e = one(
      ok(step(kai149(), { kai: act('assess') })),
      'capacity-exertion-assessed',
    );
    const c = e.data.capacity as V7Data;
    expect(c).toMatchObject({
      movement: MOVEMENT,
      roundSeconds: ROUND_SECONDS,
      reference: { walkingRound: 1.6 },
      schedule: {
        bouts: 6,
        boutSeconds: 180,
        workSeconds: 120,
        standSeconds: 60,
        roundWorkSeconds: 720,
        standingRemainder: 0,
      },
      cadence: { maximum: 130, moderate: 100, stepsAtMost: 1560 },
      intensity: { bouts: 6, standing: 1.3, walking: 3.5 },
      envelope: { clearance: 0.5 },
      fatigue: { seconds: 0, limit: 1800, room: 1800, recoveryPerRound: 360 },
      workSecondsAllowed: 720,
      fullRoundEnergy: energyOf(720),
      minimum: 1.61,
      leastWorkSeconds: workFor(1.61),
      permitted: 2.19,
      available: true,
    });
    expect(energyOf(720)).toBeCloseTo(2.19733333, 8);
    // 1.6 x (720 x 5 + 360 x 0.3) / (1080 x 2.5), rounded down to 0.01.
    expect(c.derivation).toMatch(/1\.6 x \(W x 5 \+ \(1080 - W\) x 0\.3\)/);
    const basis = c.basis as V7Data;
    expect(basis.walking).toMatch(/Compendium.*17190.*3\.5 MET/);
    expect(basis.standing).toMatch(/07040.*1\.3 MET/);
    expect(basis.cadence).toMatch(/Tudor-Locke.*100 steps\/min.*130/);
    expect(basis.limit).toMatch(/not a measured limit/);
    expect((basis.assumptions as string[]).join(' ')).toMatch(
      /map's scale.*expenditure above rest.*1080 s.*6 MET.*2:1.*limit 1800 s.*0\.5 m/,
    );
  });

  it('pays exactly the permitted debit once and adds its heat once, after the ordinary update, without any other workload or warming hook', () => {
    const w = kai149();
    const idle = step(w).world;
    const r = AFTER_TRIAL;
    expect(types(r)).toEqual([
      'capacity-effort-started',
      'capacity-effort-measured',
      'capacity-exertion-paused',
    ]);
    // Exactly the debit; the heat 2.19 x 0.35/3 on top of the same round without effort.
    expect(actor(r).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 2.19,
      8,
    );
    expect(actor(r).vitals.temperature).toBeCloseTo(
      actor(idle).vitals.temperature + r8(2.19 * HEAT),
      7,
    );
    expect(actor(r).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(actor(r).vitals.health).toBe(100);
    expect(actor(r).position).toEqual(KAI_PLACE);
    expect(r.events.filter((e) => NEVER.includes(e.type))).toEqual([]);
    expect(r.events.filter((e) => e.type === 'rested')).toEqual([]);
    const s = steps(r)[0] as V7Data;
    expect(s).toMatchObject({
      kind: 'effort',
      debit: 2.19,
      credit: 0,
      heat: r8(2.19 * HEAT),
      capped: false,
      reserveHeat: 0,
      ordinary: actor(idle).vitals.temperature,
      classification: 'actual warming',
      healthChange: 0,
      references: {
        revision: REVISION,
        conversion: 'controlled-exertion@1',
        cycleRules: 'bounded-metabolic-rewarming@1',
      },
      pre: { body: ROUND149.temperature, energy: 39.6 },
      fatigue: { before: 0, after: workFor(2.19), workSeconds: workFor(2.19) },
    });
    expect((s.contributions as V7Data).residual).toBe(0);
    expect((s.contributions as V7Data).hunger).toBe(-0.9);
    const start = one(r, 'capacity-effort-started');
    expect(start.data).toMatchObject({
      paidEnergy: 2.19,
      disclosed: {
        debit: 2.19,
        bouts: 6,
        cadenceAtMost: 130,
        workSeconds: workFor(2.19),
      },
      visual: {
        state: 'effort',
        animate: true,
        motion: 'vigorous stepping in place',
        displacement: 0,
      },
    });
    const m = one(r, 'capacity-effort-measured');
    expect(m.data).toMatchObject({
      exertionHeat: r8(2.19 * HEAT),
      capLimitedHeat: 0,
      reserveHeat: 0,
      ordinaryCounterfactual: actor(idle).vitals.temperature,
      classification: 'actual warming',
      outcome: 'actual warming',
      visual: { animate: false, heatShown: true, cycleBadge: false },
    });
    expect(record(r)).toMatchObject({
      run: { status: 'paused', rounds: 1, energyDebited: 2.19 },
    });
    // A requested smaller debit costs exactly that debit (rounded down to 0.01).
    const small = ok(step(kai149(), { kai: act('trial', { energy: 1.759 }) }));
    expect(actor(small).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 1.75,
      8,
    );
    expect(fatigue(small)).toBe(workFor(1.75));
  });

  it('limits the heat at 34 and reports the cap-limited part separately', () => {
    const w = kai149({ temperature: 33.9 });
    const dev = w.config.development;
    if (!dev) throw new Error('Missing development configuration.');
    // Warm the air to the body, so the ordinary update leaves it near 33.9.
    dev.climateOffset += 33.9 - forestClimate(w, KAI_PLACE).temperature;
    const r = ok(step(w, { kai: act('trial', { energy: 1.61 }) }));
    const m = one(r, 'capacity-effort-measured');
    const heat = Number(m.data.exertionHeat);
    expect(heat).toBeLessThan(r8(1.61 * HEAT));
    expect(Number(m.data.capLimitedHeat)).toBeCloseTo(
      r8(1.61 * HEAT) - heat,
      7,
    );
    expect((m.data.step as V7Data).capped).toBe(true);
    expect(actor(r).vitals.temperature).toBe(34);
    expect(types(r)).toContain('capacity-exertion-interrupted');
    expect(run(r).stopReason).toMatch(/body outside 7 to 34/);
  });

  it('keeps a persistent bounded fatigue state: it limits rounds, only its recovery rule lowers it, and stopping does not reset it', () => {
    const first = workFor(2.19);
    expect(fatigue(AFTER_TRIAL)).toBe(first);
    // A second effort round straight away is allowed (1434.7 of 1800 s).
    const second = ok(step(AFTER_TRIAL, { kai: act('continue') }));
    expect(fatigue(second)).toBe(r8(2 * first));
    expect(run(second)).toMatchObject({ status: 'paused', rounds: 2 });
    // A third is refused before cost by the fatigue capacity; the run stays paused.
    const third = free(
      second,
      act('continue'),
      'capacity-exertion-refused',
      /fatigue capacity: 365\.26595744 s of vigorous bouts left/,
    );
    expect(third.data).toMatchObject({ status: 'paused', debit: 0 });
    // Stopping closes the run for free and leaves fatigue where it is; a wait round after it
    // recovers 360 s by the rule.
    const stopped = ok(step(second, { kai: act('stop') }));
    expect(types(stopped)).toEqual(['capacity-exertion-stopped']);
    expect(run(stopped)).toMatchObject({ status: 'stopped', rounds: 2 });
    expect(fatigue(stopped)).toBe(r8(2 * first - 360));
    let w = stopped;
    for (let i = 0; i < 2; i += 1) w = step(w).world;
    expect(fatigue(w)).toBe(r8(2 * first - 3 * 360));
    expect((record(w).fatigue as V7Data).recoveredTotal).toBe(3 * 360);
    w = step(w).world;
    // Bounded below by 0: the last round recovers only what was left.
    expect(fatigue(w)).toBe(0);
    expect((record(w).fatigue as V7Data).recoveredTotal).toBe(r8(2 * first));
    expect(types(w)).toEqual([]);
    // Fatigue left by an earlier run lowers the permitted debit of a new one: at 1200 s, 600 s
    // of bouts remain, so 1.86 energy at most.
    const tired = v7Clone(stopped);
    (record(tired).fatigue as V7Data).seconds = 1200;
    const a = one(
      ok(step(tired, { kai: act('assess') })),
      'capacity-exertion-assessed',
    );
    // The round's own recovery comes after the assessment.
    expect(a.data.permitted).toBe(1.86);
    expect(energyOf(600)).toBeCloseTo(1.86311111, 8);
    const over = free(
      tired,
      act('trial', { energy: 1.87 }),
      'capacity-exertion-refused',
      /the permitted debit now: at most 1\.86 \(asked 1\.87\)/,
    );
    expect(over.data.debit).toBe(0);
  });

  it('refuses every unsafe or out-of-rule round before any cost, and never runs or relabels moderate stepping', () => {
    const w = kai149();
    for (const [vitals, why] of [
      [{ health: 19 }, /health at least 20/],
      [{ temperature: 6.9 }, /body at least 7 and below 34/],
      [{ temperature: 34 }, /body at least 7 and below 34/],
      [{ satiety: 0 }, /satiety above 0/],
      [{ energy: 17 }, /at least 15 energy kept after the 2\.19 debit/],
    ] as const)
      free(kai149(vitals), act('trial'), 'capacity-exertion-refused', why);
    // A chosen higher floor is kept.
    free(
      w,
      act('trial', { floor: 38 }),
      'capacity-exertion-refused',
      /at least 38 energy kept/,
    );
    // Moderate stepping's 1.6 is not this workload; above the permitted debit is refused.
    free(
      w,
      act('trial', { energy: 1.6 }),
      'capacity-exertion-refused',
      /at least 1\.61 .*moderate stepping, bounded-measured-exertion@1's, not relabelled/,
    );
    free(
      w,
      act('trial', { energy: 2.5 }),
      'capacity-exertion-refused',
      /the permitted debit now: at most 2\.19 \(asked 2\.5\)/,
    );
    free(
      w,
      act('trial', { energy: 2.19, energyCeiling: 2 }),
      'capacity-exertion-refused',
      /within the energy ceiling 2/,
    );
    free(
      w,
      act('trial', { goal: 7 }),
      'capacity-exertion-refused',
      /a goal above your body now/,
    );
    // The larger envelope: someone 0.85 m away (centre to centre) leaves 0.3 m stepping room
    // but not 0.5 m.
    const crowded = place(
      kai149(),
      { x: KAI_PLACE.x + 0.85, y: KAI_PLACE.y },
      'moss',
    );
    const c = free(
      crowded,
      act('trial'),
      'capacity-exertion-refused',
      /free room of 0\.5 m for the stepping envelope: Moss is within 0\.5 m/,
    );
    expect(c.data.failedChecks).toHaveLength(1);
    const assessed = one(
      ok(step(crowded, { kai: act('assess') })),
      'capacity-exertion-assessed',
    );
    expect(assessed.data.clearance).toMatchObject({
      envelope: { result: 'Moss is within 0.5 m of your body' },
      stepping: { result: 'clear now' },
    });
    // No stepping while lying in a lean-to: a marked occupancy is read by the envelope check (in
    // a world without assemble-weather-shelter@1, whose own code would maintain a real one).
    let lying = installed([
      ...EARLIER.filter((r) => r !== 'assemble-weather-shelter@1'),
      REVISION,
    ]);
    lying = step(step(lying, { kai: LEARN }).world, { kai: LEARN }).world;
    lying.tick = 149;
    lying.time = 524;
    place(lying, KAI_PLACE);
    Object.assign(actor(lying).vitals, ROUND149);
    lying.objects.push({
      id: 'test-lean-to',
      kind: 'weather-lean-to',
      spatial: {
        x: 2,
        y: 2,
        angle: 0,
        shape: { kind: 'circle', radius: 0.1 },
        solid: false,
        interaction: 0,
        entrances: [],
      },
      data: { occupants: ['kai'] },
    } as unknown as V7World['objects'][number]);
    free(
      lying,
      act('trial'),
      'capacity-exertion-refused',
      /lying in a lean-to, which has no standing height/,
    );
    // The next ordinary update predicted below 7 refuses before any heat.
    free(
      kai149({ temperature: 7.05 }),
      act('trial'),
      'capacity-exertion-refused',
      /next ordinary update is predicted below 7/,
    );
    // Other movements fail on the declared schema before the handler; nothing is spent.
    for (const args of [{ movement: 'stepping' }, { roundCeiling: 9 }]) {
      const r = step(w, { kai: act('trial', args) }),
        idle = step(w).world;
      expect(r.outcomes.kai?.success).toBe(false);
      expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
    }
    // An open run must be continued, recovered or stopped first.
    free(
      AFTER_TRIAL,
      act('trial'),
      'capacity-exertion-refused',
      /is still open/,
    );
    // continue, recover and evaluate without a run spend nothing.
    free(w, act('continue'), 'capacity-exertion-refused', /a paused run/);
    free(w, act('recover'), 'capacity-exertion-refused', /a paused run/);
  });

  it('recovers through the real rest once inside a run and evaluates cycles from observed records only', () => {
    const r = step(AFTER_TRIAL, { kai: act('recover') }),
      plain = step(AFTER_TRIAL, { kai: REST }).world;
    ok(r);
    // The same vitals as rest itself: rest ran once; fatigue recovered by its rule.
    expect(actor(r.world).vitals).toEqual(actor(plain).vitals);
    expect(
      r.world.events.filter((e) => e.type === 'rested' && e.actor === 'kai'),
    ).toHaveLength(1);
    expect(types(r.world)).toEqual([
      'capacity-rest-recovered',
      'capacity-exertion-paused',
    ]);
    expect(fatigue(r.world)).toBe(r8(workFor(2.19) - 360));
    const s = steps(r.world)[1] as V7Data;
    expect(s).toMatchObject({
      kind: 'recovery',
      debit: 0,
      heat: 0,
      references: { handler: 'forest.rest', revision: 'foundation-forest@1' },
      classification: 'cooling',
      fatigue: { after: r8(workFor(2.19) - 360) },
    });
    expect(Number(s.credit)).toBeCloseTo(
      actor(plain).vitals.energy - actor(AFTER_TRIAL).vitals.energy,
      8,
    );
    const rec = one(r.world, 'capacity-rest-recovered');
    expect(rec.data.visual).toMatchObject({
      state: 'recovered',
      animate: false,
      heatShown: false,
    });
    // Two complete effort and rest cycles, then the evaluation from the records.
    let w = ok(step(r.world, { kai: act('continue') }));
    w = ok(step(w, { kai: act('recover') }));
    const before = actor(w).vitals;
    const e = step(w, { kai: act('evaluate') }),
      idle = step(w).world;
    ok(e);
    expect(actor(e.world).vitals).toEqual(actor(idle).vitals);
    expect(before.energy).toBe(actor(idle).vitals.energy);
    const ev = one(e.world, 'capacity-cycle-evaluated');
    const evaluation = ev.data.evaluation as V7Data;
    expect(evaluation).toMatchObject({
      observedRounds: 4,
      effortRounds: 2,
      recoveryRounds: 2,
      energyDebits: 4.38,
      source: 'bounded-metabolic-rewarming@1',
      hungerInRecordedRounds: -3.6,
      satietyGainedBetweenRounds: 0,
    });
    expect(evaluation.completeCycles).toHaveLength(2);
    // Each cycle warms in its effort round and cools more in its rest round: no candidate.
    for (const c of evaluation.completeCycles as V7Data[]) {
      expect(Number(c.bodyChange)).toBeLessThan(0);
      expect(c.injured).toBe(false);
    }
    expect(evaluation.candidateCycle).toBe(false);
    expect(evaluation.verdict).toMatch(/the body cooled over a cycle/);
    expect(evaluation.sustainability).toBe('not established');
    expect(ev.data).toMatchObject({
      paidEnergy: 0,
      outcome: 'none',
      visual: { cycleBadge: false, animate: false },
    });
  });

  it('runs one atomic round per command, pauses, closes at its ceilings and on stop rules, and never repeats by itself', () => {
    // A paused run adds nothing on a wait round: no event, no debit beyond an idle round.
    const quiet = step(AFTER_TRIAL).world;
    expect(types(quiet)).toEqual([]);
    expect(steps(quiet)).toEqual(steps(AFTER_TRIAL));
    expect(actor(quiet).vitals.energy).toBe(actor(AFTER_TRIAL).vitals.energy);
    // The round ceiling completes the run.
    const once = ok(step(kai149(), { kai: act('trial', { roundCeiling: 1 }) }));
    expect(types(once)).toEqual([
      'capacity-effort-started',
      'capacity-effort-measured',
      'capacity-exertion-stopped',
    ]);
    expect(run(once)).toMatchObject({
      status: 'completed',
      stopReason: 'the round ceiling of 1 was reached',
    });
    // The energy ceiling refuses a round without closing the run.
    const capped = ok(
      step(kai149(), { kai: act('trial', { energyCeiling: 4 }) }),
    );
    const refused = free(
      capped,
      act('continue'),
      'capacity-exertion-refused',
      /within the energy ceiling 4 \(2\.19 used\)/,
    );
    expect(refused.data.status).toBe('paused');
    // A failed fresh check on continue closes the run at no cost.
    const cold = v7Clone(AFTER_TRIAL);
    actor(cold).vitals.temperature = 6.95;
    const closed = step(cold, { kai: act('continue') }),
      idle = step(cold).world;
    ok(closed);
    expect(types(closed.world)).toEqual(['capacity-exertion-interrupted']);
    expect(actor(closed.world).vitals).toEqual(actor(idle).vitals);
    expect(run(closed.world).stopReason).toMatch(
      /fresh check failed: body at least 7/,
    );
    // A non-warming effort round closes the run: a warm body cools faster than 2.19 heats it.
    const warm = ok(step(kai149({ temperature: 30 }), { kai: act('trial') }));
    expect(types(warm)).toEqual([
      'capacity-effort-started',
      'capacity-effort-measured',
      'capacity-exertion-interrupted',
    ]);
    expect(run(warm).stopReason).toMatch(/a non-warming effort round/);
    const m = one(warm, 'capacity-effort-measured');
    expect(m.data.classification).toBe('reduced cooling');
    expect((m.data.visual as V7Data).warmingShown).toBe(false);
    // A new trial opens a new run; the closed one stays as an earlier observation; nothing is
    // refunded, and fatigue carries over.
    const again = ok(step(once, { kai: act('trial', { energy: 1.7 }) }));
    expect(record(again).earlier as V7Data[]).toHaveLength(1);
    expect((record(again).earlier as V7Data[])[0]).toMatchObject({
      status: 'completed',
    });
    expect(fatigue(again)).toBe(r8(workFor(2.19) - 0 + workFor(1.7)));
    // Death closes an open run once, as an interruption.
    const pkg = pkgOf();
    const dying = v7Clone(AFTER_TRIAL);
    pkg.onDeath?.(dying, actor(dying));
    pkg.onDeath?.(dying, actor(dying));
    expect(
      dying.events.filter((e) => e.type === 'capacity-exertion-interrupted'),
    ).toHaveLength(1);
    expect(run(dying)).toMatchObject({
      status: 'stopped',
      stopReason: 'ended by death',
    });
  });

  it('writes versioned event metadata, animates only a performed effort round, shows refusals by reason and awards nothing', () => {
    const w = kai149();
    const a = ok(step(w, { kai: act('assess') }));
    const refusal = ok(step(w, { kai: act('trial', { energy: 1.6 }) }));
    const rest = ok(step(AFTER_TRIAL, { kai: act('recover') }));
    const evaluated = ok(step(rest, { kai: act('evaluate') }));
    const stopped = ok(step(evaluated, { kai: act('stop') }));
    const worlds = [a, refusal, AFTER_TRIAL, rest, evaluated, stopped];
    const all = worlds.flatMap(mine);
    expect(new Set(all.map((e) => e.type))).toEqual(
      new Set(EVENTS.filter((e) => e !== 'capacity-exertion-interrupted')),
    );
    for (const e of all) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        workloadRevision: REVISION,
        actor: 'kai',
        movement: MOVEMENT,
        location: e.position,
        round: e.tick,
        reward: 'none',
        sources: {
          conversion: 'controlled-exertion@1',
          moderateStepping: 'bounded-measured-exertion@1',
          cycles: 'bounded-metabolic-rewarming@1',
          priorFindings: 'bounded-stationary-exertion@1',
          reserveHeat: 'reserve-thermoregulation@1',
        },
        visual: { component: id, cycleBadge: false },
      });
      expect(typeof e.data.outcome).toBe('string');
      expect((e.data.visual as V7Data).animate).toBe(
        e.type === 'capacity-effort-started',
      );
      if (e.type !== 'capacity-effort-measured')
        expect((e.data.visual as V7Data).heatShown).toBe(false);
    }
    const r = one(refusal, 'capacity-exertion-refused');
    expect((r.data.visual as V7Data).reason).toMatch(/at least 1\.61/);
    expect(r.data).toMatchObject({ outcome: 'refused', exertionHeat: 0 });
    // The experience decision: the per-ability practice rule exists but never fires (its
    // evidence never qualifies and body heat is no changed output); no information or mood.
    expect(
      a.satisfaction.some(
        (s) => s.id === `practice:${id}` && s.event === 'practice-confirmed',
      ),
    ).toBe(true);
    for (const world of worlds) {
      expect(
        world.events.filter(
          (e) =>
            e.actor === 'kai' &&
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
    const idle = step(w).world;
    expect(actor(AFTER_TRIAL).wellbeing.mental).toBe(
      actor(idle).wellbeing.mental,
    );
    const text = JSON.stringify(all);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('gives Kai as at round 149: 2.19 energy a round is permitted, an effort round warms him, and alternating with rest is measured, not called sustainable', () => {
    const a = one(
      ok(step(kai149(), { kai: act('assess') })),
      'capacity-exertion-assessed',
    );
    expect(a.data).toMatchObject({
      permitted: 2.19,
      allowedNow: true,
      energy: 39.4,
      body: ROUND149.temperature,
    });
    expect(Number(a.data.air)).toBeLessThan(5);
    const preview = a.data.preview as V7Data;
    expect(Number(preview.change)).toBeLessThan(-0.1);
    expect(preview.coldDamagePredicted).toBe(false);
    const s = steps(AFTER_TRIAL)[0] as V7Data;
    expect(Number(s.netChange)).toBeGreaterThan(0.08);
    expect(Number(s.versusOrdinary)).toBeCloseTo(r8(2.19 * HEAT), 7);
    expect(s.classification).toBe('actual warming');
    expect(actor(AFTER_TRIAL).vitals.energy).toBeCloseTo(37.41, 8);
    // Kai's berries are never eaten: his stacks are unchanged.
    const idle = step(kai149()).world;
    expect(AFTER_TRIAL.stacks.filter((x) => x.owner === 'kai')).toEqual(
      idle.stacks.filter((x) => x.owner === 'kai'),
    );
  });
});
