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

const id = 'bounded-metabolic-rewarming';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
/** controlled-exertion@1's conversion: 0.35 for 3 energy. */
const HEAT = 0.35 / 3;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'rewarming-assessed',
  'rewarming-effort-step',
  'rewarming-recovery-step',
  'rewarming-measured',
  'rewarming-paused',
  'rewarming-stopped',
  'rewarming-refused',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 165 packages registered before development-23 (up to and
 * including audible-vocal-signal@1). */
const EXISTING_DIGEST =
  '61ea3e7dc95c1e14227fc082030604919b497334736b8036a2d1003cda2a915e';
/** The same map over the first 164, as asserted by audible-vocal-signal@1. */
const VOCAL_DIGEST =
  'f668f3c125022e165c8ac7d61cb12f326f3887912ec136d95260e3ba4ff8137c';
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
];
/** Ivo's reported place and round-145 vitals; Wren's place; Ivo's archived place 0.56 m away. */
const IVO_PLACE = { x: 32.8, y: 29.2 };
const WREN_PLACE = { x: 33.5, y: 28.5 };
const ARCHIVED_PLACE = { x: 32.94452122, y: 28.41316227 };
const ROUND145 = {
  health: 100,
  energy: 33.99579092,
  satiety: 67.1,
  temperature: 8.55302507,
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
const trial = (workload: string, args: V7Data = {}) =>
  act('trial', { workload, ...args });
const run = (w: V7World) => actor(w).extensionState[STATE] as V7Data;
const steps = (w: V7World) => run(w).steps as V7Data[];
const lastStep = (w: V7World) => steps(w).at(-1) as V7Data;
const evaluation = (w: V7World) =>
  mine(w).findLast((e) => e.data.evaluation)?.data.evaluation as V7Data;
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
/** Ivo as at round 145 at his reported place, Wren 0.99 m away at hers, everyone else far; the
 * clock set to round 145's (time 520), so the next round has round 146's cold air. */
const IVO = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 145;
  w.time = 520;
  place(w, IVO_PLACE);
  Object.assign(actor(w).vitals, ROUND145);
  place(w, WREN_PLACE, 'wren');
  return w;
})();
const ivo145 = (vitals: Partial<V7Actor['vitals']> = {}) => {
  const w = v7Clone(IVO);
  Object.assign(actor(w).vitals, vitals);
  return w;
};
/** The same world where the actor has mastered an underlying operation, to run it directly. */
const direct = (w: V7World, ability: string) => {
  const g = v7Clone(w);
  actor(g).mastered.push(ability);
  return g;
};

/** A refused request spends nothing and leaves the world as an idle round would, apart from its
 * own refusal event. */
function refused(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { ivo: action }),
    idle = step(w).world;
  ok(r);
  expect(types(r.world)).toEqual(['rewarming-refused']);
  const e = one(r.world, 'rewarming-refused');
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
    r.world.events.filter((e) =>
      ['exertion-start', 'controlled-exertion-started', 'rested'].includes(
        e.type,
      ),
    ),
  ).toEqual([]);
  return e;
}

