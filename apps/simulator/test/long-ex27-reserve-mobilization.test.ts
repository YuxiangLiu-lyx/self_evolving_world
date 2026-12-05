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

const id = 'mobilize-physiological-reserves';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const KNOWLEDGE = `${id}:gate`;
const FASTING = 'assess-fasting-metabolism';
const FASTING_REPORTS = `long:${FASTING}:reports`;
const THERMO_STATE = 'long:work:reserve-thermoregulation';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'reserve-mobilization-assessed',
  'reserve-support-blocked',
  'reserve-mobilization-refused',
  'reserve-mobilization-stopped',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 158 packages registered before this one. */
const EXISTING_DIGEST =
  '384785a6c2130dcf353e1cc65fd64d1207ca09ca6f1fdd894e6703fb39bf2b97';
/** The same map over the first 157, as asserted by assess-fasting-metabolism@1. */
const FASTING_DIGEST =
  'b3b55c775e2f3cd032a61dd303ae9e94de1ff68d3dd819b35556e0ecb510cd3e';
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
];
/** Rook's round-137 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34.55, y: 9.1 };
const ROUND137 = {
  health: 35.69798572,
  energy: 28.61713058,
  satiety: 0,
  temperature: 1.54584288,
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
const fastingTypes = (w: V7World) =>
  w.events
    .filter((e) => e.actor === 'rook' && e.type.startsWith('fasting-'))
    .map((e) => e.type);
const ok = (r: Round) => {
  expect(r.outcomes.rook?.success, r.outcomes.rook?.reason).toBe(true);
  expect(r.outcomes.rook?.complete).toBe(true);
  return r.world;
};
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
/** A refused or blocked attempt spends nothing and leaves the world as an idle round would,
 * apart from its own event and the operation record. */
function free(
  w: V7World,
  action: V7Action,
  type: string,
  why: RegExp,
  delegated: string[] = [],
) {
  const r = step(w, { rook: action }),
    idle = step(w).world;
  expect(types(r.world)).toEqual([...types(idle), type]);
  expect(fastingTypes(r.world)).toEqual([...fastingTypes(idle), ...delegated]);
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
    paidEnergy: 0,
    paid: { energy: 0, rounds: 0 },
    conversion: 0,
    basalDemandSupplied: 0,
    debits: { energy: 0, substrate: 0 },
    reward: 'none',
    visual: { animate: false, eatingShown: false, healingShown: false },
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
/** Rook as at round 137: inside cave-1, starving, body 1.55, nothing owned, and the learned
 * reserve-thermoregulation controller (blocked by its satiety floor). */
const ROOK = (() => {
  const w = v7Clone(STUDIED);
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, ROUND137);
  if (!a.mastered.includes('reserve-thermoregulation'))
    a.mastered.push('reserve-thermoregulation');
  w.stacks = w.stacks.filter((s) => s.owner !== 'rook');
  return w;
})();
const rook137 = () => v7Clone(ROOK);
const IDLE = step(rook137()).world;
const ASSESSED = ok(step(rook137(), { rook: act('assess') }));
const gateOf = (w: V7World, type = 'reserve-mobilization-assessed') =>
  one(w, type).data.gate as V7Data;
/** An authorization opened in an earlier round (as if a trial had been granted). */
function authorized(w: V7World) {
  actor(w).extensionState[STATE] = {
    operation: id,
    actor: 'rook',
    assessedTick: w.tick - 1,
    assessment: 'fasting-test',
    authorization: { mode: 'trial', tick: w.tick, maxDebit: 0.5, duration: 2 },
    supportedRounds: 1,
    lastSupportedTick: w.tick - 1,
    status: 'authorized',
    stopReason: null,
  };
  return w;
}

