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

const id = 'apply-basal-fuel-support';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const MOBILIZE = 'mobilize-physiological-reserves';
const FASTING_REPORTS = 'long:assess-fasting-metabolism:reports';
const THERMO_STATE = 'long:work:reserve-thermoregulation';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'basal-fuel-step',
  'basal-fuel-blocked',
  'basal-fuel-refused',
  'basal-fuel-stopped',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 161 packages registered before this one. */
const EXISTING_DIGEST =
  'fc30c0c6ac4e1e109422801617d953366c45e13890d3288d8de512ba3a5b13c4';
/** The same map over the first 159 (up to mobilize-physiological-reserves@1), as asserted by
 * search-surfaces-by-touch@1. */
const RESERVE_DIGEST =
  'bf48f3f47ac038d9ac7ba7083d94ebff3de080bda372641e3ae045f6b35b23cb';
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
];
/** Rook's round-139 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND139 = {
  health: 17.76559545,
  energy: 28.61713058,
  satiety: 0,
  temperature: 1.66039951,
};
const HEALTH_GATE = 'health at least 20 (now 17.76559545)';
const POOL =
  /^a finite bodily fuel source: energy is effort capacity that forest\.rest restores \(\+[\d.]+ a round, cap 40\) with no satiety, health or material debit$/;
const NO_DEMAND =
  'a basal fuel demand a round: the ordinary body update draws no energy';
const NO_DEFICIT =
  'a separable fuel-related deficit: the starvation loss is a fixed 8 a round at satiety 0, the same with or without a 0.5 energy debit';
const NO_RULE =
  'a verified applicable physiological rule: none is verified; the body update foundation-forest@1 has no basal fuel term';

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
const other = (w: V7World) =>
  w.events
    .filter(
      (e) =>
        e.actor === 'rook' &&
        (e.type.startsWith('fasting-') || e.type.startsWith('reserve-')),
    )
    .map((e) => e.type);
const act = (mode: string, extra: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...extra },
});
const vitals = (w: V7World) => actor(w).vitals;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** A refused or blocked request spends nothing and leaves the world as an idle round would,
 * apart from its own event and the operation record. */
function free(w: V7World, action: V7Action, type: string, why: RegExp) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(r.outcomes.rook?.success, r.outcomes.rook?.reason).toBe(true);
  expect(types(r.world)).toEqual([...types(idle), type]);
  expect(other(r.world)).toEqual(other(idle));
  expect(r.outcomes.rook?.reason).toMatch(why);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  expect(actor(r.world).extensionState[FASTING_REPORTS]).toEqual(
    actor(idle).extensionState[FASTING_REPORTS],
  );
  expect(actor(r.world).extensionState[THERMO_STATE]).toEqual(
    actor(idle).extensionState[THERMO_STATE],
  );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(one(r.world, type).data).toMatchObject({
    paid: { energy: 0, rounds: 0 },
    debits: { energy: 0 },
    conversion: 0,
    usefulOutput: 0,
    overhead: 0,
    reward: 'none',
  });
  return r.world;
}

/** Rook studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { rook: LEARN });
  expect(r.outcomes.rook?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Rook as at round 139: inside cave-1, starving, body 1.66, nothing owned, and the learned
 * reserve-thermoregulation controller (held by its satiety floor). */
const ROOK = (() => {
  const w = v7Clone(STUDIED);
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, ROUND139);
  if (!a.mastered.includes('reserve-thermoregulation'))
    a.mastered.push('reserve-thermoregulation');
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  return w;
})();
const rook139 = () => v7Clone(ROOK);
/** The same body above the health line, to show what else blocks the step. */
const steady = () => {
  const w = rook139();
  actor(w).vitals.health = 25;
  return w;
};
/** An authorization opened in the previous round, as if a step had been committed there; the
 * next stepped round (w.tick + 1) is the authorized one. */
