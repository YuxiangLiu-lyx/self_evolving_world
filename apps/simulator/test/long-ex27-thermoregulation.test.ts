import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestClimate,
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

const id = 'reserve-thermoregulation';
const REVISION = `${id}@1`;
const PREFIX = 'thermoregulation-';
const STATE = `long:work:${id}`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const REST: V7Action = { interface: 'rest', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'thermoregulation-step',
  'thermoregulation-status-requested',
  'thermoregulation-status',
  'thermoregulation-refused',
];
/** controlled-exertion@1's rate, verified as a general energy-to-body-heat relation. */
const RATE = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const FULL = r8(0.5 * RATE);
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 152 packages registered before this change (computed with only
 * this package appended; the 151 before assess-cold-response@1 still match its own digest). */
const EXISTING_DIGEST =
  '9fcb82ad816befc1832fec492d713c3ce93f61204c98f7e7512fed6e08f65a7d';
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
];
/** Edda's round-91 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 35.1, y: 7.4 };
const ROUND91 = {
  health: 96.58390679,
  energy: 37.31101236,
  satiety: 44.1,
  temperature: 6.05218495,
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
const actor = (w: V7World, who = 'edda'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const vitals = (w: V7World, who = 'edda') => actor(w, who).vitals;
const mine = (w: V7World, who = 'edda'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'edda') => mine(w, who).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === `${PREFIX}${type}`);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const stepOf = (e: V7Event) => e.data.step as V7Data;
const record = (w: V7World) =>
  actor(w).extensionState[STATE] as V7Data | undefined;
const ok = (r: Round, who = 'edda') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** The same world without the ability: the ordinary-update counterfactual. */
const unlearned = (w: V7World) => {
  const c = v7Clone(w);
  actor(c).mastered = actor(c).mastered.filter((m) => m !== id);
  return c;
};
/** Sets the air at cave-1 to about t for the next round (the cave's declared heating offset). */
const air = (w: V7World, t: number) => {
  const cave = w.objects.find((o) => o.id === 'cave-1');
  if (!cave) throw new Error('Missing cave-1.');
  cave.data.heating =
    Number(cave.data.heating ?? 0) + t - forestClimate(w, CAVE).temperature;
  return w;
};

/** Edda studies this operation (1 round). */
const STUDY = step(installed(), { edda: LEARN });
const STUDIED = STUDY.world;
/** Edda as at round 91: inside cave-1, no owned items, the reviewed snapshot. */
const EDDA = (() => {
  const w = v7Clone(STUDIED);
  actor(w).position = { ...CAVE };
  Object.assign(actor(w).vitals, ROUND91);
  w.stacks = w.stacks.filter((s) => s.owner !== 'edda');
  return w;
})();
const edda = (patch: Partial<typeof ROUND91> = {}) => {
  const w = v7Clone(EDDA);
  Object.assign(actor(w).vitals, patch);
  return w;
};
/** One round with and without the controller, from the same world and actions. */
function pair(w: V7World, actions: Record<string, V7Action> = {}) {
  return {
    on: step(w, actions).world,
    off: step(unlearned(w), actions).world,
  };
}
const ONE = pair(edda());

