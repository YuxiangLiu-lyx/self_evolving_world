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

const id = 'assess-cold-response';
const REVISION = `${id}@1`;
const PREFIX = 'physiological-';
const REPORTS = `long:${id}:reports`;
const STATE = `long:work:${id}`;
const KNOWLEDGE = `${id}:report`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'physiological-assessment-completed',
  'physiological-monitoring-started',
  'physiological-monitoring-completed',
  'physiological-assessment-refused',
  'physiological-response-stopped',
];
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 151 packages registered before this change (computed with only
 * this package appended; the 150 before assess-friction-ignition@1 still match its own digest). */
const EXISTING_DIGEST =
  '3f72a8f3ddabee542be49c0bada34f1d0b7c3d919313dc821f72c6982760a4fe';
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
];
/** Tarn's round-88 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 34, y: 8.5 };
const ROUND88 = {
  health: 94.39201959,
  energy: 39.8,
  satiety: 42.2,
  temperature: 5.54550836,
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
const actor = (w: V7World, who = 'tarn'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'tarn' && e.type.startsWith(PREFIX));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === `${PREFIX}${type}`);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
  expect(r.outcomes.tarn?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const vitals = (w: V7World) => actor(w).vitals;
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (e: V7Event) => e.data.report as V7Data;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const visibleText = (w: V7World) =>
  JSON.stringify(
    w.events
      .filter((e) => e.type.startsWith(PREFIX))
      .map((e) => [e.type, e.description, e.data]),
  );
/** A refused attempt spends nothing, makes no report and leaves the world as an idle round
 * would, apart from its own refused event. */