describe('bounded metabolic rewarming in ex27', () => {
  it('is registered as scoped[23] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[23]).toBe(pkg);
    expect(scoped[22]?.id).toBe('audible-vocal-signal');
    expect(scoped.slice(0, 23)).toEqual(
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
      'long.controlled-exertion',
      'exertionHeat',
      'bounded-measured-exertion@1',
      'long.bounded-measured-exertion',
      'boundedExertionHeat',
      'boundedClass',
      'reserve-thermoregulation@1',
      'forest.rest',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'LONG_EX27_EXERTION',
      'room',
      'LONG_EX27_BOUNDED_EXERTION',
      'boundedCapacity',
      'boundedRecord',
      'thermoRecord',
      'FOREST_BASE forest.rest',
      'forestPhysiology on discarded copies',
      'v7Spend',
      'openRemember',
      'forestEvent',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.reuse?.description).toMatch(/nothing is copied/);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded metabolic rewarming',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'rewarming-measured',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual([
      'assess',
      'trial',
      'continue',
      'recover',
      'stop',
    ]);
    // Only implemented workloads: no higher-output or shivering mode is offered.
    expect(props.workload?.enum).toEqual([
      'gentle-limbs',
      'gentle-stepping',
      'moderate-stepping',
    ]);
    expect(JSON.stringify(props)).not.toMatch(/shiver|high|vigorous|intens/i);
    expect(ability.costs).toMatch(
      /No higher-output or shivering work is implemented/,
    );
    expect(props.roundCeiling).toEqual({
      type: 'integer',
      minimum: 1,
      maximum: 8,
    });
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
    // Every package registered before development-23, by id@version, is byte-identical.
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[164]?.id).toBe('audible-vocal-signal');
    expect(V7_PACKAGES[165]).toBe(pkg);
    expect(digest(165)).toBe(EXISTING_DIGEST);
    expect(digest(164)).toBe(VOCAL_DIGEST);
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

  it('assesses for 0.2 energy with the real limits, fresh readings, a preview that matches the ordinary update and clearance through room, and refuses below 10.2 energy or health 20 for free', () => {
    const w = ivo145();
    const r = step(w, { ivo: act('assess') }),
      idle = step(w).world;
    ok(r);
    expect(types(r.world)).toEqual(['rewarming-assessed']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(r.world).vitals.temperature).toBe(
      actor(idle).vitals.temperature,
    );
    expect(actor(r.world).position).toEqual(IVO_PLACE);
    const e = one(r.world, 'rewarming-assessed');
    const air = forestClimate(r.world, IVO_PLACE).temperature;
    expect(e.data).toMatchObject({
      mode: 'assess',
      paidEnergy: 0.2,
      body: ROUND145.temperature,
      air,
      indoor: false,
      allowedNow: ['gentle-limbs', 'gentle-stepping', 'moderate-stepping'],
      recovery: { handler: 'forest.rest', revision: 'foundation-forest@1' },
    });
    expect(air).toBeLessThan(5);
    // The preview of this round without a workload is the ordinary update that happened.
    expect((e.data.preview as V7Data).ordinary).toBe(
      actor(idle).vitals.temperature,
    );
    const workloads = e.data.workloads as Record<string, V7Data>;
    expect(workloads['gentle-limbs']).toMatchObject({
      operation: 'controlled-exertion@1',
      handler: 'long.controlled-exertion',
      energyPerRound: { min: 0.25, max: 1 },
      keeps: 10,
      needsBefore: 11,
      clearanceMargin: 0.15,
      clearance: 'clear now',
      previewClass: 'preview only: reduced cooling',
    });
    expect(workloads['moderate-stepping']).toMatchObject({
      operation: 'bounded-measured-exertion@1',
      handler: 'long.bounded-measured-exertion',
      energyPerRound: { min: 0.01, max: 1.6 },
      keeps: 15,
      clearanceMargin: 0.3,
      heatAtMost: 0.18666667,
      previewClass: 'preview only: actual warming',
    });
    expect((e.data.unavailable as V7Data).higherOutput).toMatch(
      /not implemented.*development dependency, not proof/,
    );
    expect((e.data.unavailable as V7Data)['moderate-limbs']).toMatch(
      /no expenditure rate for limb movement/,
    );
    expect(e.description).toMatch(
      /Higher-output or shivering work is not implemented/,
    );
    // Only an unverified evidence report: no exertion, no run, no confirmed information.
    expect(
      actor(r.world).memory.knowledge?.[`${id}:assessment`]?.verified,
    ).toBe(false);
    expect(actor(r.world).extensionState[STATE]).toBeUndefined();
    expect(
      r.world.events.filter((e) =>
        ['information-confirmed', 'exertion-start', 'rested'].includes(e.type),
      ),
    ).toEqual([]);
    // 10.2 is enough (10 kept); 10.19 and health 19 are refused before cost.
    const edge = step(ivo145({ energy: 10.2 }), { ivo: act('assess') });
    expect(types(ok(edge))).toEqual(['rewarming-assessed']);
    expect(actor(edge.world).vitals.energy).toBeCloseTo(10, 8);
    refused(ivo145({ energy: 10.19 }), act('assess'), /at least 10\.2 energy/);
    refused(ivo145({ health: 19 }), act('assess'), /health at least 20/);
  });

  it('runs each gentle workload through controlled-exertion@1 once: the same costs and heat as that operation run directly, heat applied exactly once', () => {
    for (const movement of ['limbs', 'stepping']) {
      const w = ivo145();
      const r = step(w, { ivo: trial(`gentle-${movement}`) }),
        idle = step(w).world,
        own = step(direct(w, 'controlled-exertion'), {
          ivo: {
            interface: 'controlled-exertion',
            args: { mode: 'trial', movement },
          },
        }).world;
      ok(r);
      expect(actor(r.world).vitals).toEqual(actor(own).vitals);
      expect(actor(r.world).vitals.energy).toBeCloseTo(ROUND145.energy - 1, 8);
      expect(actor(r.world).vitals.temperature).toBeCloseTo(
        actor(idle).vitals.temperature + HEAT,
        8,
      );
      // The underlying operation ran once: its own start, measurement and completion.
      expect(
        r.world.events
          .filter((e) => e.type.startsWith('controlled-exertion-'))
          .map((e) => e.type),
      ).toEqual([
        'controlled-exertion-started',
        'controlled-exertion-measured',
        'controlled-exertion-completed',
      ]);
      const s = lastStep(r.world);
      expect(s).toMatchObject({
        kind: 'effort',
        debit: 1,
        heat: 0.11666667,
        reserveHeat: 0,
        ordinary: actor(idle).vitals.temperature,
        classification: 'reduced cooling',
        references: {
          operation: 'controlled-exertion',
          handler: 'long.controlled-exertion',
          revision: 'controlled-exertion@1',
          bodyUpdate: 'foundation-forest@1',
          controller: REVISION,
        },
      });
      expect((s.contributions as V7Data).residual).toBe(0);
      expect((s.contributions as V7Data).hunger).toBe(-0.9);
    }
  });

  it('runs moderate stepping through bounded-measured-exertion@1 once at 1.6 energy: the same result as that operation directly, actual warming in this air', () => {
    const w = ivo145();
    const r = step(w, { ivo: trial('moderate-stepping') }),
      idle = step(w).world,
      own = step(direct(w, 'bounded-measured-exertion'), {
        ivo: {
          interface: 'bounded-measured-exertion',
          args: { mode: 'trial', movement: 'stepping', energy: 1.6 },
        },
      }).world;
    ok(r);
    expect(actor(r.world).vitals).toEqual(actor(own).vitals);
    expect(actor(r.world).vitals.energy).toBeCloseTo(ROUND145.energy - 1.6, 8);
    expect(actor(r.world).vitals.temperature).toBeCloseTo(
      actor(idle).vitals.temperature + 1.6 * HEAT,
      8,
    );
    expect(actor(r.world).position).toEqual(IVO_PLACE);
    expect(
      r.world.events.filter((e) => e.type === 'exertion-measurement'),
    ).toHaveLength(1);
    expect(types(r.world)).toEqual([
      'rewarming-effort-step',
      'rewarming-measured',
      'rewarming-paused',
    ]);
    const s = lastStep(r.world);
    expect(s).toMatchObject({
      debit: 1.6,
      heat: 0.18666667,
      capped: false,
      classification: 'actual warming',
      references: {
        handler: 'long.bounded-measured-exertion',
        revision: 'bounded-measured-exertion@1',
      },
    });
    expect(Number(s.netChange)).toBeGreaterThan(0.02);
    expect(Number(s.netChange)).toBeLessThan(0.03);
    expect(run(r.world)).toMatchObject({
      status: 'paused',
      rounds: 1,
      energyDebited: 1.6,
      pending: null,
    });
    // A smaller chosen debit is honoured and rounded down to 0.01.
    const small = step(w, {
      ivo: trial('moderate-stepping', { energy: 1.237 }),
    });
    expect(lastStep(ok(small)).debit).toBe(1.23);
  });

  it('refuses before any cost: reserve, satiety, health, temperature, a predicted crossing of 7, clearance, ranges, ceilings, goal, invalid references and an open run', () => {
    refused(
      ivo145({ energy: 16.5 }),
      trial('moderate-stepping'),
      /at least 15 energy kept after the 1\.6 debit/,
    );
    refused(
      ivo145({ energy: 10.9 }),
      trial('gentle-limbs', { energy: 0.5 }),
      /at least 11 energy before a gentle round/,
    );
    refused(ivo145({ satiety: 0 }), trial('gentle-limbs'), /satiety above 0/);
    refused(
      ivo145({ health: 19 }),
      trial('gentle-limbs'),
      /health at least 20/,
    );
    refused(
      ivo145({ temperature: 6.9 }),
      trial('moderate-stepping'),
      /body at least 7 and below 34/,
    );
    refused(
      ivo145({ temperature: 34 }),
      trial('gentle-limbs'),
      /body at least 7 and below 34/,
    );
    // 7.1 passes the body check, but this air takes it below 7 before any workload heat.
    const near = refused(
      ivo145({ temperature: 7.1 }),
      trial('moderate-stepping'),
      /predicted to take the body below 7 before any workload heat/,
    );
    expect(near.data.failedChecks).toHaveLength(1);
    // Wren 0.56 m away, as in the archived round: no room for either movement.
    const crowded = place(ivo145(), ARCHIVED_PLACE);
    refused(crowded, trial('moderate-stepping'), /Wren is within 0\.3 m/);
    refused(crowded, trial('gentle-limbs'), /Wren is within 0\.15 m/);
    refused(ivo145(), trial('gentle-limbs', { energy: 1.2 }), /0\.25 to 1/);
    refused(
      ivo145(),
      trial('moderate-stepping', { energy: 2 }),
      /within 0\.01 to 1\.6/,
    );
    refused(
      ivo145(),
      trial('moderate-stepping', { energyCeiling: 1 }),
      /within the energy ceiling 1/,
    );
    refused(
      ivo145(),
      trial('moderate-stepping', { goal: 8 }),
      /a goal above your body now/,
    );
    const missing = ivo145();
    missing.revisions = missing.revisions.filter(
      (r) => r !== 'bounded-measured-exertion@1',
    );
    refused(
      missing,
      trial('moderate-stepping'),
      /bounded-measured-exertion@1 \(long\.bounded-measured-exertion\) is not installed here/,
    );
    // An unknown workload, such as shivering, fails validation before any cost.
    const w = ivo145();
    const bad = step(w, { ivo: trial('shivering') }),
      idle = step(w).world;
    expect(bad.outcomes.ivo?.success).toBe(false);
    expect(types(bad.world)).toEqual([]);
    expect(actor(bad.world).vitals).toEqual(actor(idle).vitals);
    // An open run must be continued, recovered or stopped first.
    const open = ok(step(ivo145(), { ivo: trial('moderate-stepping') }));
    refused(open, trial('moderate-stepping'), /is still open/);
  });

  it('recovers through the real rest once: the same energy as rest itself, with cooling and hunger measured and no rate assumed', () => {
    const t = ok(
      step(ivo145(), { ivo: trial('moderate-stepping', { roundCeiling: 4 }) }),
    );
    const r = step(t, { ivo: act('recover') }),
      plain = step(t, { ivo: { interface: 'rest', args: {} } }).world;
    ok(r);
    expect(actor(r.world).vitals).toEqual(actor(plain).vitals);
    expect(
      r.world.events.filter((e) => e.type === 'rested' && e.actor === 'ivo'),
    ).toHaveLength(1);
    expect(types(r.world)).toEqual([
      'rewarming-recovery-step',
      'rewarming-measured',
      'rewarming-paused',
    ]);
    const s = lastStep(r.world);
    expect(s).toMatchObject({
      kind: 'recovery',
      debit: 0,
      credit: 4,
      heat: 0,
      classification: 'cooling',
      references: {
        operation: 'rest',
        handler: 'forest.rest',
        revision: 'foundation-forest@1',
      },
    });
    expect(Number(s.netChange)).toBeLessThan(-0.1);
    expect((s.contributions as V7Data).hunger).toBe(-0.9);
    expect((s.contributions as V7Data).restReading).toMatchObject({
      recovered: 4,
    });
    const rec = one(r.world, 'rewarming-recovery-step');
    expect((rec.data.visual as V7Data).state).toBe('recovering');
    expect((rec.data.visual as V7Data).animate).toBe(false);
    // Recovery is part of a run: without one it is refused for free.
    refused(ivo145(), act('recover'), /a paused run of yours to recover/);
  });

  it('evaluates cycles from observed rounds only: one cycle proves nothing; in this cold air the body falls over each cycle; in warm air two complete cycles give a candidate', () => {
    let w = ok(
      step(ivo145(), {
        ivo: trial('moderate-stepping', {
          energyCeiling: 4.8,
          roundCeiling: 6,
        }),
      }),
    );
    expect(evaluation(w)).toMatchObject({
      observedRounds: 1,
      completeCycles: [],
      candidateCycle: false,
    });
    w = ok(step(w, { ivo: act('recover') }));
    expect(evaluation(w)).toMatchObject({ candidateCycle: false });
    expect(evaluation(w).verdict).toMatch(
      /1 complete effort-and-rest cycle\(s\) observed; at least 2 are needed/,
    );
    w = ok(step(w, { ivo: act('continue') }));
    w = ok(step(w, { ivo: act('recover') }));
    const cold = evaluation(w);
    expect(cold).toMatchObject({
      observedRounds: 4,
      effortRounds: 2,
      recoveryRounds: 2,
      energyDebits: 3.2,
      energyCredits: 8,
      minimumReserve: round8(ROUND145.energy - 1.6),
      healthChange: 0,
      candidateCycle: false,
    });
    expect(cold.verdict).toBe(
      'no sustainable cycle established: the body cooled over a cycle',
    );
    const cycles = cold.completeCycles as V7Data[];
    expect(cycles).toHaveLength(2);
    for (const c of cycles) {
      expect(c.energyChange).toBe(2.4);
      expect(Number(c.bodyChange)).toBeLessThan(-0.1);
    }
    expect(steps(w).map((s) => s.tick)).toEqual([146, 147, 148, 149]);
    expect(run(w).rounds).toBe(4);
    // Warm air (round 100 of the season), a cool body: two complete cycles give a candidate.
    const warm = ivo145({ temperature: 10 });
    warm.time = 100;
    let v = ok(
      step(warm, {
        ivo: trial('gentle-limbs', { energyCeiling: 2, roundCeiling: 4 }),
      }),
    );
    for (const mode of ['recover', 'continue', 'recover'])
      v = ok(step(v, { ivo: act(mode) }));
    expect(run(v)).toMatchObject({ status: 'completed', rounds: 4 });
    expect(evaluation(v)).toMatchObject({ candidateCycle: true });
    expect(evaluation(v).verdict).toMatch(
      /^a candidate cycle over 2 observed complete cycles; not a guarantee/,
    );
  });

  it('stops on an ineffective trial: gentle work in this cold is reduced cooling, the run closes and nothing continues', () => {
    const r = step(ivo145(), {
      ivo: trial('gentle-limbs', { roundCeiling: 4 }),
    });
    const w = ok(r);
    expect(types(w)).toEqual([
      'rewarming-effort-step',
      'rewarming-measured',
      'rewarming-stopped',
    ]);
    expect(run(w)).toMatchObject({ status: 'stopped', rounds: 1 });
    expect(run(w).stopReason).toMatch(
      /an ineffective effort round \(net change not above 0\.001\)/,
    );
    const m = one(w, 'rewarming-measured');
    expect((m.data.visual as V7Data).warmingShown).toBe(false);
    expect((m.data.visual as V7Data).classification).toBe('reduced cooling');
    refused(w, act('continue'), /a paused run of yours to continue/);
    refused(w, act('recover'), /a paused run of yours to recover/);
    const later = step(w).world;
    expect(types(later)).toEqual([]);
  });

  it('pauses between rounds with no catch-up, rechecks on continue, honours ceilings and the goal, and closes on stop or death without refunds', () => {
    const t = ok(
      step(ivo145(), {
        ivo: trial('moderate-stepping', { energyCeiling: 2, roundCeiling: 4 }),
      }),
    );
    // Waiting rounds do nothing to the run or the body beyond an idle round.
    const idle = v7Clone(t);
    actor(idle).extensionState = Object.fromEntries(
      Object.entries(actor(idle).extensionState).filter(([k]) => k !== STATE),
    );
    const waited = step(t).world;
    expect(types(waited)).toEqual([]);
    expect(actor(waited).vitals).toEqual(actor(step(idle).world).vitals);
    expect(run(waited)).toEqual(run(t));
    // The energy ceiling refuses another effort round but leaves the run paused.
    refused(
      waited,
      act('continue'),
      /within the energy ceiling 2 \(1\.6 used\)/,
    );
    const rested = ok(step(waited, { ivo: act('recover') }));
    expect(run(rested)).toMatchObject({ status: 'paused', rounds: 2 });
    // A fresh check on continue: Wren now within reach stops the run at no cost.
    const crowded = place(v7Clone(rested), ARCHIVED_PLACE);
    const c = step(crowded, { ivo: act('continue', { energy: 0.4 }) }),
      cIdle = step(crowded).world;
    ok(c);
    expect(types(c.world)).toEqual(['rewarming-stopped']);
    expect(actor(c.world).vitals).toEqual(actor(cIdle).vitals);
    expect(run(c.world).stopReason).toMatch(
      /fresh check failed: clearance: Wren is within 0\.3 m/,
    );
    // stop is free; afterwards nothing is open.
    const s = step(rested, { ivo: act('stop') }),
      sIdle = step(rested).world;
    ok(s);
    expect(actor(s.world).vitals).toEqual(actor(sIdle).vitals);
    expect(one(s.world, 'rewarming-stopped').data).toMatchObject({
      status: 'stopped',
      cause: 'stop',
      paidEnergy: 0,
      energyDebited: 1.6,
      energyCredited: 4,
    });
    const again = ok(step(s.world, { ivo: act('stop') }));
    expect(one(again, 'rewarming-stopped').data.status).toBe('nothing-open');
    // Death closes an open run once, without refund.
    const dying = v7Clone(rested);
    pkgOf().onDeath?.(dying, actor(dying));
    const d = dying.events.at(-1);
    expect(d?.type).toBe('rewarming-stopped');
    expect(d?.data).toMatchObject({
      cause: 'death',
      stopReason: 'ended by death',
    });
    expect(run(dying)).toMatchObject({ status: 'stopped', pending: null });
    // The goal completes a run; the default round ceiling of 2 completes after its rest round.
    const goal = ok(
      step(ivo145(), { ivo: trial('moderate-stepping', { goal: 8.56 }) }),
    );
    expect(run(goal)).toMatchObject({ status: 'completed', rounds: 1 });
    const two = ok(step(ivo145(), { ivo: trial('moderate-stepping') }));
    const done = ok(step(two, { ivo: act('recover') }));
    expect(run(done)).toMatchObject({
      status: 'completed',
      rounds: 2,
      roundCeiling: 2,
      stopReason: 'the round ceiling of 2 was reached',
    });
  });

  it('writes versioned event metadata, moves only during a workload round, never shows warming it did not measure, and awards nothing', () => {
    const w = ivo145();
    const r = step(w, { ivo: trial('moderate-stepping', { roundCeiling: 3 }) }),
      idle = step(w).world;
    const later = ok(step(ok(r), { ivo: act('recover') }));
    const all = [...mine(r.world), ...mine(later)];
    for (const e of all) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        actor: 'ivo',
        tick: e.tick,
        actionId: 'ivo:bounded-metabolic-rewarming:146',
        reward: 'none',
        visual: { component: id, heatAura: false },
      });
      expect(e.data.unit).toMatch(/body-temperature scale/);
      expect((e.data.visual as V7Data).animate).toBe(
        e.type === 'rewarming-effort-step',
      );
      expect((e.data.visual as V7Data).warmingShown).toBe(
        e.type === 'rewarming-measured' &&
          (e.data.step as V7Data).classification === 'actual warming',
      );
    }
    const effort = one(r.world, 'rewarming-effort-step');
    expect(effort.data).toMatchObject({
      mode: 'trial',
      workload: 'moderate-stepping',
      progress: { rounds: 1, roundCeiling: 3 },
      disclosed: { debit: 1.6, heatAtMost: 0.18666667, keeps: 15 },
      references: {
        handler: 'long.bounded-measured-exertion',
        revision: 'bounded-measured-exertion@1',
        heatHook: 'boundedExertionHeat',
      },
      visual: {
        state: 'effort',
        motion: 'stepping in place',
        displacement: 0,
        footprint: 0.52,
      },
    });
    const measured = mine(later).find((e) => e.type === 'rewarming-measured');
    expect((measured?.data.visual as V7Data).warmingShown).toBe(false);
    expect((measured?.data.step as V7Data).classification).toBe('cooling');
    expect(
      all.some(
        (e) =>
          e.type === 'rewarming-measured' &&
          (e.data.visual as V7Data).warmingShown === true,
      ),
    ).toBe(true);
    // Each paid round is settled once: a wait round adds no event and no record.
    const quiet = step(later).world;
    expect(types(quiet)).toEqual([]);
    expect(steps(quiet)).toEqual(steps(later));
    // The experience decision: no reward, information or practice event; no mood change.
    for (const world of [r.world, later])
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
    expect(actor(r.world).experience?.mental).toBe(
      actor(idle).experience?.mental,
    );
    expect(actor(r.world).wellbeing.mental).toBe(actor(idle).wellbeing.mental);
    expect(actor(r.world).memory.knowledge).toEqual(
      actor(idle).memory.knowledge,
    );
    const text = JSON.stringify(all);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('gives Ivo as at round 145: at his archived place beside Wren nothing is allowed; at his reported place moderate stepping warms by about 0.026 and gentle work only reduces cooling', () => {
    const crowded = place(ivo145(), ARCHIVED_PLACE);
    const a = ok(step(crowded, { ivo: act('assess') }));
    const e = one(a, 'rewarming-assessed');
    expect(e.data.allowedNow).toEqual([]);
    const workloads = e.data.workloads as Record<string, V7Data>;
    for (const k of ['gentle-limbs', 'gentle-stepping', 'moderate-stepping'])
      expect(workloads[k]?.clearance).toMatch(/Wren is within/);
    const m = ok(step(ivo145(), { ivo: trial('moderate-stepping') }));
    const s = lastStep(m);
    expect(s.classification).toBe('actual warming');
    expect(Number(s.netChange)).toBeCloseTo(0.026, 3);
    expect((s.post as V7Data).energy).toBeCloseTo(32.39579092, 8);
    const g = ok(step(ivo145(), { ivo: trial('gentle-stepping') }));
    expect(lastStep(g).classification).toBe('reduced cooling');
    expect(run(g).status).toBe('stopped');
  });
});

function round8(x: number) {
  return Math.round(x * 1e8) / 1e8;
}
