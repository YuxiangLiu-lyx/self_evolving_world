import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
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

const id = 'stationary-cold-thermogenesis';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const THERMO = 'reserve-thermoregulation';
const THERMO_STATE = `long:work:${THERMO}`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const EVENTS = [
  'cold-thermogenesis-assessed',
  'cold-thermogenesis-accepted',
  'cold-thermogenesis-step',
  'cold-thermogenesis-stopped',
  'cold-thermogenesis-status',
  'cold-thermogenesis-refused',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 171 packages registered before development-28 (up to and
 * including bounded-friction-ignition@1). */
const EXISTING_DIGEST =
  'a8b57fe8d6fb79772129f17ba19b85a664119b99a755038bee72d56d7186db5f';
/** The same map over the first 170, as asserted by bounded-friction-ignition@1. */
const FRICTION_DIGEST =
  'b856153f5ab490e9b05ce2e2b4ff2744280adb5305ee675452c0579fe46e8867';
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
];
/** Kai's archived round-163 place and vitals: outdoors in rain, mild cold damage begun. */
const KAI_PLACE = { x: 13.12451742, y: 12.01858844 };
const ROUND163 = {
  health: 99.97727077,
  energy: 37.17201649,
  satiety: 81.3,
  temperature: 6.94699124,
};
/** Inside cave-1 (insulation 2), where the ordinary update cools slowly. */
const CAVE = { x: 35, y: 8 };
const HEAT_PER_ENERGY = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;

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
type Round = ReturnType<typeof step>;
const actor = (w: V7World, who = 'kai'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'kai') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World, tick: number, who = 'kai'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.tick > tick && MINE.has(e.type));
const types = (w: V7World, tick: number) => mine(w, tick).map((e) => e.type);
const one = (w: V7World, tick: number, type: string) => {
  const e = mine(w, tick).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round, who = 'kai') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const record = (w: V7World) =>
  actor(w).extensionState[STATE] as V7Data | undefined;
const run = (w: V7World) => (record(w)?.run ?? null) as V7Data | null;
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNED = (() => {
  let w = installed();
  w = ok(step(w, { kai: { interface: 'learn', args: { ability: THERMO } } }));
  for (let i = 0; i < 2; i++)
    w = ok(step(w, { kai: { interface: 'learn', args: { ability: id } } }));
  return w;
})();
/** A Kai-like person at round 163: his archived place, vitals and weather. */
const KAI163 = (() => {
  const w = v7Clone(LEARNED);
  w.tick = 163;
  w.time = 538;
  place(w, KAI_PLACE);
  Object.assign(actor(w).vitals, ROUND163);
  return w;
})();
const kai163 = (vitals: Partial<typeof ROUND163> = {}, p = KAI_PLACE) => {
  const w = v7Clone(KAI163);
  place(w, p);
  Object.assign(actor(w).vitals, vitals);
  return w;
};

/** A refusal before any cost: the round passes as an idle one would, apart from the event. */
function refused(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { kai: action }),
    idle = step(w).world,
    g = ok(r);
  expect(actor(g).vitals).toEqual(actor(idle).vitals);
  expect(record(g)).toEqual(record(idle));
  expect(actor(g).extensionState[THERMO_STATE]).toEqual(
    actor(idle).extensionState[THERMO_STATE],
  );
  expect(types(g, w.tick)).toEqual(['cold-thermogenesis-refused']);
  const e = one(g, w.tick, 'cold-thermogenesis-refused');
  expect(e.description).toMatch(why);
  expect(e.description).toMatch(/Nothing was spent/);
  expect(e.data.paidEnergy).toBe(0);
  expect((e.data.visual as V7Data).phase).toBe('blocked');
  expect((e.data.visual as V7Data).warmingShown).toBe(false);
  return e;
}

/** An action the parameter schema rejects: it fails and the round passes as an idle one. */
function rejected(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { kai: action }),
    idle = step(w).world;
  expect(r.outcomes.kai?.success).toBe(false);
  expect(r.outcomes.kai?.reason).toMatch(why);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(record(r.world)).toEqual(record(idle));
  expect(mine(r.world, w.tick)).toEqual([]);
}

