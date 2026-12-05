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

const id = 'assess-fasting-metabolism';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const KNOWLEDGE = `${id}:report`;
const THERMO_STATE = 'long:work:reserve-thermoregulation';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'fasting-assessment-started',
  'fasting-assessment-completed',
  'fasting-support-unresolved',
  'fasting-assessment-refused',
  'fasting-assessment-interrupted',
  'fasting-assessment-stopped',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 157 packages registered before this one. */
const EXISTING_DIGEST =
  'b3b55c775e2f3cd032a61dd303ae9e94de1ff68d3dd819b35556e0ecb510cd3e';
/** The same map over the first 156, as asserted by examine-material-by-touch@1. */
const TACTILE_DIGEST =
  '4851377cf244f57ac252244c476539780b5d958c18fa73da69f727643f496bd5';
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
];
/** Tarn's round-136 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 35.3, y: 9 };
const ROUND136 = {
  health: 60.95498853,
  energy: 18.16643314,
  satiety: 0,
  temperature: 1.73467001,
};
const OUTSIDE = { x: 30.2, y: 12.2 };
const MISSING = [
  'a basal metabolic demand per round, with units',
  'a rule by which energy or any other represented reserve meets that demand',
  'a starvation loss that depends on unmet demand (it is a fixed loss while satiety is 0)',
  'a physiological mobilisation pathway, with its rate and limits',
  'a verified conversion yield between energy and that demand, with units',
  'conversion costs and losses',
  'the body temperature and health conditions under which mobilisation applies',
  'a represented body store (such as fat) apart from energy, satiety and health',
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
const actor = (w: V7World, who = 'tarn'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'tarn' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
  expect(r.outcomes.tarn?.complete).toBe(true);
  return r.world;
};
const act = (mode: string): V7Action => ({ interface: id, args: { mode } });
const vitals = (w: V7World) => actor(w).vitals;
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (w: V7World) =>
  one(w, 'fasting-assessment-completed').data.report as V7Data;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** A refused attempt spends nothing and leaves the world as an idle round would, apart from
 * its own event. */
function refused(w: V7World, action: V7Action, type: string, why: RegExp) {
  const r = step(w, { tarn: action }),
    idle = step(w).world;
  expect(r.outcomes.tarn?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), type]);
  expect(r.outcomes.tarn?.reason).toMatch(why);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(one(r.world, type).data).toMatchObject({
    paidEnergy: 0,
    paid: { energy: 0, rounds: 0 },
    visual: { animate: false, supportShown: false },
  });
  return r.world;
}

/** Tarn studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { tarn: LEARN });
  expect(r.outcomes.tarn?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Tarn as at round 136: inside cave-1, starving, body 1.73, nothing owned, and the learned
 * reserve-thermoregulation controller (blocked by its satiety floor). */
const TARN = (() => {
  const w = v7Clone(STUDIED);
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, ROUND136);
  if (!a.mastered.includes('reserve-thermoregulation'))
    a.mastered.push('reserve-thermoregulation');
  w.stacks = w.stacks.filter((s) => s.owner !== 'tarn');
  return w;
})();
const tarn136 = () => v7Clone(TARN);
const IDLE = step(tarn136()).world;
const ASSESSED = ok(step(tarn136(), { tarn: act('assess') }));
/** A step paid in an earlier round that never reported (a round cut short). */
function opened(w: V7World) {
  actor(w).extensionState[STATE] = {
    operation: id,
    actionId: 'fasting-test-open',
    actor: 'tarn',
    mode: 'assess',
    status: 'started',
    tick: w.tick,
    paidEnergy: 0.2,
    report: null,
    stopReason: null,
  };
  return w;
}