function authorized(w: V7World) {
  actor(w).extensionState[STATE] = {
    operation: id,
    actor: 'rook',
    authorization: {
      tick: w.tick,
      next: w.tick + 1,
      maxDebit: 0.5,
      duration: 2,
      rule: 'foundation-forest@1',
    },
    committedRounds: 1,
    lastCommittedTick: w.tick,
    status: 'active',
    stopReason: null,
  };
  return w;
}
const checks = (w: V7World) =>
  one(w, 'basal-fuel-blocked').data.failedChecks as string[];

describe('applying bounded basal fuel support in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[19]).toBe(pkg);
    expect(V7_PACKAGES[161]).toBe(pkg);
    expect(scoped.slice(0, 20)).toEqual([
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
      'mobilize-physiological-reserves@1',
      'long.mobilize-physiological-reserves',
      'assess-fasting-metabolism@1',
      'forestPhysiology',
      'forest.rest',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'developmentGate',
      'mobilizationLedger',
      'mobilizationStepArgs',
      'mobilizationBodyGuards',
      'FASTING_MISSING',
      'forestPhysiology',
      'v7Spend',
      'openRemember',
      'forestEvent',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Apply bounded basal fuel support',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'basal-fuel-step',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['trial', 'continue', 'stop']);
    expect(props.maxDebit).toEqual({
      type: 'number',
      minimum: 0,
      maximum: 0.5,
    });
    expect(props.duration).toEqual({ type: 'integer', enum: [1, 2] });
    expect(props.ruleRevision).toEqual({ type: 'string' });
    expect(props.body).toEqual({ type: 'string' });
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
    expect(existing).toHaveLength(161);
    expect(existing.at(-1)?.id).toBe('search-surfaces-by-touch');
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(existing[158]?.id).toBe(MOBILIZE);
    expect(digest(existing.slice(0, 159))).toBe(RESERVE_DIGEST);
    // Only the current scope offers it; installing changes no person, object, item or state.
    const elsewhere = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(
      continuousRegistry(elsewhere).packages.map((p) => p.id),
    ).not.toContain(id);
    const before = installed(EARLIER);
    expect(v7Signature(g.actors)).toBe(v7Signature(before.actors));
    expect(v7Signature(g.objects)).toBe(v7Signature(before.objects));
    expect(v7Signature(g.stacks)).toBe(v7Signature(before.stacks));
    expect(v7Signature(g.state)).toBe(v7Signature(before.state));
  });

  it('takes one study round at no energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { rook: act('trial') });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    expect(types(early.world)).toEqual([]);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('blocks Rook at round 139 before any payment with zero conversion, naming the health gate, the regenerating pool, the missing basal demand and the missing fuel deficit', () => {
    const w = free(
      rook139(),
      act('trial', { ruleRevision: 'foundation-forest@1' }),
      'basal-fuel-blocked',
      /^Trial blocked before any payment: zero conversion\. Failed checks: health at least 20/,
    );
    const d = one(w, 'basal-fuel-blocked').data;
    expect(d).toMatchObject({
      request: 'trial',
      status: 'blocked',
      requested: {
        maxDebit: 0.5,
        duration: 1,
        ruleRevision: 'foundation-forest@1',
      },
      paidEnergy: 0,
      inspection: {
        source: null,
        rule: null,
        basalDemand: 'not represented',
        fuelDeficit: 'not separable from the fixed starvation loss',
        yield: 'not represented',
        overhead: 'not represented',
        mobilisationLimit: 'not represented',
        safety: 'not represented',
        shared: 'mobilize-physiological-reserves@1',
        assessment: { revision: 'assess-fasting-metabolism@1' },
        bodyUpdate: {
          id: 'forestPhysiology',
          revision: 'foundation-forest@1',
          energy: 'neither read nor drawn',
        },
        replenishment: {
          measured: true,
          satietyDebit: 0,
          healthDebit: 0,
          materialDebit: false,
          free: true,
        },
        ordinaryComparison: {
          starvationLoss: 8,
          difference: 0,
          energyDraw: 0,
          debitTested: 0.5,
        },
      },
    });
    const failed = checks(w);
    expect(failed[0]).toBe(HEALTH_GATE);
    expect(failed[1]).toMatch(POOL);
    expect(failed.slice(2)).toEqual([
      NO_DEMAND,
      NO_DEFICIT,
      'a mobilisation limit, yield and overhead in verified units: not represented',
      'the body range in which fuel support applies: not represented',
      'a verified applicable physiological rule matching foundation-forest@1: none is verified; the body update foundation-forest@1 has no basal fuel term',
    ]);
    const candidates = (d.inspection as V7Data).candidates as V7Data;
    expect(candidates.energy).toMatch(
      /^effort capacity, not a finite metabolisable reserve; .*not calories and not a body store$/,
    );
    expect(candidates.satiety).toMatch(
      /not a bodily store and never converted/,
    );
    // No assessment is required or charged, and no record or knowledge is written.
    expect(other(w)).toEqual([]);
    expect(actor(w).extensionState[STATE]).toBeUndefined();
    expect(actor(w).extensionState[`long:work:${MOBILIZE}`]).toBeUndefined();
  });

  it('keeps the health-20 gate and still blocks a body above it for want of a fuel source, a basal demand and a fuel deficit', () => {
    const w = free(
      steady(),
      act('trial', { maxDebit: 0.3, duration: 2 }),
      'basal-fuel-blocked',
      /zero conversion/,
    );
    const failed = checks(w);
    expect(failed.some((f) => f.startsWith('health at least 20'))).toBe(false);
    expect(failed[0]).toMatch(POOL);
    expect(failed).toContain(NO_DEMAND);
    expect(failed).toContain(
      'a separable fuel-related deficit: the starvation loss is a fixed 8 a round at satiety 0, the same with or without a 0.3 energy debit',
    );
    expect(failed.at(-1)).toBe(NO_RULE);
    expect(one(w, 'basal-fuel-blocked').data.requested).toEqual({
      maxDebit: 0.3,
      duration: 2,
      ruleRevision: null,
    });
    // Weak, fed or poor bodies name each failed guard; still nothing is spent.
    const weak = rook139();
    Object.assign(actor(weak).vitals, {
      health: 19.9,
      satiety: 5,
      energy: 10.3,
    });
    const b = free(weak, act('trial'), 'basal-fuel-blocked', /blocked/);
    expect(checks(b).slice(0, 3)).toEqual([
      'health at least 20 (now 19.9)',
      'satiety 0 (now 5)',
      'energy at least 10 after the step (now 10.3, ceiling 0.5)',
    ]);
  });

  it('validates maxDebit, duration and the body: all refused before any cost', () => {
    for (const args of [
      { maxDebit: 0.6 },
      { maxDebit: -1 },
      { duration: 3 },
      { duration: 1.5 },
    ]) {
      const bad = step(ROOK, { rook: act('trial', args) });
      expect(bad.outcomes.rook?.success).toBe(false);
      expect(vitals(bad.world)).toEqual(vitals(step(ROOK).world));
      expect(types(bad.world)).toEqual([]);
    }
    const zero = free(
      ROOK,
      act('trial', { maxDebit: 0 }),
      'basal-fuel-refused',
      /above 0 and at most 0\.5/,
    );
    expect(one(zero, 'basal-fuel-refused').data).toMatchObject({
      status: 'blocked',
      failedChecks: [
        'the debit ceiling must be above 0 and at most 0.5 energy',
      ],
      visual: { state: 'blocked' },
    });
    for (const mode of ['trial', 'continue', 'stop'])
      free(
        ROOK,
        act(mode, { body: 'tarn' }),
        'basal-fuel-refused',
        /only your own body/,
      );
    // Naming your own body is accepted and reaches the same checks.
    const own = free(
      rook139(),
      act('trial', { body: 'rook' }),
      'basal-fuel-blocked',
      /zero conversion/,
    );
    expect(checks(own)[0]).toBe(HEALTH_GATE);
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    for (const mode of ['trial', 'continue']) {
      const dead = rook139();
      actor(dead).vitals.health = 0;
      handler({
        world: dead,
        actor: actor(dead),
        action: act(mode),
        work: { remaining: 1, spend: () => undefined },
        emit: () => undefined,
      });
      expect(vitals(dead).energy).toBe(ROUND139.energy);
      expect(types(dead)).toEqual(['basal-fuel-refused']);
      expect(one(dead, 'basal-fuel-refused').data.reason).toBe(
        'you are not alive',
      );
    }
  });

  it('changes no satiety, health or energy: starvation loss, thermoregulation floors and controlled-exertion unchanged', () => {
    for (const start of [rook139(), steady()]) {
      const idle = step(start).world,
        blocked = step(start, { rook: act('trial') }).world;
      expect(vitals(blocked)).toEqual(vitals(idle));
      const injury = (w: V7World) =>
        w.events.find(
          (e) =>
            e.actor === 'rook' && e.type === 'injured' && e.tick === idle.tick,
        )?.data;
      expect(injury(blocked)).toEqual(injury(idle));
      expect(injury(blocked)).toMatchObject({ starvation: 8 });
      const thermo = (w: V7World) =>
        (actor(w).extensionState[THERMO_STATE] as V7Data | undefined)?.lastStep;
      expect(thermo(blocked)).toEqual(thermo(idle));
      expect(thermo(blocked)).toMatchObject({
        state: 'blocked',
        reserveDebit: 0,
      });
      expect(
        blocked.events.filter(
          (e) =>
            e.actor === 'rook' &&
            (/exertion/.test(e.type) || ['rested', 'ate'].includes(e.type)),
        ),
      ).toEqual([]);
    }
    // Above its floors the controller runs exactly as in an idle round.
    const fed = steady();
    actor(fed).vitals.satiety = 30;
    const rest = step(fed).world,
      done = step(fed, { rook: act('trial') }).world;
    expect(
      (actor(done).extensionState[THERMO_STATE] as V7Data).lastStep,
    ).toEqual((actor(rest).extensionState[THERMO_STATE] as V7Data).lastStep);
    expect(vitals(done)).toEqual(vitals(rest));
    expect(checks(done)).toContain('satiety 0 (now 30)');
    // controlled-exertion@1 is untouched: same package, same handler.
    const exertion = V7_PACKAGES.find((p) => p.id === 'controlled-exertion');
    expect(exertion?.handlers['long.controlled-exertion']).toBeDefined();
    expect(Object.keys(exertion?.handlers ?? {})).toEqual([
      'long.controlled-exertion',
    ]);
  });

  it('blocks continue without a committed step, stops free, and ends an open authorization at stop, at a blocked step and at death without charge or refund', () => {
    const cont = free(
      steady(),
      act('continue'),
      'basal-fuel-blocked',
      /^Continue blocked before any payment/,
    );
    expect(checks(cont)).toContain(
      'a committed step in the immediately preceding round with an open authorization for this round',
    );
    const s = free(
      ROOK,
      act('stop'),
      'basal-fuel-stopped',
      /Stopped \(stop\): nothing was open/,
    );
    expect(one(s, 'basal-fuel-stopped').data).toMatchObject({
      status: 'stopped',
      wasOpen: false,
      visual: {
        component: 'physiological-process',
        mode: 'basal-fuel',
        state: 'stopped',
      },
    });
    const open = free(
      authorized(rook139()),
      act('stop'),
      'basal-fuel-stopped',
      /Authorization ended \(stop\)/,
    );
    expect(one(open, 'basal-fuel-stopped').data).toMatchObject({
      wasOpen: true,
      cause: 'stop',
    });
    expect(actor(open).extensionState[STATE]).toMatchObject({
      authorization: null,
      status: 'stopped',
      stopReason: 'stop',
      committedRounds: 1,
    });
    // continue over an open authorization still fails the fresh checks; it closes it at no cost.
    const resumed = free(
      authorized(steady()),
      act('continue'),
      'basal-fuel-blocked',
      /Continue blocked/,
    );
    expect(checks(resumed)).not.toContain(
      'a committed step in the immediately preceding round with an open authorization for this round',
    );
    expect(checks(resumed).at(-1)).toBe(NO_RULE);
    expect(actor(resumed).extensionState[STATE]).toMatchObject({
      authorization: null,
      status: 'blocked',
    });
    // Two committed rounds need renewed validation.
    const twice = authorized(steady());
    (actor(twice).extensionState[STATE] as V7Data).committedRounds = 2;
    const capped = free(
      twice,
      act('continue'),
      'basal-fuel-blocked',
      /Continue blocked/,
    );
    expect(checks(capped)).toContain(
      'fewer than 2 committed rounds before renewed validation',
    );
    // Death cancels the uncommitted step once; nothing is restored.
    const dying = authorized(rook139());
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter(
      (e) => e.type === 'basal-fuel-stopped' && e.tick === d.tick,
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      cause: 'death',
      wasOpen: true,
      paid: { energy: 0, rounds: 0 },
    });
  });

  it('emits its events with their metadata, never a step event, no reward event and no excluded word', () => {
    const trial = step(rook139(), { rook: act('trial') }).world;
    const cont = step(steady(), { rook: act('continue') }).world;
    const stop = step(authorized(rook139()), { rook: act('stop') }).world;
    const refused = step(rook139(), {
      rook: act('trial', { body: 'tarn' }),
    }).world;
    const idle = step(rook139()).world,
      steadyIdle = step(steady()).world;
    const all = [trial, cont, stop, refused];
    const idleOf = (w: V7World) => (w === cont ? steadyIdle : idle);
    for (const w of all)
      for (const e of mine(w)) {
        expect(e.interface).toBe(id);
        expect(e.tick).toBe(w.tick);
        expect(e.data).toMatchObject({
          operation: id,
          revision: REVISION,
          handler: `long.${id}`,
          actor: 'rook',
          round: w.tick,
          reward: 'none',
          conversion: 0,
          units: {
            energy: expect.stringMatching(/not calories/) as unknown,
          },
          measured: { label: 'measured on your body this round' },
          visual: {
            component: 'physiological-process',
            mode: 'basal-fuel',
            units: 'energy units',
            animate: false,
            glowShown: false,
            foodShown: false,
            reserveBarShown: false,
            recoveryShown: false,
            warmingShown: false,
            treatmentShown: false,
          },
        });
        expect(e.data.visual).toMatchObject({
          reason: expect.any(String) as unknown,
        });
        expect((e.data.sourceRuleRefs as V7Data[]).map((r) => r.id)).toEqual([
          'forestPhysiology',
          'forest.rest',
          'long.mobilize-physiological-reserves',
          'long.assess-fasting-metabolism',
        ]);
        expect((e.data.measured as V7Data).preState).toEqual(
          (e.data.measured as V7Data).postState,
        );
        expect(e.data.qualified).toBeUndefined();
      }
    expect(one(trial, 'basal-fuel-blocked').data.modelled).toMatchObject({
      label: expect.stringMatching(/^model attribution: /) as unknown,
      ordinaryComparison: { difference: 0 },
    });
    expect(all.flatMap((w) => mine(w).map((e) => e.data.status))).toEqual([
      'blocked',
      'blocked',
      'stopped',
      'blocked',
    ]);
    for (const w of all) {
      expect(types(w)).not.toContain('basal-fuel-step');
      const extra = w.events
        .filter((e) => e.actor === 'rook' && e.tick === w.tick)
        .map((e) => e.type)
        .filter((t) => !MINE.has(t));
      expect(extra).toEqual(
        idleOf(w)
          .events.filter((e) => e.actor === 'rook' && e.tick === idle.tick)
          .map((e) => e.type)
          .filter((t) => t !== 'waited'),
      );
      for (const t of [
        'satisfaction',
        'information-confirmed',
        'trial-result',
        'ate',
        'rested',
      ])
        expect(extra).not.toContain(t);
      expect(actor(w).wellbeing).toEqual(actor(idleOf(w)).wellbeing);
    }
    const text = JSON.stringify(
      all.flatMap((x) => mine(x).map((e) => [e.type, e.description, e.data])),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
    expect(text).not.toMatch(/"state":"(active|limited)"/);
  });
});