describe('mobilizing physiological reserves in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[16]).toBe(pkg);
    expect(V7_PACKAGES[158]).toBe(pkg);
    expect(scoped.slice(0, 17)).toEqual([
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
      'assess-fasting-metabolism@1',
      'long.assess-fasting-metabolism',
      'reserve-thermoregulation@1',
      'forestPhysiology',
      'forest.rest',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'LONG_EX27_FASTING_ASSESSMENT',
      'FASTING_MISSING',
      'THERMO',
      'forestPhysiology',
      'FOREST_BASE',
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
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'reserve-mobilization-assessed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['assess', 'trial', 'continue', 'stop']);
    expect(props.maxDebit).toEqual({
      type: 'number',
      minimum: 0,
      maximum: 0.5,
    });
    expect(props.duration).toEqual({ type: 'integer', enum: [1, 2] });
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
    expect(existing).toHaveLength(158);
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 157))).toBe(FASTING_DIGEST);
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

  it('takes one study round at no energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { rook: act('assess') });
    expect(early.outcomes.rook?.success).toBe(false);
    expect(early.outcomes.rook?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { rook: LEARN });
    expect(learned.outcomes.rook?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('assesses Rook at round 137 through the fasting assessment (one round, 0.2 energy, its report), then runs the gate: the energy pool regenerates for free', () => {
    const w = ASSESSED;
    expect(w.tick).toBe(ROOK.tick + 1);
    // The delegated assessment ran unchanged, with its own events and report.
    expect(fastingTypes(w)).toEqual([
      'fasting-assessment-started',
      'fasting-assessment-completed',
    ]);
    expect(types(w)).toEqual(['reserve-mobilization-assessed']);
    // Only the delegated 0.2 differs from an idle round: hunger, starvation and cold go on.
    expect(vitals(w).energy).toBeCloseTo(vitals(IDLE).energy - 0.2, 8);
    expect(vitals(w).health).toBe(vitals(IDLE).health);
    expect(vitals(w).satiety).toBe(vitals(IDLE).satiety);
    expect(vitals(w).temperature).toBe(vitals(IDLE).temperature);
    expect(vitals(IDLE).health).toBeLessThan(ROUND137.health - 8);
    const reports = actor(w).extensionState[FASTING_REPORTS] as V7Data[];
    expect(reports).toHaveLength(1);
    const fastingReport = reports[0] as V7Data;
    expect(fastingReport).toMatchObject({
      actor: 'rook',
      mode: 'assess',
      status: 'unresolved',
      trial: 'unavailable',
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
      readings: {
        body: ROUND137,
        enclosure: { id: 'cave-1', revision: 'foundation-forest@1' },
      },
    });
    const e = one(w, 'reserve-mobilization-assessed');
    expect(e.data).toMatchObject({
      status: 'blocked',
      trial: 'unavailable',
      paidEnergy: 0.2,
      paid: { energy: 0.2, rounds: 1 },
      conversion: 0,
      basalDemandSupplied: 0,
      assessment: {
        report: fastingReport.report,
        status: 'unresolved',
        revision: 'assess-fasting-metabolism@1',
      },
      fallback: {
        action: 'rest',
        handler: 'forest.rest',
        duration: 1,
        executed: false,
        safety: 'not established',
      },
    });
    expect((e.data.fallback as V7Data).nature).toMatch(
      /^energy-recovery fallback only: not starvation stabilisation, nutrition or warming/,
    );
    // The gate: rest restores energy with no satiety, health or material debit.
    const gate = gateOf(w);
    expect(gate).toMatchObject({
      regenerates: true,
      justified: false,
      rule: null,
      basalDemand: 'not represented: the ordinary update draws no energy',
      conversionYield: 'not represented',
      overhead: 'not represented',
      applicability: 'not represented',
      energy: {
        classification: 'effort capacity, not a finite metabolisable reserve',
        mobilisableFraction: 'not represented',
        replenishment: {
          measured: true,
          recovered: 4,
          satietyDebit: 0,
          healthDebit: 0,
          materialDebit: false,
          free: true,
        },
      },
      starvation: {
        measured: true,
        starvationLoss: 8,
        difference: 0,
        energyDraw: 0,
        debitTested: 0.5,
      },
    });
    const s = gate.starvation as V7Data;
    expect(s.healthLossWithDebit).toBe(s.healthLossWithoutDebit);
    expect(Number(s.healthLossWithoutDebit)).toBeGreaterThan(8);
    const missing = gate.missing as string[];
    expect(missing[0]).toMatch(
      /^a finite metabolisable reserve: .*forest\.rest restores \(\+4 a round, cap 40\) with no satiety, health or material debit$/,
    );
    expect(missing).toContain(
      'a conversion yield from energy units to basal demand, with units',
    );
    expect(missing).toContain('the mobilisable fraction of measured energy');
    expect(missing).toContain('a mobilisation overhead, with units');
    expect(missing.some((m) => /fixed 8 a round at satiety 0/.test(m))).toBe(
      true,
    );
    expect(missing).toHaveLength(8);
    expect(gate.related).toMatch(/not a basal yield/);
    expect(actor(w).extensionState[STATE]).toMatchObject({
      assessedTick: ASSESSED.tick,
      assessment: fastingReport.report,
      authorization: null,
      status: 'assessed',
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      subject: id,
      verified: false,
      evidence: e.id,
      value: { trial: 'unavailable', justified: false },
    });
  });

  it('blocks trial and continue before any cost after a fresh assessment, naming the missing quantities, with zero conversion', () => {
    for (const mode of ['trial', 'continue']) {
      const w = free(
        ASSESSED,
        act(mode),
        'reserve-support-blocked',
        /blocked before any payment: zero conversion/,
      );
      const d = one(w, 'reserve-support-blocked').data;
      expect(d).toMatchObject({
        mode,
        status: 'blocked',
        requested: { maxDebit: 0.5, duration: 1 },
        predicted: null,
        terminationReason: 'blocked before payment',
        gate: { regenerates: true, justified: false, rule: null },
        ordinaryComparison: { difference: 0 },
        fallback: { executed: false },
        visual: {
          component: 'physiological-reserve-support',
          state: 'blocked',
          label: 'blocked',
        },
      });
      const failed = d.failedGuards as string[];
      expect(failed).toContain('a verified finite reserve and conversion rule');
      if (mode === 'trial') expect(failed).toHaveLength(1);
      else
        expect(failed).toContain(
          'a supported step in the immediately preceding round',
        );
      expect(d.missing).toEqual([
        ...failed,
        ...((d.gate as V7Data).missing as string[]),
      ]);
      expect((d.measured as V7Data).preState).toEqual(
        (d.measured as V7Data).postState,
      );
      expect(actor(w).extensionState[STATE]).toMatchObject({
        authorization: null,
        status: 'blocked',
        supportedRounds: 0,
      });
    }
    // Without a fresh assessment the guards name it too; still nothing is spent.
    const stale = free(
      rook137(),
      act('trial', { maxDebit: 0.3, duration: 2 }),
      'reserve-support-blocked',
      /zero conversion/,
    );
    const d = one(stale, 'reserve-support-blocked').data;
    expect(d.requested).toEqual({ maxDebit: 0.3, duration: 2 });
    expect(d.failedGuards).toContain(
      'a fresh assessment of this operation, in this or the previous round',
    );
    // Weak or fed bodies are blocked the same way, at no cost.
    const weak = v7Clone(ASSESSED);
    Object.assign(actor(weak).vitals, { health: 19, satiety: 5, energy: 10.3 });
    const b = free(weak, act('trial'), 'reserve-support-blocked', /blocked/);
    const failed = one(b, 'reserve-support-blocked').data
      .failedGuards as string[];
    expect(failed.slice(0, 3)).toEqual([
      'health at least 20 (now 19)',
      'satiety 0 (now 5)',
      'energy at least 10 after the step (now 10.3, ceiling 0.5)',
    ]);
  });

  it('validates the 0.5 ceiling, the duration and the body: all refused before any cost', () => {
    for (const args of [
      { maxDebit: 0.6 },
      { maxDebit: -1 },
      { duration: 3 },
      { duration: 1.5 },
    ]) {
      const bad = step(ASSESSED, { rook: act('trial', args) });
      expect(bad.outcomes.rook?.success).toBe(false);
      expect(vitals(bad.world)).toEqual(vitals(step(ASSESSED).world));
      expect(types(bad.world)).toEqual([]);
    }
    free(
      ASSESSED,
      act('trial', { maxDebit: 0 }),
      'reserve-mobilization-refused',
      /above 0 and at most 0\.5/,
    );
    for (const mode of ['assess', 'trial', 'continue', 'stop'])
      free(
        ASSESSED,
        act(mode, { body: 'tarn' }),
        'reserve-mobilization-refused',
        /only your own body/,
      );
    // Naming your own body is accepted.
    const own = ok(step(rook137(), { rook: act('assess', { body: 'rook' }) }));
    expect(types(own)).toEqual(['reserve-mobilization-assessed']);
  });

  it('refuses assess at no cost when the delegated checks refuse: collapsed, low energy and a dead body', () => {
    const weak = rook137();
    actor(weak).vitals.health = 19.9;
    const w = free(
      weak,
      act('assess'),
      'reserve-mobilization-refused',
      /delegated assessment refused: your health 19\.9 is below 20/,
      ['fasting-assessment-refused'],
    );
    expect(fastingTypes(w)).toContain('fasting-assessment-refused');
    const poor = rook137();
    actor(poor).vitals.energy = 10.1;
    free(
      poor,
      act('assess'),
      'reserve-mobilization-refused',
      /energy 10\.1 is below 10\.2/,
      ['fasting-assessment-refused'],
    );
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    for (const mode of ['assess', 'trial', 'continue']) {
      const dead = rook137();
      actor(dead).vitals.health = 0;
      handler({
        world: dead,
        actor: actor(dead),
        action: act(mode),
        work: { remaining: 1, spend: () => undefined },
        emit: () => undefined,
      });
      expect(vitals(dead).energy).toBe(ROUND137.energy);
      expect(types(dead)).toEqual(['reserve-mobilization-refused']);
      expect(one(dead, 'reserve-mobilization-refused').data.reason).toBe(
        'you are not alive',
      );
    }
  });

  it('changes nothing beyond paid costs: starvation loss, thermoregulation floor and controlled-exertion unchanged', () => {
    const idle = step(ASSESSED).world,
      blocked = step(ASSESSED, { rook: act('trial') }).world;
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
    for (const w of [IDLE, ASSESSED, blocked])
      expect(thermo(w)).toMatchObject({ state: 'blocked', reserveDebit: 0 });
    // Above its floor the controller runs exactly as at rest in an assessed round.
    const fed = rook137();
    actor(fed).vitals.satiety = 30;
    const rest = step(fed).world,
      done = ok(step(fed, { rook: act('assess') }));
    expect(thermo(done)).toMatchObject({
      state: (thermo(rest) as V7Data).state,
      reserveDebit: (thermo(rest) as V7Data).reserveDebit,
      generatedHeat: (thermo(rest) as V7Data).generatedHeat,
    });
    expect(vitals(done).temperature).toBe(vitals(rest).temperature);
    for (const w of [ASSESSED, blocked, done])
      expect(
        w.events.filter(
          (e) =>
            e.actor === 'rook' &&
            (/exertion/.test(e.type) || ['rested', 'ate'].includes(e.type)),
        ),
      ).toEqual([]);
  });

  it('stops free, ends an open authorization at stop, at a fresh assessment and at death without charge or refund', () => {
    const s = free(
      ASSESSED,
      act('stop'),
      'reserve-mobilization-stopped',
      /Stopped \(stop\): nothing was open/,
    );
    expect(one(s, 'reserve-mobilization-stopped').data).toMatchObject({
      status: 'stopped',
      wasOpen: false,
      visual: { label: 'stopped' },
    });
    const open = free(
      authorized(v7Clone(ASSESSED)),
      act('stop'),
      'reserve-mobilization-stopped',
      /Authorization ended \(stop\) before any commit/,
    );
    expect(one(open, 'reserve-mobilization-stopped').data).toMatchObject({
      wasOpen: true,
      cause: 'stop',
    });
    expect(actor(open).extensionState[STATE]).toMatchObject({
      authorization: null,
      status: 'stopped',
      stopReason: 'stop',
    });
    // A fresh assessment supersedes an open authorization: resume needs fresh checks.
    const fresh = ok(step(authorized(rook137()), { rook: act('assess') }));
    expect(types(fresh)).toEqual([
      'reserve-mobilization-stopped',
      'reserve-mobilization-assessed',
    ]);
    expect(one(fresh, 'reserve-mobilization-stopped').data.cause).toBe(
      'superseded',
    );
    // continue over an open authorization is still blocked and closes it.
    const cont = free(
      authorized(v7Clone(ASSESSED)),
      act('continue'),
      'reserve-support-blocked',
      /Continue blocked/,
    );
    expect(actor(cont).extensionState[STATE]).toMatchObject({
      authorization: null,
      status: 'blocked',
    });
    // Death ends an open authorization once; nothing is restored.
    const dying = authorized(v7Clone(ASSESSED));
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter(
      (e) => e.type === 'reserve-mobilization-stopped' && e.tick === d.tick,
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      cause: 'death',
      wasOpen: true,
      paidEnergy: 0,
    });
  });

  it('emits its events with their metadata, no reward event and no excluded word', () => {
    const w = ASSESSED;
    for (const e of mine(w)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        handler: `long.${id}`,
        actor: 'rook',
        round: w.tick,
        mode: 'assess',
        reward: 'none',
        units: { energy: expect.stringMatching(/not calories/) as unknown },
        debits: { energy: 0, substrate: 0, delegatedAssessment: 0.2 },
        visual: {
          component: 'physiological-reserve-support',
          animate: false,
          eatingShown: false,
          healingShown: false,
          warmingShown: false,
          stockShown: false,
        },
      });
      expect((e.data.sourceRuleRefs as V7Data[]).map((r) => r.id)).toEqual([
        'forestPhysiology',
        'forest.rest',
        FASTING,
      ]);
      expect(e.data.measured).toMatchObject({
        preState: expect.any(Object) as unknown,
        postState: expect.any(Object) as unknown,
      });
      expect(e.data.qualified).toBeUndefined();
    }
    const extra = w.events
      .filter((e) => e.actor === 'rook' && e.tick === w.tick)
      .map((e) => e.type)
      .filter((t) => !MINE.has(t) && !t.startsWith('fasting-'));
    expect(extra).toEqual(
      IDLE.events
        .filter((e) => e.actor === 'rook' && e.tick === w.tick)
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
    expect(actor(w).wellbeing.total).toBeLessThanOrEqual(
      actor(IDLE).wellbeing.total,
    );
    const trial = step(ASSESSED, { rook: act('trial') }).world;
    const cont = step(ASSESSED, { rook: act('continue') }).world;
    const stop = step(authorized(v7Clone(ASSESSED)), {
      rook: act('stop'),
    }).world;
    const other = step(ASSESSED, {
      rook: act('trial', { body: 'tarn' }),
    }).world;
    const statuses = [trial, cont, stop, other].flatMap((x) =>
      mine(x)
        .filter((e) => e.tick === x.tick)
        .map((e) => e.data.status),
    );
    expect(statuses).toEqual(['blocked', 'blocked', 'stopped', 'blocked']);
    const text = JSON.stringify(
      [w, trial, cont, stop, other].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
    expect(text).not.toMatch(/support delivered|partial/);
  });
});