describe('assessing fasting metabolism in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[15]).toBe(pkg);
    expect(scoped.slice(0, 16)).toEqual([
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
      'assess-cold-response@1',
      'reserve-thermoregulation@1',
      'controlled-exertion@1',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'coldReadings',
      'thermoRecord',
      'thermoRuns',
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
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'fasting-assessment-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'trial',
      'monitor',
      'stop',
    ]);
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
    expect(existing).toHaveLength(157);
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 156))).toBe(TACTILE_DIGEST);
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
    const early = step(g, { tarn: act('assess') });
    expect(early.outcomes.tarn?.success).toBe(false);
    expect(early.outcomes.tarn?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { tarn: LEARN });
    expect(learned.outcomes.tarn?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('assesses Tarn at round 136 for one round and 0.2 energy: unresolved, represented rules apart from missing facts, and no change beyond the debit', () => {
    const w = ASSESSED;
    expect(w.tick).toBe(TARN.tick + 1);
    expect(types(w)).toEqual([
      'fasting-assessment-started',
      'fasting-assessment-completed',
    ]);
    // Only the 0.2 debit differs from an idle round: hunger, starvation and cold go on.
    expect(vitals(w).energy).toBeCloseTo(vitals(IDLE).energy - 0.2, 8);
    expect(vitals(w).health).toBe(vitals(IDLE).health);
    expect(vitals(w).satiety).toBe(vitals(IDLE).satiety);
    expect(vitals(w).temperature).toBe(vitals(IDLE).temperature);
    expect(vitals(IDLE).health).toBeLessThan(ROUND136.health - 8);
    const r = report(w);
    expect(r).toMatchObject({
      actor: 'tarn',
      mode: 'assess',
      observedAt: w.tick,
      status: 'unresolved',
      trial: 'unavailable',
      handler: `long.${id}`,
      revision: REVISION,
      missing: MISSING,
      change: null,
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
      experience: 'none: no reward, comfort or satisfaction',
      reserve: {
        energyBefore: ROUND136.energy,
        actionCost: 0.2,
        floor: 10,
        aboveFloor: 7.96643314,
      },
      readings: {
        tick: w.tick,
        body: ROUND136,
        indoor: true,
        enclosure: { id: 'cave-1', revision: 'foundation-forest@1' },
      },
    });
    const f = r.findings as Record<string, string>;
    expect(f.starvation).toMatch(/^active: your satiety is 0.*takes 8 health/);
    for (const k of [
      'energyForBasalMetabolism',
      'basalDemand',
      'unmetDemand',
      'mobilisation',
      'conversionYield',
      'conversionCosts',
      'applicability',
    ])
      expect(f[k]).toMatch(/^not represented/);
    expect(f.unmetDemand).toMatch(/fixed 8 a round/);
    expect(f.support).toMatch(/^unavailable.*bound is 0/);
    // Verified rules carry their source and revision.
    const rules = (r.verified as V7Data).rules as V7Data[];
    expect(rules.map((x) => x.rule)).toEqual([
      'hunger',
      'starvation loss',
      'thermal loss',
      'energy',
      'satiety gain',
      'energy to heat',
    ]);
    expect(rules[0]).toMatchObject({
      value: 0.9,
      revision: 'foundation-forest@1',
    });
    expect(rules[1]).toMatchObject({ value: 8, source: 'forestPhysiology' });
    // The modelled same-round baseline at rest matches the real round exactly and shows that
    // the body update draws no energy.
    expect(r.modelled).toMatchObject({
      starvationLoss: 8,
      energyChange: 0,
      energyBasis: 'the ordinary update draws no energy',
      after: {
        health: vitals(w).health,
        satiety: vitals(w).satiety,
        energy: vitals(w).energy,
        temperature: vitals(w).temperature,
      },
    });
    const m = r.modelled as V7Data;
    expect(Number(m.healthLoss)).toBeCloseTo(8 + Number(m.thermalLoss), 8);
    expect(Number(m.thermalLoss)).toBeGreaterThan(0);
    const sources = (r.sources as V7Data[]).map((s) => s.id);
    expect(sources).toEqual([
      'tarn',
      'cave-1',
      'forestPhysiology',
      'reserve-thermoregulation@1',
      'controlled-exertion@1',
      'assess-cold-response@1',
    ]);
    expect(reports(w)).toEqual([r]);
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      report: r.report,
      paidEnergy: 0.2,
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      key: KNOWLEDGE,
      subject: id,
      tick: w.tick,
      verified: false,
      evidence: one(w, 'fasting-assessment-completed').id,
      value: { status: 'unresolved', trial: 'unavailable', missing: MISSING },
    });
    // Outside, the enclosure is read now, never from remembered proximity.
    const out = tarn136();
    actor(out).position = { ...OUTSIDE };
    const o = ok(step(out, { tarn: act('assess') }));
    expect(report(o).readings).toMatchObject({
      indoor: false,
      enclosure: null,
    });
    expect((report(o).sources as V7Data[]).map((s) => s.id)).not.toContain(
      'cave-1',
    );
  });

  it('reports infeasible with no energy above the floor, and starvation inactive above satiety 0', () => {
    const low = tarn136();
    actor(low).vitals.energy = 10.2;
    const l = ok(step(low, { tarn: act('assess') }));
    expect(report(l)).toMatchObject({
      status: 'infeasible-under-stated-conditions',
      reserve: { aboveFloor: 0 },
    });
    expect(vitals(l).energy).toBeCloseTo(10, 8);
    const fed = tarn136();
    Object.assign(actor(fed).vitals, { satiety: 30, temperature: 20 });
    const f = ok(step(fed, { tarn: act('assess') }));
    expect(report(f).status).toBe('unresolved');
    expect((report(f).findings as V7Data).starvation).toMatch(
      /^not active now/,
    );
    expect((report(f).modelled as V7Data).starvationLoss).toBe(0);
  });

  it('monitors for one round and 0.2 energy, measuring the change since the last report', () => {
    const idle = step(ASSESSED).world;
    const w = ok(step(ASSESSED, { tarn: act('monitor') }));
    expect(types(w).filter((t) => t.endsWith('completed'))).toHaveLength(1);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    expect(vitals(w).health).toBe(vitals(idle).health);
    const r = report(w);
    expect(r).toMatchObject({ mode: 'monitor', status: 'unresolved' });
    expect(r.change).toMatchObject({
      since: report(ASSESSED).report,
      from: ASSESSED.tick,
      to: w.tick,
      rounds: 1,
      satiety: 0,
    });
    const moved = r.change as V7Data;
    expect(Number(moved.health)).toBeCloseTo(
      vitals(ASSESSED).health - ROUND136.health,
      7,
    );
    expect(Number(moved.energy)).toBeCloseTo(
      vitals(ASSESSED).energy - ROUND136.energy,
      7,
    );
    expect(Number(moved.health)).toBeLessThan(-8);
    // The person's own record of the round's starvation injury.
    expect(moved).toMatchObject({
      rememberedStarvationRounds: 1,
      modelledStarvationLoss: 8,
    });
    expect(reports(w)).toHaveLength(2);
    expect(reports(w)[0]).toEqual(report(ASSESSED));
    // Without an earlier report there is nothing to compare: change is null.
    const first = ok(step(tarn136(), { tarn: act('monitor') }));
    expect(report(first).change).toBeNull();
  });

  it('refuses trial before any cost as unavailable, naming the missing facts; no support, satiety, health or energy change', () => {
    const w = refused(
      tarn136(),
      act('trial'),
      'fasting-support-unresolved',
      /Trial unavailable/,
    );
    expect(one(w, 'fasting-support-unresolved').data).toMatchObject({
      mode: 'trial',
      status: 'unresolved',
      trial: 'unavailable',
      missing: MISSING,
      bound: 0,
      reward: 'none',
    });
    expect(types(w)).not.toContain('fasting-assessment-started');
    // Weak bodies get the same free answer; the trial never becomes a paid step.
    const weak = tarn136();
    actor(weak).vitals.health = 19;
    refused(weak, act('trial'), 'fasting-support-unresolved', /unavailable/);
    expect(pkgOf().events).not.toContain('metabolic-support-applied');
  });

  it('refuses assess and monitor before any cost: collapsed, low energy, an invalid mode and a dead body', () => {
    for (const mode of ['assess', 'monitor']) {
      const weak = tarn136();
      actor(weak).vitals.health = 19.9;
      refused(
        weak,
        act(mode),
        'fasting-assessment-refused',
        /health 19\.9 is below 20/,
      );
      const poor = tarn136();
      actor(poor).vitals.energy = 10.1;
      refused(
        poor,
        act(mode),
        'fasting-assessment-refused',
        /energy 10\.1 is below 10\.2/,
      );
    }
    // Undeclared values fail validation before the handler, at no cost.
    for (const action of [act('mobilise'), act('')]) {
      const bad = step(tarn136(), { tarn: action });
      expect(bad.outcomes.tarn?.success).toBe(false);
      expect(vitals(bad.world)).toEqual(vitals(IDLE));
      expect(types(bad.world)).toEqual([]);
    }
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const call = (w: V7World, action: V7Action) =>
      handler({
        world: w,
        actor: actor(w),
        action,
        work: { remaining: 1, spend: () => undefined },
        emit: () => undefined,
      });
    const odd = tarn136();
    call(odd, act('mobilise'));
    expect(types(odd)).toEqual(['fasting-assessment-refused']);
    expect(vitals(odd)).toEqual(vitals(TARN));
    // A dead body: the handler refuses every mode at no cost (the kernel gives the dead no turn).
    for (const mode of ['assess', 'monitor', 'trial']) {
      const dead = tarn136();
      actor(dead).vitals.health = 0;
      call(dead, act(mode));
      expect(vitals(dead).energy).toBe(ROUND136.energy);
      expect(types(dead)).toEqual(['fasting-assessment-refused']);
      expect(one(dead, 'fasting-assessment-refused').data.reason).toBe(
        'you are not alive',
      );
      expect(reports(dead)).toEqual([]);
      expect(actor(dead).extensionState[STATE]).toBeUndefined();
    }
  });

  it('stops free, closes a step paid but not reported without refund, starts afresh and ends an open step at death keeping completed reports', () => {
    const s = ok(step(tarn136(), { tarn: act('stop') }));
    expect(vitals(s)).toEqual(vitals(IDLE));
    expect(types(s)).toEqual(['fasting-assessment-stopped']);
    expect(one(s, 'fasting-assessment-stopped').data).toMatchObject({
      paidEnergy: 0,
      status: 'stopped',
    });
    // A step paid in a round cut short: stop ends it free and refunds nothing.
    const c = ok(step(opened(tarn136()), { tarn: act('stop') }));
    expect(vitals(c)).toEqual(vitals(step(opened(tarn136())).world));
    expect(types(c)).toEqual(['fasting-assessment-interrupted']);
    expect(one(c, 'fasting-assessment-interrupted').data).toMatchObject({
      actionId: 'fasting-test-open',
      status: 'interrupted',
      cause: 'stop',
      paidEnergy: 0.2,
      visual: { state: 'interrupted' },
    });
    expect(reports(c)).toEqual([]);
    expect(actor(c).extensionState[STATE]).toMatchObject({
      status: 'interrupted',
    });
    // A new request supersedes it and is a fresh paid step with fresh checks.
    const f = ok(step(opened(tarn136()), { tarn: act('assess') }));
    expect(types(f)).toEqual([
      'fasting-assessment-interrupted',
      'fasting-assessment-started',
      'fasting-assessment-completed',
    ]);
    expect(one(f, 'fasting-assessment-interrupted').data.cause).toBe(
      'superseded',
    );
    expect(vitals(f).energy).toBeCloseTo(vitals(IDLE).energy - 0.2, 8);
    // Death with an open step: it ends without a report, nothing is refunded, reports stay.
    const dying = opened(v7Clone(ASSESSED));
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter(
      (e) => e.type === 'fasting-assessment-interrupted',
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({ cause: 'death', paidEnergy: 0.2 });
    expect(reports(d)).toEqual(reports(ASSESSED));
    expect(mine(d).some((e) => e.type === 'fasting-assessment-completed')).toBe(
      false,
    );
  });

  it('leaves the reserve-thermoregulation satiety floor and controlled-exertion unchanged', () => {
    // At satiety 0 the controller stays blocked by its floor in an assessed round as at rest.
    const blocked = (w: V7World) =>
      (actor(w).extensionState[THERMO_STATE] as V7Data | undefined)?.lastStep;
    expect(blocked(IDLE)).toMatchObject({ state: 'blocked', reserveDebit: 0 });
    expect(blocked(ASSESSED)).toMatchObject({
      state: 'blocked',
      reserveDebit: 0,
    });
    // Above its floor it runs exactly as at rest: the same debit and heat.
    const fed = tarn136();
    actor(fed).vitals.satiety = 30;
    const rest = step(fed).world,
      done = ok(step(fed, { tarn: act('assess') }));
    expect(blocked(done)).toMatchObject({
      state: (blocked(rest) as V7Data).state,
      reserveDebit: (blocked(rest) as V7Data).reserveDebit,
      generatedHeat: (blocked(rest) as V7Data).generatedHeat,
    });
    expect(vitals(done).temperature).toBe(vitals(rest).temperature);
    const thermo = V7_PACKAGES.find((p) => p.id === 'reserve-thermoregulation');
    expect(JSON.stringify(thermo)).toMatch(/satiety/);
    // No exertion event or effort heat in an assessed round.
    for (const w of [ASSESSED, done])
      expect(
        w.events.filter((e) => e.actor === 'tarn' && /exertion/.test(e.type)),
      ).toEqual([]);
  });

  it('emits its events with their metadata, no reward event and no excluded word', () => {
    const w = ASSESSED,
      actionId = report(w).report;
    for (const e of mine(w)) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        actor: 'tarn',
        round: w.tick,
        actionId,
        mode: 'assess',
        paid: { energy: 0.2, rounds: 1 },
        reward: 'none',
        units: {
          energy: expect.stringMatching(/not calories/) as unknown,
        },
        visual: {
          component: 'fasting-metabolism-assessment',
          animate: false,
          supportShown: false,
        },
      });
      expect(Array.isArray(e.data.evidenceRefs)).toBe(true);
      expect(typeof e.data.committedProgress).toBe('string');
      expect(typeof e.data.limitations).toBe('string');
      expect(e.data.vitals).toBeDefined();
      expect(e.data.qualified).toBeUndefined();
    }
    expect(one(w, 'fasting-assessment-started').data).toMatchObject({
      status: 'started',
      visual: { state: 'started' },
    });
    expect(one(w, 'fasting-assessment-completed').data).toMatchObject({
      status: 'unresolved',
      visual: { state: 'completed' },
    });
    // No reward, satisfaction, confirmation, trial, food or warmth event this round.
    const extra = w.events
      .filter((e) => e.actor === 'tarn' && e.tick === w.tick)
      .map((e) => e.type)
      .filter((t) => !MINE.has(t));
    expect(extra).toEqual(
      IDLE.events
        .filter((e) => e.actor === 'tarn' && e.tick === IDLE.tick)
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
    const trial = step(tarn136(), { tarn: act('trial') }).world;
    const monitor = ok(step(ASSESSED, { tarn: act('monitor') }));
    const stop = step(opened(tarn136()), { tarn: act('stop') }).world;
    const text = JSON.stringify(
      [w, trial, monitor, stop].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