describe('reserve-powered involuntary thermoregulation in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[10]).toBe(pkg);
    expect(scoped.slice(0, 11)).toEqual([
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
      'controlled-exertion@1',
      'body:controlled-exertion:gentle-in-place:1',
      'assess-cold-response@1',
      'body:physiological-cold-response:evidence-assessment:1',
      'forest.rest at foundation-forest@1',
      'forestPhysiology',
      'tend-small-warming-fire@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'EXERTION',
      'WARMING.collapse',
      'forestEvent',
      'gated on this revision and on the person having learned it',
      'long-ex27-cold-response-physics.ts',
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
      practiceEvidence: `${PREFIX}status`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual(['status']);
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
    expect(visible).not.toMatch(/shiver/i);
    // Every package registered before this one, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    const map = Object.fromEntries(
      existing
        .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    expect(Object.keys(map)).toHaveLength(152);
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

  it('takes one study round at no extra energy and no heat, and status needs mastery', () => {
    const g = installed(),
      idle = step(g).world;
    const early = step(g, { edda: act('status') });
    expect(early.outcomes.edda?.success).toBe(false);
    expect(early.outcomes.edda?.reason).toMatch(/master/i);
    expect(vitals(early.world)).toEqual(vitals(idle));
    expect(STUDY.outcomes.edda?.success).toBe(true);
    expect(actor(STUDIED).mastered).toContain(id);
    expect(vitals(STUDIED)).toEqual(vitals(idle));
    expect(mine(STUDIED)).toEqual([]);
    expect(record(STUDIED)).toBeUndefined();
  });

  it('below 7 debits 0.5 energy once and adds exactly 0.5 x 0.1167 after the unchanged ordinary update', () => {
    const { on, off } = ONE;
    const cf = vitals(off),
      now = vitals(on);
    expect(cf.temperature).toBeLessThan(7);
    // The ordinary update ran unchanged; the controller added only its own contribution.
    expect(now.temperature).toBe(r8(cf.temperature + FULL));
    expect(now.energy).toBe(r8(cf.energy - 0.5));
    // No satiety coupling and no change to this round's injury.
    expect(now.satiety).toBe(cf.satiety);
    expect(now.health).toBe(cf.health);
    expect(actor(on).position).toEqual(actor(off).position);
    expect(on.stacks).toEqual(off.stacks);
    expect(on.objects).toEqual(off.objects);
    expect(types(on)).toEqual([`${PREFIX}step`]);
    expect(types(off)).toEqual([]);
    const e = one(on, 'step'),
      s = stepOf(e);
    expect(e.interface).toBe(id);
    expect(e.description).toMatch(
      /0\.500 energy of your reserve released as \+0\.058 body heat/,
    );
    expect(s).toMatchObject({
      tick: on.tick,
      controller: REVISION,
      state: 'active',
      eligibility: expect.stringMatching(/^eligible/) as unknown,
      mechanism: expect.stringMatching(/^implemented/) as unknown,
      counterfactual: {
        temperature: cf.temperature,
        energy: cf.energy,
        satiety: cf.satiety,
        health: cf.health,
      },
      post: {
        temperature: now.temperature,
        energy: now.energy,
        satiety: now.satiety,
        health: now.health,
      },
      reserveDebit: 0.5,
      generatedHeat: FULL,
      clipped: false,
      restRecovered: 0,
      hungerDebit: 0.9,
      stopReason: null,
    });
    expect(s.pre).toMatchObject(ROUND91);
    expect(s.netChange).toBe(r8(now.temperature - ROUND91.temperature));
    expect(s.ordinaryChange).toBe(r8(cf.temperature - ROUND91.temperature));
    expect(record(on)).toMatchObject({
      state: 'active',
      lastTick: on.tick,
      steps: 1,
      totalDebit: 0.5,
      totalHeat: FULL,
    });
    // A second round is a fresh, single step.
    const next = pair(on);
    expect(vitals(next.on).energy).toBe(r8(vitals(next.off).energy - 0.5));
    expect(vitals(next.on).temperature).toBe(
      r8(vitals(next.off).temperature + FULL),
    );
    expect(record(next.on)).toMatchObject({ steps: 2, totalDebit: 1 });
  });

  it('emits one step event with modelled and observed values apart, body-thermal-state metadata, no motion and no reward', () => {
    const e = one(ONE.on, 'step'),
      d = e.data;
    expect(d).toMatchObject({
      operation: id,
      actor: 'edda',
      controller: REVISION,
      reward: 'none',
      modelled: {
        reserveDebit: 0.5,
        thermogenicDelta: FULL,
        heatPerEnergy: r8(RATE),
        bodyHeatCapacity: r8(3 / 0.35),
        efficiency: 1,
        modelledLoss: 0,
      },
      visual: {
        component: 'body-thermal-state',
        state: 'active',
        measuredTemperature: vitals(ONE.on).temperature,
        thermogenicDelta: FULL,
        reserveDebit: 0.5,
        contribution: 'committed warming contribution',
        animate: false,
      },
    });
    expect((d.modelled as V7Data).label).toMatch(/^modelled:/);
    expect((d.observed as V7Data).label).toMatch(/^observed:/);
    expect(d.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'edda', kind: 'body' }),
        expect.objectContaining({ id: 'foundation-forest@1' }),
        expect.objectContaining({ id: 'controlled-exertion@1' }),
        expect.objectContaining({
          id: 'cave-1',
          revision: 'foundation-forest@1',
        }),
      ]),
    );
    // Net warming and reduced cooling are told apart: in colder air the heat only slows cooling.
    const net = Number((d.observed as V7Data).netChange);
    expect((d.observed as V7Data).result).toBe(
      net > 0.001 ? 'net warming' : 'reduced cooling, still cooling',
    );
    const colder = pair(air(edda(), 0));
    const c = stepOf(one(colder.on, 'step'));
    expect(c.generatedHeat).toBe(FULL);
    expect(Number(c.netChange)).toBeLessThan(0);
    expect(c.result).toBe('reduced cooling, still cooling');
    expect((one(colder.on, 'step').data.visual as V7Data).trend).toBe(
      'cooling',
    );
    // No reward, satisfaction or practice event, and no movement or visual component.
    for (const w of [ONE.on, colder.on]) {
      const own = w.events.filter((e) => e.actor === 'edda');
      expect(own.map((e) => e.type)).not.toContain('satisfaction');
      expect(own.map((e) => e.type)).not.toContain('practice-confirmed');
      expect(own.map((e) => e.type)).not.toContain('moved');
    }
    expect(JSON.stringify(mine(ONE.on))).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(JSON.stringify(mine(ONE.on))).not.toMatch(EXTRA_EXCLUDED);
    expect(JSON.stringify(mine(ONE.on))).not.toMatch(MENTION);
  });

  it('clips at its 7 ceiling with a proportional debit and never caps or reduces natural warming', () => {
    // Air about equal to the body: the ordinary update leaves it just under 7.
    const near = pair(air(edda({ temperature: 6.99 }), 6.99));
    const cf = vitals(near.off).temperature;
    expect(cf).toBeLessThan(7);
    expect(cf).toBeGreaterThan(7 - FULL);
    const heat = r8(7 - cf),
      debit = r8(heat / RATE);
    expect(vitals(near.on).temperature).toBe(7);
    expect(vitals(near.on).energy).toBe(r8(vitals(near.off).energy - debit));
    expect(stepOf(one(near.on, 'step'))).toMatchObject({
      state: 'limited',
      clipped: true,
      generatedHeat: heat,
      reserveDebit: debit,
      stopReason: 'the controller reached its ceiling of 7',
    });
    expect(debit).toBeLessThan(0.5);
    // Warm air carries the body past 7 by itself: no step, nothing capped.
    const warm = pair(air(edda({ temperature: 6.9 }), 30));
    expect(vitals(warm.off).temperature).toBeGreaterThan(7);
    expect(vitals(warm.on)).toEqual(vitals(warm.off));
    expect(mine(warm.on)).toEqual([]);
    // Natural inward warming below 7 is kept in full, with the heat on top.
    const inward = pair(air(edda({ temperature: 5 }), 12));
    expect(vitals(inward.off).temperature).toBeGreaterThan(5);
    expect(vitals(inward.on).temperature).toBe(
      r8(vitals(inward.off).temperature + FULL),
    );
    // After a step, a round that ends at or above 7 records the stop once.
    const after = pair(air(near.on, 30));
    expect(vitals(after.on).temperature).toBeGreaterThan(7);
    expect(vitals(after.on).energy).toBe(vitals(after.off).energy);
    expect(stepOf(one(after.on, 'step'))).toMatchObject({
      state: 'stopped',
      reserveDebit: 0,
      generatedHeat: 0,
      stopReason: 'your body is at or above 7 after the ordinary update',
    });
    expect(record(after.on)).toMatchObject({ state: 'inactive' });
    const quiet = step(after.on).world;
    expect(mine(quiet)).toEqual([]);
  });

  it('makes no step at or above 7, with health below 20, or when energy or satiety would fall below 10, and never counts rest recovery', () => {
    const blockedBy = (w: V7World, reason: RegExp, actions = {}) => {
      const r = pair(w, actions);
      expect(vitals(r.on)).toEqual(vitals(r.off));
      const s = stepOf(one(r.on, 'step'));
      expect(s).toMatchObject({
        state: 'blocked',
        reserveDebit: 0,
        generatedHeat: 0,
      });
      expect(s.stopReason).toMatch(reason);
      expect((one(r.on, 'step').data.visual as V7Data).contribution).toBe(
        'none',
      );
      return r;
    };
    const atSeven = pair(air(edda({ temperature: 7.2 }), 7.2));
    expect(vitals(atSeven.off).temperature).toBeGreaterThanOrEqual(7);
    expect(vitals(atSeven.on)).toEqual(vitals(atSeven.off));
    expect(mine(atSeven.on)).toEqual([]);
    blockedBy(edda({ health: 19.5 }), /health .* is below 20/);
    blockedBy(edda({ energy: 10.4 }), /below the 10-energy floor/);
    blockedBy(
      edda({ satiety: 10.5 }),
      /satiety 9\.600 .* below the 10-satiety floor/,
    );
    // Exactly enough: 10.5 energy leaves 10 after the step.
    const enough = pair(edda({ energy: 10.5 }));
    expect(vitals(enough.on).energy).toBe(10);
    // Rest this round restores energy but is not counted toward the floor.
    const rest = blockedBy(
      edda({ energy: 10.2 }),
      /from rest this round not counted/,
      {
        edda: REST,
      },
    );
    expect(vitals(rest.on).energy).toBeGreaterThan(10.7);
    expect(stepOf(one(rest.on, 'step')).restRecovered).toBeGreaterThan(0);
  });

  it('does nothing for a person who has not learned it', () => {
    const w = edda();
    for (const who of ['tarn', 'rook']) {
      Object.assign(actor(w, who).vitals, { temperature: 5, energy: 30 });
    }
    const r = pair(w);
    for (const who of ['tarn', 'rook']) {
      expect(actor(r.on, who).mastered).not.toContain(id);
      expect(vitals(r.on, who)).toEqual(vitals(r.off, who));
      expect(mine(r.on, who)).toEqual([]);
      expect(actor(r.on, who).extensionState[STATE]).toBeUndefined();
    }
    // Without the revision installed, the person's world runs as before.
    const bare = installed(EARLIER);
    const learnedNothing = step(bare).world;
    expect(mine(learnedNothing)).toEqual([]);
  });

  it('never catches up rounds missed while the world was paused and ends at death without heat or refund', () => {
    // A record last stepped long ago: the next round is one ordinary step, no more.
    const w = v7Clone(ONE.on);
    const rec = record(w);
    if (!rec) throw new Error('Missing record.');
    rec.lastTick = -100;
    const later = pair(w);
    expect(vitals(later.on).energy).toBe(r8(vitals(later.off).energy - 0.5));
    expect(stepOf(one(later.on, 'step')).reserveDebit).toBe(0.5);
    // Death in the round's ordinary update ends it: no debit, no heat, one stop event.
    const dying = pair(edda({ health: 0.05 }));
    expect(vitals(dying.on)).toEqual(vitals(dying.off));
    expect(
      dying.on.events.some((e) => e.actor === 'edda' && e.type === 'died'),
    ).toBe(true);
    const steps = mine(dying.on).filter((e) => e.type === `${PREFIX}step`);
    expect(steps).toHaveLength(1);
    expect(stepOf(steps[0] as V7Event)).toMatchObject({
      state: 'stopped',
      reserveDebit: 0,
      generatedHeat: 0,
      stopReason: expect.stringMatching(/^death/) as unknown,
    });
    expect(record(dying.on)).toMatchObject({ state: 'stopped', steps: 0 });
  });

  it('leaves controlled-exertion refusing below 7', () => {
    const w = ok(
      step(edda(), {
        edda: { interface: 'learn', args: { ability: 'controlled-exertion' } },
      }),
    );
    expect(actor(w).mastered).toContain('controlled-exertion');
    Object.assign(actor(w).vitals, ROUND91);
    const r = step(w, {
      edda: {
        interface: 'controlled-exertion',
        args: { mode: 'trial', movement: 'limbs' },
      },
    });
    expect(r.outcomes.edda?.reason).toMatch(
      /below 7, where cold damage has begun/,
    );
    // The controller still ran its own single step that round.
    expect(stepOf(one(r.world, 'step')).reserveDebit).toBe(0.5);
  });

  it('reports status for one round at no energy without changing the controller', () => {
    const w = edda(),
      r = step(w, { edda: act('status') }),
      plain = ONE.on;
    const s = ok(r);
    expect(vitals(s)).toEqual(vitals(plain));
    expect(types(s)).toEqual([
      `${PREFIX}status-requested`,
      `${PREFIX}step`,
      `${PREFIX}status`,
    ]);
    const report = one(s, 'status');
    expect(stepOf(report)).toEqual(stepOf(one(s, 'step')));
    expect(stepOf(report)).toEqual(stepOf(one(plain, 'step')));
    expect(report.data).toMatchObject({
      paid: { energy: 0, rounds: 1 },
      reward: 'none',
      totals: { steps: 1, debit: 0.5, heat: FULL },
    });
    expect(report.description).toMatch(
      /^Status \(no energy\): controller active/,
    );
    expect(record(s)).toMatchObject({ statusTick: null, steps: 1 });
    // Status when nothing is needed: inactive, no debit.
    const warm = ok(
      step(air(edda({ temperature: 9 }), 20), { edda: act('status') }),
    );
    expect(stepOf(one(warm, 'status'))).toMatchObject({
      state: 'inactive',
      reserveDebit: 0,
      generatedHeat: 0,
    });
    expect(types(warm)).toEqual([
      `${PREFIX}status-requested`,
      `${PREFIX}status`,
    ]);
  });

  it('refuses invalid requests at no cost, and a request cannot force or increase the controller', () => {
    const w = edda(),
      idle = ONE.on;
    for (const action of [
      act('heat'),
      act('status', { intensity: 2 }),
      act('force'),
    ]) {
      const r = step(w, { edda: action });
      expect(r.outcomes.edda?.success).toBe(false);
      expect(r.outcomes.edda?.reason).toMatch(/arguments/);
      // Nothing spent: the round is the plain controller round.
      expect(vitals(r.world)).toEqual(vitals(idle));
      expect(types(r.world)).toEqual([`${PREFIX}step`]);
      expect(record(r.world)).toEqual(record(idle));
    }
    // The handler's own refusal, behind the schema, also costs nothing.
    const pkg = pkgOf(),
      handler = pkg.handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const trial = v7Clone(w),
      a = actor(trial),
      before = { ...a.vitals },
      emitted: string[] = [];
    const result = handler({
      world: trial,
      actor: a,
      action: act('heat'),
      emit: (type: string) => emitted.push(type),
    } as unknown as Parameters<typeof handler>[0]);
    expect(result).toEqual({ complete: true, writes: [] });
    expect(a.vitals).toEqual(before);
    expect(trial.events.at(-1)).toMatchObject({
      type: `${PREFIX}refused`,
      description: expect.stringMatching(
        /^Refused before any cost: mode is one of status\. Nothing was spent/,
      ) as unknown,
    });
    expect(a.extensionState[STATE]).toBeUndefined();
  });

  it("names this revision in assess-cold-response's report only for a person who learned it", () => {
    const learn = (w: V7World, ability: string) =>
      ok(step(w, { edda: { interface: 'learn', args: { ability } } }));
    const both = learn(edda(), 'assess-cold-response');
    Object.assign(actor(both).vitals, ROUND91);
    const assessed = step(both, {
      edda: { interface: 'assess-cold-response', args: { mode: 'assess' } },
    }).world;
    const e = assessed.events.find(
      (e) =>
        e.actor === 'edda' && e.type === 'physiological-assessment-completed',
    );
    const report = e?.data.report as V7Data;
    expect(report.controller).toMatchObject({
      revision: REVISION,
      status: 'implemented for you',
    });
    expect(report.missingMechanism).toHaveLength(4);
    expect((report.findings as V7Data).rewarming).toMatch(
      /^represented for you by reserve-thermoregulation@1/,
    );
    // Without this ability the same report is unchanged.
    const only = unlearned(both);
    const plain = step(only, {
      edda: { interface: 'assess-cold-response', args: { mode: 'assess' } },
    }).world;
    const p = plain.events.find(
      (e) =>
        e.actor === 'edda' && e.type === 'physiological-assessment-completed',
    )?.data.report as V7Data;
    expect(p.controller).toBeUndefined();
    expect(p.missingMechanism).toHaveLength(7);
    expect((p.findings as V7Data).rewarming).toMatch(/^unresolved/);
  });
});