function refused(w: V7World, action: V7Action, reason: RegExp) {
  const r = step(w, { tarn: action }),
    idle = step(w).world;
  expect(r.outcomes.tarn?.reason).toMatch(reason);
  expect(r.outcomes.tarn?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([
    ...types(idle),
    `${PREFIX}assessment-refused`,
  ]);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  return r.world;
}

/** Tarn studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { tarn: LEARN });
  expect(r.outcomes.tarn?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Tarn as at round 88: inside cave-1, no owned materials, the reviewed snapshot. */
const TARN = (() => {
  const w = v7Clone(STUDIED);
  actor(w).position = { ...CAVE };
  Object.assign(actor(w).vitals, ROUND88);
  w.stacks = w.stacks.filter((s) => s.owner !== 'tarn');
  return w;
})();
const tarn = () => v7Clone(TARN);
const ASSESSED = ok(step(tarn(), { tarn: act('assess') }));
const MONITORED = ok(step(tarn(), { tarn: act('monitor') }));
/** A step paid in an earlier round that never reported (a round cut short after payment). */
function committed(w: V7World, tick: number) {
  const a = actor(w);
  a.extensionState[STATE] = {
    operation: id,
    actionId: 'physiological-test-open',
    actor: 'tarn',
    mode: 'monitor',
    status: 'committed',
    tick,
    paidEnergy: 0.2,
    start: {
      tick,
      body: { ...ROUND88 },
      air: 7,
      indoor: true,
      enclosure: null,
      insulation: 0,
      contact: null,
      layers: [],
      fires: [],
    },
    report: null,
    stopReason: null,
  };
  return w;
}

describe('assessing physiological cold response in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[9]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 10),
    ).toEqual([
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
      'probe',
      'controlled-exertion@1',
      'passive-thermal-contact@1',
      'place-thermal-insulation@1',
      'tend-small-warming-fire@1',
      'assess-friction-ignition@1',
      'cave-1 at revision foundation-forest@1',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'EXERTION',
      'contactOf',
      'LAYER_KIND',
      'isWarmingFire',
      'v7Spend',
      'forestClimate',
      'v7Interior',
      'gated on this revision',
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
      practiceEvidence: `${PREFIX}assessment-completed`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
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
    // Every package registered before this one, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    const map = Object.fromEntries(
      existing
        .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    expect(Object.keys(map)).toHaveLength(151);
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

  it('takes one study round at no extra energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { tarn: act('assess') });
    expect(early.outcomes.tarn?.success).toBe(false);
    expect(early.outcomes.tarn?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { tarn: LEARN });
    expect(learned.outcomes.tarn?.success).toBe(true);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('assesses Tarn in cave-1 for one round and 0.2 energy: cold exposure supported, rewarming unresolved, measured apart from modelled, signals unknown and the missing mechanism listed', () => {
    const w0 = tarn(),
      idle = step(w0).world,
      w = ASSESSED;
    expect(w.tick).toBe(w0.tick + 1);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    // Ordinary cold and hunger continue: the body is the same as an idle round's.
    expect(vitals(w).temperature).toBe(vitals(idle).temperature);
    expect(vitals(w).health).toBe(vitals(idle).health);
    expect(vitals(w).satiety).toBe(vitals(idle).satiety);
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    const e = one(w, 'assessment-completed'),
      r = report(e);
    expect(e.interface).toBe(id);
    expect(e.data).toMatchObject({ status: 'unresolved', energy: 0.2 });
    expect(r).toMatchObject({
      actor: 'tarn',
      mode: 'assess',
      observedAt: w0.tick + 1,
      status: 'unresolved',
      change: null,
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
      signals: {
        represented: ['body temperature', 'health', 'energy', 'satiety'],
        shivering: {
          presence: 'unknown',
          onset: 'unknown',
          severity: 'unknown',
          safeCapacity: 'unknown',
          metabolicConversion: 'unknown',
        },
      },
    });
    const findings = r.findings as Record<string, string>;
    expect(findings.coldExposure).toMatch(
      /^supported: your body 5\.546 is below 7/,
    );
    expect(findings.rewarming).toMatch(/^unresolved/);
    expect(findings.support).toMatch(
      /^unavailable in this release: .*no fallback to controlled-exertion/,
    );
    expect(findings.exertion).toMatch(
      /refuses below 7 and is unchanged; its 0\.1167 per energy rate is not evidence/,
    );
    // Measured: fresh readings, and the enclosure now holding the body, not a claimed place.
    const measured = r.measured as V7Data,
      start = measured.start as V7Data;
    expect(measured.label).toMatch(/^measured:/);
    expect(measured.end).toBeNull();
    expect(start).toMatchObject({
      tick: w0.tick + 1,
      body: ROUND88,
      indoor: true,
      enclosure: { id: 'cave-1', revision: 'foundation-forest@1' },
      contact: null,
      layers: [],
      fires: [],
    });
    expect(Number(start.insulation)).toBeGreaterThan(0);
    // Modelled values are labelled and kept apart; no additional heat.
    const modelled = r.modelled as V7Data;
    expect(modelled.label).toMatch(/^modelled:/);
    expect(modelled).toMatchObject({
      additionalHeat: 0,
      thermalDamageAtStart: Math.round((7 - 5.54550836) * 0.18 * 1e8) / 1e8,
    });
    expect(Object.keys(modelled)).not.toContain('body');
    expect(r.missingMechanism).toHaveLength(7);
    expect((r.missingMechanism as string[]).join(' | ')).toMatch(
      /observable involuntary response state.*temperature scale.*depletion and fatigue.*fresh safety checks.*maximum rate and duration.*basal update from additional heat, debits each source once, is bounded by its energy equivalent and the body's heat capacity, and accounts for losses.*satiety coupling/,
    );
    expect(r.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'cave-1',
          revision: 'foundation-forest@1',
        }),
        expect.objectContaining({
          id: 'controlled-exertion@1',
          revision: 'installed',
        }),
        expect.objectContaining({ id: 'passive-thermal-contact@1' }),
        expect.objectContaining({ id: 'place-thermal-insulation@1' }),
        expect.objectContaining({ id: 'tend-small-warming-fire@1' }),
      ]),
    );
    // Stored on the person and in the person's memory.
    expect(reports(w)).toEqual([r]);
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      mode: 'assess',
      paidEnergy: 0.2,
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      verified: false,
      tick: w0.tick + 1,
      evidence: e.id,
      value: { status: 'unresolved', mode: 'assess' },
    });
  });

  it('monitors one round for 0.2 energy, records the actual change of the ordinary update and adds no heat', () => {
    const w0 = tarn(),
      idle = step(w0).world,
      w = MONITORED;
    // No added heat: the body after the round is the idle round's, apart from 0.2 energy.
    expect(vitals(w).temperature).toBe(vitals(idle).temperature);
    expect(vitals(w).health).toBe(vitals(idle).health);
    expect(vitals(w).satiety).toBe(vitals(idle).satiety);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    expect(types(w)).toEqual([
      `${PREFIX}monitoring-started`,
      `${PREFIX}monitoring-completed`,
    ]);
    const e = one(w, 'monitoring-completed'),
      r = report(e),
      change = r.change as V7Data;
    expect(r).toMatchObject({ mode: 'monitor', status: 'unresolved' });
    const delta = (k: 'temperature' | 'energy' | 'satiety' | 'health') =>
      Math.round((vitals(w)[k] - ROUND88[k]) * 1e8) / 1e8;
    expect(change).toMatchObject({
      temperature: delta('temperature'),
      energy: delta('energy'),
      satiety: delta('satiety'),
      health: delta('health'),
    });
    expect(Number(change.energy)).toBeCloseTo(-0.2, 8);
    expect(change.result).toBe(
      Number(change.temperature) < -0.001
        ? 'measured cooling'
        : Number(change.temperature) > 0.001
          ? 'measured warming'
          : 'no resolved change',
    );
    expect(change.attribution).toMatch(
      /not attributed to any involuntary response: no source ledger exists.*Slower cooling is not warming/,
    );
    expect((r.measured as V7Data).end).toMatchObject({
      body: {
        temperature: vitals(w).temperature,
        energy: vitals(w).energy,
        satiety: vitals(w).satiety,
        health: vitals(w).health,
      },
    });
    expect(e.data.delta).toEqual(change);
    expect(e.description).toMatch(
      /Not attributed to any response; no heat was added/,
    );
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      mode: 'monitor',
      report: e.data.actionId,
    });
    expect(reports(w)).toEqual([r]);
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      evidence: e.id,
      value: { mode: 'monitor', status: 'unresolved' },
    });
    // A later round adds nothing: no background monitoring or recurring debit.
    const later = step(w).world,
      laterIdle = step(idle).world;
    expect(types(later)).toEqual([]);
    expect(vitals(later).energy).toBeCloseTo(vitals(laterIdle).energy - 0.2, 8);
    expect(vitals(later).temperature).toBe(vitals(laterIdle).temperature);
  });

  it('leaves controlled-exertion refusing below 7', () => {
    let w = tarn();
    w = ok(
      step(w, {
        tarn: { interface: 'learn', args: { ability: 'controlled-exertion' } },
      }),
    );
    expect(vitals(w).temperature).toBeLessThan(7);
    const before = vitals(w).energy;
    const r = step(w, {
      tarn: {
        interface: 'controlled-exertion',
        args: { mode: 'trial', movement: 'limbs' },
      },
    });
    expect(r.outcomes.tarn?.success).toBe(false);
    expect(r.outcomes.tarn?.reason).toMatch(/below 7/);
    expect(vitals(r.world).energy).toBe(before);
    expect(vitals(r.world).temperature).toBe(vitals(step(w).world).temperature);
  });

  it('refuses before any cost: collapsed, low health, low energy, an invalid mode or argument, and a dead body', () => {
    const weak = tarn();
    actor(weak).vitals.health = 19.9;
    refused(
      weak,
      act('assess'),
      /health 19\.9 is below 20: the body has collapsed/,
    );
    const poor = tarn();
    actor(poor).vitals.energy = 10.1;
    refused(
      poor,
      act('monitor'),
      /below 10\.2: a step costs 0\.2 and keeps 10/,
    );
    // Undeclared modes and arguments fail validation before the handler, at no cost.
    for (const [action, reason] of [
      [act('shiver'), /outside the declared choices/],
      [act('assess', { target: 'tarn' }), /is not registered/],
    ] as const) {
      const bad = step(tarn(), { tarn: action });
      expect(bad.outcomes.tarn?.success).toBe(false);
      expect(bad.outcomes.tarn?.reason).toMatch(reason);
      expect(vitals(bad.world)).toEqual(vitals(step(tarn()).world));
    }
    const handler = pkgOf().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const call = (w: V7World, mode: string) =>
      handler({
        world: w,
        actor: actor(w),
        action: act(mode),
        work: { remaining: 1, spend: () => undefined },
        emit: () => undefined,
      });
    // An unknown mode reaching the handler is refused as an event at no cost.
    const odd = tarn();
    call(odd, 'induce');
    expect(types(odd)).toEqual([`${PREFIX}assessment-refused`]);
    expect(vitals(odd)).toEqual(vitals(TARN));
    // A dead body: the handler refuses at no cost (the kernel gives the dead no turn).
    for (const mode of ['assess', 'monitor']) {
      const dead = tarn();
      actor(dead).vitals.health = 0;
      call(dead, mode);
      expect(vitals(dead).energy).toBe(ROUND88.energy);
      expect(types(dead)).toEqual([`${PREFIX}assessment-refused`]);
      expect(one(dead, 'assessment-refused').data.reason).toBe(
        'you are not alive',
      );
      expect(reports(dead)).toEqual([]);
      expect(actor(dead).extensionState[STATE]).toBeUndefined();
    }
  });

  it('stops free, closes a step cut short after payment without refund, starts afresh, and ends a step at death keeping completed reports', () => {
    // Nothing open: stop is immediate and free.
    const w0 = tarn(),
      idle = step(w0).world;
    const s = ok(step(w0, { tarn: act('stop') }));
    expect(vitals(s)).toEqual(vitals(idle));
    expect(types(s)).toEqual([`${PREFIX}response-stopped`]);
    expect(one(s, 'response-stopped').data).toMatchObject({
      completion: 'completed',
      paidEnergy: 0,
      visual: { state: 'completed' },
    });
    expect(reports(s)).toEqual([]);
    // A step paid in a round cut short: stop ends it free, keeping its cost, with no report.
    const cut = committed(tarn(), TARN.tick);
    const c = ok(step(cut, { tarn: act('stop') }));
    expect(vitals(c)).toEqual(vitals(step(committed(tarn(), TARN.tick)).world));
    expect(one(c, 'response-stopped').data).toMatchObject({
      actionId: 'physiological-test-open',
      completion: 'interrupted',
      cause: 'stop',
      paidEnergy: 0.2,
      visual: { state: 'interrupted' },
    });
    expect(one(c, 'response-stopped').description).toMatch(
      /without a report: stopped by you\. The 0\.2 energy paid is not refunded/,
    );
    expect(reports(c)).toEqual([]);
    expect(actor(c).extensionState[STATE]).toMatchObject({
      status: 'interrupted',
    });
    // A new request is a fresh, paid step with fresh checks.
    const fresh = committed(tarn(), TARN.tick),
      freshIdle = step(committed(tarn(), TARN.tick)).world;
    const f = ok(step(fresh, { tarn: act('monitor') }));
    expect(types(f)).toEqual([
      `${PREFIX}response-stopped`,
      `${PREFIX}monitoring-started`,
      `${PREFIX}monitoring-completed`,
    ]);
    expect(vitals(f).energy).toBeCloseTo(vitals(freshIdle).energy - 0.2, 8);
    expect(report(one(f, 'monitoring-completed')).measured).toMatchObject({
      start: { tick: TARN.tick + 1, body: ROUND88 },
    });
    // Death during a paid monitoring round: no report, the cost stays; earlier reports stay.
    const dying = committed(v7Clone(ASSESSED), ASSESSED.tick + 1);
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 2 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter((e) => e.type === `${PREFIX}response-stopped`);
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({
      completion: 'interrupted',
      cause: 'death',
      paidEnergy: 0.2,
    });
    expect(reports(d)).toEqual(reports(ASSESSED));
    expect(
      mine(d).some((e) => e.type === `${PREFIX}monitoring-completed`),
    ).toBe(false);
    // A step cut short in an earlier round is ended once by death.
    const old = committed(v7Clone(ASSESSED), TARN.tick);
    Object.assign(actor(old).vitals, { health: 0.01, temperature: 2 });
    const o = step(old).world;
    expect(
      mine(o).filter((e) => e.type === `${PREFIX}response-stopped`)[0]?.data,
    ).toMatchObject({ cause: 'death', completion: 'interrupted' });
    expect(reports(o)).toEqual(reports(ASSESSED));
  });

  it('emits its events with their metadata, no reward event, no warming visuals and no excluded word', () => {
    const refusedWorld = (() => {
      const w = tarn();
      actor(w).vitals.energy = 10;
      return refused(w, act('assess'), /below 10\.2/);
    })();
    const stopped = ok(
      step(committed(tarn(), TARN.tick), { tarn: act('stop') }),
    );
    const events = [
      one(ASSESSED, 'assessment-completed'),
      one(MONITORED, 'monitoring-started'),
      one(MONITORED, 'monitoring-completed'),
      one(refusedWorld, 'assessment-refused'),
      one(stopped, 'response-stopped'),
    ];
    const states = events.map((e) => (e.data.visual as V7Data).state);
    expect(states).toEqual([
      'unresolved',
      'observed',
      'completed',
      'refused',
      'interrupted',
    ]);
    for (const e of events) {
      expect(e.actor).toBe('tarn');
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'tarn',
        round: e.tick,
        reward: 'none',
        visual: {
          component: 'physiological-response',
          animate: false,
        },
      });
      const visual = e.data.visual as V7Data;
      expect(visual.label).toMatch(/measured: .*modelled: .*kept apart/);
      expect((visual.units as V7Data).temperature).toMatch(
        /body-temperature scale/,
      );
      expect(['assess', 'monitor']).toContain((e.data.visual as V7Data).mode);
      for (const key of [
        'actionId',
        'phase',
        'evidenceRefs',
        'completion',
        'status',
        'uncertainty',
        'delta',
        'attribution',
      ])
        expect(e.data).toHaveProperty(key);
      expect(JSON.stringify(e.data.visual)).not.toMatch(
        /flame|glow|warm|spark|success|shiver|fire/i,
      );
      expect(e.data.status).not.toBe('feasible');
    }
    expect(one(MONITORED, 'monitoring-completed').data).toMatchObject({
      completion: 'completed',
      visual: { mode: 'monitor' },
      attribution: 'ordinary body update; none to any response',
    });
    expect(one(refusedWorld, 'assessment-refused').data).toMatchObject({
      actionId: null,
      status: 'refused',
      completion: 'refused',
    });
    for (const g of [ASSESSED, MONITORED, refusedWorld, stopped]) {
      const own = g.events.filter((e) => e.actor === 'tarn');
      for (const type of [
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
        'finding-accepted',
      ])
        expect(own.some((e) => e.type === type)).toBe(false);
      expect(
        own
          .filter((e) => e.type.startsWith(PREFIX))
          .some((e) => e.data.qualified === true),
      ).toBe(false);
      const shown = visibleText(g);
      expect(shown).not.toMatch(IMPORT_EXCLUDED_WORDS);
      expect(shown).not.toMatch(EXTRA_EXCLUDED);
      expect(shown).not.toMatch(MENTION);
    }
  });
});