describe('stationary cold thermogenesis in ex27', () => {
  it('is registered as scoped[29] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[29]).toBe(pkg);
    expect(scoped[28]?.id).toBe('bounded-friction-ignition');
    expect(scoped.slice(0, 29)).toEqual(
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
      'assess-cold-response@1',
      'reserve-thermoregulation@1',
      'long.reserve-thermoregulation',
      'bounded-reserve-heat-control@1',
      'capacity-checked-stationary-exertion@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    expect(pkg.reuse?.experiment).toMatch(
      /controlled-exertion@1 and bounded-measured-exertion@1 are not trial backends/,
    );
    expect(pkg.events).toEqual(EVENTS);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Stationary cold thermogenesis',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'cold-thermogenesis-step',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'trial',
      'continue',
      'status',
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
    for (const e of EVENTS) expect(e.startsWith('vocal-')).toBe(false);
    const limit = installed().config.longDevelopment?.abilityTextLimit ?? 0;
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
    const digest = (n: number) =>
      sha(
        Object.fromEntries(
          V7_PACKAGES.slice(0, n)
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    expect(V7_PACKAGES[170]?.id).toBe('bounded-friction-ignition');
    expect(V7_PACKAGES[171]).toBe(pkg);
    expect(digest(171)).toBe(EXISTING_DIGEST);
    expect(digest(170)).toBe(FRICTION_DIGEST);
  });

  it('is learned in two rounds without study energy and cannot be used before', () => {
    let g = installed();
    const before = step(g, { kai: act('assess') });
    expect(before.outcomes.kai?.success).toBe(false);
    for (let i = 0; i < 2; i++) {
      const idle = step(g).world,
        r = step(g, { kai: { interface: 'learn', args: { ability: id } } });
      expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
      g = r.world;
      expect(actor(g).mastered.includes(id)).toBe(i === 1);
    }
    expect(mine(g, 0)).toEqual([]);
  });

  it("assesses Kai's round-163 body for the cold-response assessment's 0.2 energy with the derived capacity model, the baseline report and the measured reserve response", () => {
    const w = kai163(),
      g = ok(step(w, { kai: act('assess') })),
      idle = step(w).world;
    expect(actor(g).vitals.energy).toBe(r8(actor(idle).vitals.energy - 0.2));
    expect(actor(g).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(actor(g).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(record(g)).toBeUndefined();
    expect(types(g, w.tick)).toEqual(['cold-thermogenesis-assessed']);
    const e = one(g, w.tick, 'cold-thermogenesis-assessed'),
      model = e.data.model as V7Data;
    expect(e.data.paidEnergy).toBe(0.2);
    // The capacity rule: 1080 s rounds, 0.64 energy per MET-round, 2.5 x rest sustained.
    expect(model).toMatchObject({
      roundSeconds: 1080,
      energyPerMetRound: 0.64,
      capacity: 0.96,
      peak: 2.56,
      satietyDebit: 0,
      hungerPerRound: 0.9,
    });
    // One world degree from the world's heat capacity, the MET anchor and tissue specific heat;
    // the minimum is derived from 35 and 32 C, not copied from exertion's 7.
    const kelvin = ((60 / 7) * (4184 / 3600) * (1080 * 2.5)) / 1.6 / 3470;
    expect(Number(model.kelvinPerDegree)).toBeCloseTo(kelvin, 7);
    expect(Number(model.minimum)).toBeCloseTo(7 - 3 / kelvin, 7);
    expect(Number(model.minimum)).toBeCloseTo(6.38075, 5);
    expect(model.fatigue).toMatchObject({
      limit: 10800,
      recoveryPerRound: 540,
    });
    const basis = JSON.stringify(model.basis);
    for (const cite of [
      'Haman F, Blondin DP 2017',
      'Eyolfson DA et al. 2001',
      'Brown DJA et al. 2012',
      'Burton AC 1935',
      'Tikuisis P et al. 2002',
      'Ainsworth et al. 2011',
    ])
      expect(basis).toContain(cite);
    expect(basis).toMatch(/not measured limits of this body/);
    expect(e.data.baseline).toMatchObject({
      revision: 'assess-cold-response@1',
    });
    expect(
      ((e.data.baseline as V7Data).measured as V7Data).start,
    ).toMatchObject({
      body: { temperature: ROUND163.temperature },
    });
    // A trial is allowed: the modelled automatic step (0.5) leaves 0.46 of the 0.96.
    expect(e.data.failedChecks).toEqual([]);
    expect(e.data.support).toBe('available now');
    expect(e.data.planned).toMatchObject({
      debit: 0.46,
      heat: r8(0.46 * HEAT_PER_ENERGY),
      bound: 'combined capacity',
      permitted: 0.96,
      remaining: 0.46,
    });
    expect((e.data.preview as V7Data).automaticDebit).toBe(0.5);
    expect(e.data.visual).toMatchObject({
      phase: 'assessing',
      animate: false,
      motion: 'none',
      warmingShown: false,
    });
    // After one automatic round the measured reserve response is reported.
    const later = ok(step(idle, { kai: act('assess') }));
    expect(
      one(later, idle.tick, 'cold-thermogenesis-assessed').data.reserveResponse,
    ).toMatchObject({
      revision: 'reserve-thermoregulation@1',
      debit: 0.5,
      heat: r8(0.5 * HEAT_PER_ENERGY),
    });
    // The assessment's own checks: 10.2 energy is needed, else nothing is spent.
    refused(kai163({ energy: 10.1 }), act('assess'), /energy at least 10\.2/);
    refused(kai163({ health: 19 }), act('assess'), /health at least 20/);
  });

  it('gives Kai one checked round: the automatic step counted once, 0.46 additional energy, reduced cooling stopped honestly; hunger, injury and the automatic controller unchanged', () => {
    const w = kai163(),
      g = ok(step(w, { kai: act('trial') })),
      idle = step(w).world,
      k = actor(g),
      i = actor(idle);
    expect(types(g, w.tick)).toEqual([
      'cold-thermogenesis-accepted',
      'cold-thermogenesis-step',
      'cold-thermogenesis-stopped',
    ]);
    // Additional debit and heat only; the automatic step is the same in both worlds.
    expect(k.vitals.energy).toBe(r8(i.vitals.energy - 0.46));
    expect(k.vitals.temperature).toBe(
      r8(i.vitals.temperature + r8(0.46 * HEAT_PER_ENERGY)),
    );
    expect(k.vitals.satiety).toBe(i.vitals.satiety);
    expect(k.vitals.satiety).toBe(r8(ROUND163.satiety - 0.9));
    expect(k.vitals.health).toBe(i.vitals.health);
    expect(k.vitals.health).toBeLessThan(ROUND163.health);
    expect(k.extensionState[THERMO_STATE]).toEqual(
      i.extensionState[THERMO_STATE],
    );
    const s = one(g, w.tick, 'cold-thermogenesis-step'),
      st = s.data.step as V7Data,
      auto = (i.extensionState[THERMO_STATE] as V7Data).lastStep as V7Data;
    expect(st).toMatchObject({
      n: 1,
      automaticDebit: 0.5,
      automaticHeat: auto.generatedHeat,
      additionalDebit: 0.46,
      additionalHeat: r8(0.46 * HEAT_PER_ENERGY),
      combinedDebit: 0.96,
      capacity: 0.96,
      clipped: false,
      bound: 'combined capacity',
      ordinary: (auto.counterfactual as V7Data).temperature,
      baseline: i.vitals.temperature,
      fatigueBefore: 0,
      fatigueAfter: 1080,
    });
    expect(st.netChange).toBe(r8(k.vitals.temperature - ROUND163.temperature));
    expect(Number(st.netChange)).toBeLessThanOrEqual(0.001);
    expect(['unchanged', 'reduced-cooling']).toContain(st.outcome);
    expect(Number(st.coldDamage)).toBeGreaterThan(0);
    expect(st.healthChange).toBe(r8(i.vitals.health - ROUND163.health));
    expect(s.data.paidEnergy).toBe(0.46);
    expect(s.data.sources).toMatchObject({
      assessment: 'assess-cold-response@1',
      conversion: 'reserve-thermoregulation@1',
      conversionHandler: 'long.reserve-thermoregulation',
      reserveHeatLedger: 'bounded-reserve-heat-control@1',
    });
    expect(s.data.visual).toMatchObject({
      phase: 'active',
      animate: true,
      motion: 'shivering',
      displacement: 0,
      warmingShown: false,
    });
    expect(k.position).toEqual(i.position);
    const stop = one(g, w.tick, 'cold-thermogenesis-stopped');
    expect(stop.data.stopReason).toMatch(/no net warming above 0\.001/);
    expect(stop.data.visual).toMatchObject({
      phase: 'stopped',
      warmingShown: false,
    });
    expect(run(g)).toMatchObject({
      status: 'stopped',
      rounds: 1,
      debited: 0.46,
    });
    expect(record(g)?.ledger).toMatchObject({
      automatic: { producer: 'reserve-thermoregulation@1', debit: 0.5 },
      additional: { debit: 0.46 },
      combinedDebit: 0.96,
      committed: true,
    });
    // A stopped run does not resume; the automatic controller keeps running by itself.
    const after = ok(step(g, { kai: act('continue') }));
    expect(types(after, g.tick)).toEqual(['cold-thermogenesis-refused']);
    expect(
      (actor(after).extensionState[THERMO_STATE] as V7Data).lastStep,
    ).toMatchObject({ tick: g.tick + 1, reserveDebit: 0.5 });
  });

  it('warms in a cave, pauses, continues with fresh checks, accumulates fatigue, recovers it by elapsed rounds and stops for free', () => {
    const w = kai163({ temperature: 6.6 }, CAVE),
      g = ok(
        step(w, {
          kai: act('trial', { energyCeiling: 2, roundCeiling: 3 }),
        }),
      );
    expect(types(g, w.tick)).toEqual([
      'cold-thermogenesis-accepted',
      'cold-thermogenesis-step',
      'cold-thermogenesis-status',
    ]);
    const first = one(g, w.tick, 'cold-thermogenesis-step');
    expect(first.data.outcome).toBe('warming');
    expect((first.data.visual as V7Data).warmingShown).toBe(true);
    expect(run(g)).toMatchObject({ status: 'paused', rounds: 1 });
    // Nothing runs by itself: an idle round adds no support.
    const quiet = step(g).world;
    expect(mine(quiet, g.tick)).toEqual([]);
    expect(run(quiet)).toMatchObject({ status: 'paused', rounds: 1 });
    const g2 = ok(step(g, { kai: act('continue') }));
    expect(types(g2, g.tick)).toEqual([
      'cold-thermogenesis-accepted',
      'cold-thermogenesis-step',
      'cold-thermogenesis-status',
    ]);
    const second = one(g2, g.tick, 'cold-thermogenesis-step').data
      .step as V7Data;
    expect(second).toMatchObject({ n: 2, fatigueBefore: 1080 });
    expect(Number(second.fatigueAfter)).toBe(2160);
    // stop is immediate and free; unused allowance is released without refund.
    const g3 = ok(step(g2, { kai: act('stop') })),
      idle3 = step(g2).world;
    expect(actor(g3).vitals).toEqual(actor(idle3).vitals);
    expect(types(g3, g2.tick)).toEqual(['cold-thermogenesis-stopped']);
    expect(run(g3)).toMatchObject({
      status: 'stopped',
      rounds: 2,
      stopReason: 'stopped by you',
    });
    // status costs no energy and reports fatigue recovered by one whole elapsed round.
    const g4 = ok(step(g3, { kai: act('status') })),
      idle4 = step(g3).world;
    expect(actor(g4).vitals).toEqual(actor(idle4).vitals);
    const s = one(g4, g3.tick, 'cold-thermogenesis-status');
    expect(s.data.fatigue).toMatchObject({
      seconds: 1620,
      recovered: 540,
      limit: 10800,
    });
    expect(s.data.paidEnergy).toBe(0);
    expect(record(g4)).toEqual(record(idle4));
    // A new trial carries the fatigue.
    const g5 = ok(step(g4, { kai: act('trial') }));
    expect(
      (one(g5, g4.tick, 'cold-thermogenesis-step').data.step as V7Data)
        .fatigueBefore,
    ).toBe(1080);
  });

  it('clips the debit proportionately at 7 and stops at the goal', () => {
    const w = kai163({ temperature: 7.02 }),
      g = ok(step(w, { kai: act('trial') })),
      idle = step(w).world,
      st = one(g, w.tick, 'cold-thermogenesis-step').data.step as V7Data;
    const headroom = r8(7 - actor(idle).vitals.temperature);
    expect(headroom).toBeGreaterThan(0);
    expect(headroom).toBeLessThan(0.46 * HEAT_PER_ENERGY);
    expect(st).toMatchObject({
      clipped: true,
      bound: 'goal',
      additionalHeat: headroom,
      additionalDebit: r8(headroom / HEAT_PER_ENERGY),
    });
    expect(actor(g).vitals.temperature).toBeCloseTo(7, 8);
    expect(actor(g).vitals.energy).toBe(
      r8(actor(idle).vitals.energy - r8(headroom / HEAT_PER_ENERGY)),
    );
    expect(run(g)?.stopReason).toMatch(/target reached/);
  });

  it('refuses before any cost on bad ceilings, inapplicable bodies, low reserves, an open run or another heat action', () => {
    refused(kai163(), act('trial', { energy: 0.97 }), /energy is a finite/);
    refused(kai163(), act('trial', { energyCeiling: 0 }), /energyCeiling/);
    // The parameter schema rejects a fractional round ceiling or a goal above 7 before the
    // handler runs; nothing is spent either.
    rejected(kai163(), act('trial', { roundCeiling: 1.5 }), /integer/);
    rejected(kai163(), act('trial', { goal: 7.5 }), /goal/);
    refused(kai163(), act('trial', { goal: 6.3 }), /goal above the 6\.38/);
    refused(kai163({ temperature: 9 }), act('trial'), /only below 7/);
    refused(
      kai163({ temperature: 6.2 }),
      act('trial'),
      /below the 6\.38\d* minimum/,
    );
    refused(kai163({ satiety: 10.5 }), act('trial'), /satiety at least 10/);
    refused(
      kai163({ energy: 10 }),
      act('trial'),
      /a positive additional debit \(bound: energy kept at 10\)/,
    );
    refused(kai163({ health: 19 }), act('trial'), /health at least 20/);
    refused(kai163(), act('continue'), /a paused run of yours/);
    rejected(kai163(), act('jump'), /mode/);
    // A manual reserve-heat round committed now leaves no room: one producer a round.
    const w = kai163();
    actor(w).extensionState['long:work:bounded-reserve-heat-control'] = {
      operation: 'bounded-reserve-heat-control',
      committedTick: w.tick + 1,
      debit: 0.1,
      heat: 0.01,
    };
    refused(w, act('trial'), /no incompatible action/);
    // An open run refuses a new trial.
    const cave = ok(
      step(kai163({ temperature: 6.6 }, CAVE), {
        kai: act('trial', { energyCeiling: 2, roundCeiling: 3 }),
      }),
    );
    refused(cave, act('trial'), /still open/);
  });

  it('enforces the fatigue limit, counts the automatic step against the combined capacity and recovers fatigue only by elapsed rounds without support', () => {
    const tired = (seconds: number, ago: number) => {
      const w = kai163();
      actor(w).extensionState[STATE] = {
        operation: id,
        revision: REVISION,
        actor: 'kai',
        fatigue: {
          seconds,
          limit: 10800,
          lastTick: w.tick + 1 - ago,
          recoveredTotal: 0,
        },
        run: null,
        ledger: null,
      };
      return w;
    };
    // Supported in the round before: no recovery yet, no room.
    refused(
      tired(10800, 1),
      act('trial'),
      /fatigue room \(fatigue 10800 of 10800 s/,
    );
    // 300 s of room permits 0.267 energy a round, less than the automatic step's 0.5.
    refused(
      tired(10500, 1),
      act('trial'),
      /combined capacity left after the automatic step \(0\.5 of 0\.26666667\)/,
    );
    // Two whole rounds without support recovered 1080 s: a full round is permitted again.
    const g = ok(step(tired(10800, 3), { kai: act('trial') })),
      st = one(g, kai163().tick, 'cold-thermogenesis-step').data.step as V7Data;
    expect(st).toMatchObject({
      fatigueBefore: 9720,
      fatigueAfter: 10800,
      additionalDebit: 0.46,
    });
    expect(run(g)?.stopReason).toMatch(/fatigue limit reached/);
    expect((record(g)?.fatigue as V7Data).recoveredTotal).toBe(1080);
    // The caller's total ceiling counts the automatic step too: 0.7 leaves 0.2 additional.
    const w = kai163(),
      c = ok(step(w, { kai: act('trial', { energyCeiling: 0.7 }) })),
      cs = one(c, w.tick, 'cold-thermogenesis-step').data.step as V7Data;
    expect(cs).toMatchObject({
      automaticDebit: 0.5,
      additionalDebit: 0.2,
      combinedDebit: 0.7,
      bound: 'energy ceiling',
    });
    expect(run(c)).toMatchObject({ combined: 0.7, debited: 0.2 });
    expect(run(c)?.stopReason).toMatch(/energy ceiling reached/);
    refused(
      kai163(),
      act('trial', { energyCeiling: 0.4 }),
      /a positive additional debit \(bound: energy ceiling\)/,
    );
  });

  it('ends the run on death once, without heat or refund, and a fresh check failure on continue closes it free', () => {
    const cave = ok(
      step(kai163({ temperature: 6.6 }, CAVE), {
        kai: act('trial', { energyCeiling: 2, roundCeiling: 3 }),
      }),
    );
    const pkg = pkgOf(),
      dying = v7Clone(cave);
    pkg.onDeath?.(dying, actor(dying));
    pkg.onDeath?.(dying, actor(dying));
    expect(
      dying.events.filter((e) => e.type === 'cold-thermogenesis-stopped'),
    ).toHaveLength(1);
    expect(run(dying)).toMatchObject({
      status: 'stopped',
      stopReason: 'ended by death',
    });
    // A body that falls below the minimum closes the paused run on continue, spending nothing.
    const cold = v7Clone(cave);
    actor(cold).vitals.temperature = 6.2;
    const g = ok(step(cold, { kai: act('continue') })),
      idle = step(cold).world;
    expect(actor(g).vitals).toEqual(actor(idle).vitals);
    expect(types(g, cold.tick)).toEqual(['cold-thermogenesis-stopped']);
    expect(run(g)?.stopReason).toMatch(/fresh check failed/);
    expect(run(g)?.debited).toBe(run(cave)?.debited);
    // A deepening cold injury (more cold damage than in the last round of the run) ends the run
    // after the ordinary update, before any additional debit.
    const out = v7Clone(cave);
    place(out, KAI_PLACE);
    actor(out).vitals.temperature = 6.6;
    const d = ok(step(out, { kai: act('continue') })),
      idleOut = step(out).world;
    expect(types(d, out.tick)).toEqual([
      'cold-thermogenesis-accepted',
      'cold-thermogenesis-stopped',
    ]);
    expect(actor(d).vitals).toEqual(actor(idleOut).vitals);
    const why = one(d, out.tick, 'cold-thermogenesis-stopped');
    expect(why.data.stopReason).toMatch(/deepening cold injury/);
    expect(why.data.automatic).toMatchObject({ debit: 0.5 });
    expect(run(d)?.rounds).toBe(1);
  });

  it('awards nothing and never qualifies a milestone', () => {
    const w = kai163(),
      g = ok(step(w, { kai: act('trial') }));
    expect(pkgOf().satisfaction).toEqual([]);
    const a = ok(step(w, { kai: act('assess') })),
      shown = JSON.stringify([...mine(g, w.tick), ...mine(a, w.tick)]);
    expect(shown).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(shown).not.toMatch(EXTRA_EXCLUDED);
    expect(shown).not.toMatch(MENTION);
    for (const e of mine(g, w.tick)) {
      expect(e.data.reward).toBe('none');
      expect(e.data.qualified).toBeUndefined();
      expect(e.interface).toBe(id);
    }
  });
});
