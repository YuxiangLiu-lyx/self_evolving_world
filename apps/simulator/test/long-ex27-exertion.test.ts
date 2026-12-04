import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  forestClimate,
  showcaseCold,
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
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'controlled-exertion';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
/** The rate of the existing active-warming@1 coupling: 0.35 for 3 energy. */
const HEAT = 0.35 / 3;
const WAIT: V7Action = { interface: 'wait', args: {} };
const REST: V7Action = { interface: 'rest', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 144 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-3/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  'f96e2c2bcfd22c00ba99aac03ae43a058488b859ebb69f29b506bf81953bd77e';
/** Edda's archived round-46 place inside cave-1 (insulation 2) within the local cold; her start
 * in the open within the same cold; an open spot outside it. */
const CAVE = { x: 34.486, y: 7.937 };
const COLD_OPEN = { x: 38.9, y: 6.91 };
const MILD_OPEN = { x: 18, y: 17 };
/** Beside cave-1's inner west wall: room for limb movement, not for stepping. */
const BY_WALL = { x: 33.37, y: 7.937 };

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const exertionPackage = (): V7Package => {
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
const place = (w: V7World, p: V7Point, who = 'edda') => {
  actor(w, who).position = { ...p };
  return w;
};
/** This package's events in the round. */
const mine = (w: V7World, who = 'edda'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'edda') => mine(w, who).map((e) => e.type);
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const measurement = (w: V7World): V7Data => {
  const e = mine(w).find((e) => e.type === `${PREFIX}measured`);
  if (!e) throw new Error('Missing measurement.');
  return e.data.measurement as V7Data;
};
const ok = (r: Round, who = 'edda') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const trial = (args: V7Data = {}) =>
  act('trial', { movement: 'limbs', ...args });
const installed = () => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of [
    'prepare-food-portions@1',
    'assemble-weather-shelter@1',
    REVISION,
  ])
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Edda studies one round, then stands in cave-1 with her round-46 vitals. */
const BASE = (() => {
  const w = ok(step(installed(), { edda: LEARN }));
  expect(actor(w).mastered).toContain(id);
  Object.assign(actor(w).vitals, {
    health: 100,
    satiety: 68.6,
    energy: 36.4,
    temperature: 12,
  });
  return place(w, CAVE);
})();
const fresh = () => v7Clone(BASE);
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'edda') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(actor(r.world, who).position).toEqual(actor(idle, who).position);
  expect(actor(r.world, who).memory.knowledge).toEqual(
    actor(idle, who).memory.knowledge,
  );
  expect(collectiveJobs(r.world, id)).toEqual(collectiveJobs(idle, id));
}

describe('controlled exertion in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = exertionPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[2]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 3),
    ).toEqual([
      V7_PACKAGES.find((p) => p.id === 'prepare-food-portions'),
      V7_PACKAGES.find((p) => p.id === 'assemble-weather-shelter'),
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
    expect(pkg.reuse?.source).toContain('v7Spend');
    expect(pkg.reuse?.source).toContain('workPay');
    expect(pkg.reuse?.source).toContain('openRemember');
    expect(pkg.reuse?.experiment).toContain('active-warming@1');
    expect(pkg.events?.every((e) => e.startsWith(PREFIX))).toBe(true);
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
      practiceEvidence: `${PREFIX}completed`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'movement',
      'intensity',
      'maxRounds',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'trial',
      'continue',
      'stop',
    ]);
    expect(ability.parameters.properties?.movement?.enum).toEqual([
      'limbs',
      'stepping',
    ]);
    expect(ability.parameters.properties?.maxRounds).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 2,
    });
    expect(ability.effects).toContain('0.1167 degrees per energy unit');
    expect(ability.effects).toContain('no energy-to-satiety coupling');
    // New package, ability, equivalence, handler and event names.
    for (const p of V7_PACKAGES.filter((p) => p !== pkg)) {
      expect(p.id).not.toBe(id);
      for (const a of p.abilities) {
        expect(a.id).not.toBe(id);
        expect(a.equivalence).not.toBe(ability.equivalence);
        expect(a.handler).not.toBe(ability.handler);
      }
      for (const e of p.events ?? []) expect(e.startsWith(PREFIX)).toBe(false);
    }
    const g = installed();
    expect(g.revisions).toEqual([
      'foundation-forest@1',
      'foundation-open@1',
      'foundation-expression@1',
      'prepare-food-portions@1',
      'assemble-weather-shelter@1',
      REVISION,
    ]);
    for (const e of pkg.events ?? [])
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
    expect(Object.keys(map)).toHaveLength(144);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope can install it; the unscoped active-warming@1 is not offered here.
    expect(continuousRegistry(g).packages.map((p) => p.id)).not.toContain(
      'active-warming',
    );
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
    expect(() => v7Install(other, continuousRegistry(), REVISION)).toThrow(
      /not approved/,
    );
    // Installing changes no person, object, item, process or state.
    let before = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
    for (const r of ['prepare-food-portions@1', 'assemble-weather-shelter@1'])
      before = v7Clone(v7Install(before, continuousRegistry(before), r));
    expect(v7Signature(g.actors)).toBe(v7Signature(before.actors));
    expect(v7Signature(g.objects)).toBe(v7Signature(before.objects));
    expect(v7Signature(g.stacks)).toBe(v7Signature(before.stacks));
    expect(v7Signature(g.state)).toBe(v7Signature(before.state));
    expect(g.processes).toEqual(before.processes);
  });

  it('takes one study round without study energy and refuses before mastery at no cost', () => {
    const g = place(installed(), CAVE);
    refused(g, trial(), /not mastered/);
    refused(g, act('assess'), /not mastered/);
    const r = step(g, { edda: LEARN }),
      idle = step(g).world;
    const w = ok(r);
    expect(w.events.find((e) => e.actor === 'edda')?.type).toBe('mastered');
    expect(actor(w).mastered).toContain(id);
    expect(actor(w).learning).toBeNull();
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
  });

  it('assesses the body and its surroundings at 0.2 energy without exertion or a warming claim', () => {
    const w0 = fresh();
    const w = ok(step(w0, { edda: act('assess') })),
      idle = step(w0).world;
    expect(types(w)).toEqual([`${PREFIX}assessed`]);
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(actor(w).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(actor(w).vitals.satiety).toBe(actor(idle).vitals.satiety);
    const data = mine(w)[0]?.data ?? {};
    expect(data).toMatchObject({
      status: 'assessed',
      body: 12,
      energy: 36.2,
      indoor: true,
      enclosure: 'cave-1',
      insulation: 2,
      limits: { cold: 7, hot: 34, minimumEnergy: 11 },
      limbs: 'allowed now',
      stepping: 'allowed now',
      visual: { animate: false },
    });
    expect(data.air).toBe(forestClimate(w, CAVE).temperature);
    expect(mine(w)[0]?.description).toContain(
      'Nothing here is a warming result',
    );
    expect(collectiveJobs(w, id)).toEqual([]);
    // A personal unverified record, never confirmed information.
    const record = actor(w).memory.knowledge?.[`${id}:assessment`];
    expect(record).toMatchObject({ verified: false, subject: id });
    expect(w.events.some((e) => e.type === 'information-confirmed')).toBe(
      false,
    );
    // It reports what blocks each movement, without spending more.
    const tired = place(fresh(), BY_WALL);
    actor(tired).vitals.energy = 10.5;
    const t = ok(step(tired, { edda: act('assess') }));
    expect(mine(t)[0]?.data).toMatchObject({
      energy: 10.3,
      limbs: expect.stringMatching(/below 11/) as unknown,
      stepping: expect.stringMatching(/below 11/) as unknown,
    });
    const near = ok(step(place(fresh(), BY_WALL), { edda: act('assess') }));
    expect(mine(near)[0]?.data).toMatchObject({
      limbs: 'allowed now',
      stepping: expect.stringMatching(/within 0\.3 m/) as unknown,
    });
    const empty = fresh();
    actor(empty).vitals.energy = 0.1;
    refused(empty, act('assess'), /0\.2 energy/);
  });

  it('spends intensity x 1 energy per effort round, once, through the work record', () => {
    const w0 = fresh();
    const w = ok(step(w0, { edda: trial() })),
      idle = step(w0).world;
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 1,
      8,
    );
    expect(actor(w).vitals.satiety).toBe(actor(idle).vitals.satiety);
    expect(actor(w).position).toEqual(actor(idle).position);
    expect(job(w)).toMatchObject({
      mode: 'limbs',
      intensity: 1,
      status: 'completed',
      initialWork: 1,
      completedWork: 1,
      remainingWork: 0,
      paidEnergy: 1,
    });
    expect(
      w.events.filter(
        (e) => e.actor === 'edda' && e.type === 'process-progress',
      ),
    ).toHaveLength(1);
    expect(types(w)).toEqual([
      `${PREFIX}started`,
      `${PREFIX}measured`,
      `${PREFIX}completed`,
    ]);
    expect(mine(w)[0]?.data).toMatchObject({
      status: 'active',
      movement: 'limbs',
      position: CAVE,
      visual: { animate: true, movement: 'limbs' },
    });
    expect(mine(w)[2]?.data).toMatchObject({
      status: 'completed',
      performed: 1,
      visual: { animate: false },
    });
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      paidEnergy: 1,
    });
    // Half intensity: half the energy and half the heat.
    const half = ok(step(w0, { edda: trial({ intensity: 0.5 }) }));
    expect(actor(half).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.5,
      8,
    );
    expect(measurement(half)).toMatchObject({ energySpent: 0.5 });
    expect(Number(measurement(half).heatVersusRest)).toBeCloseTo(HEAT / 2, 7);
  });

  it('warms the body by the spent energy after the ordinary update, measured against the same round at rest, in cave-1, in the cold open and outside the local cold', () => {
    for (const [p, cold, indoor, insulation] of [
      [CAVE, 10, true, 2],
      [COLD_OPEN, 10, false, 0],
      [MILD_OPEN, 0, false, 0],
    ] as const) {
      const w0 = place(fresh(), p);
      expect(showcaseCold(w0, p)).toBe(cold);
      const exert = ok(step(w0, { edda: trial() })),
        rest = step(w0, { edda: REST }).world,
        wait = step(w0).world;
      // Resting does not warm: the value at rest is the ordinary update.
      expect(actor(rest).vitals.temperature).toBe(
        actor(wait).vitals.temperature,
      );
      const m = measurement(exert),
        atRest = actor(rest).vitals.temperature,
        body = actor(exert).vitals.temperature;
      expect(m).toMatchObject({
        energySpent: 1,
        bodyBefore: 12,
        atRest,
        body,
        indoor,
        insulation,
        capped: false,
        air: forestClimate(exert, p).temperature,
      });
      expect(body - atRest).toBeCloseTo(HEAT, 7);
      expect(Number(m.heatVersusRest)).toBeCloseTo(HEAT, 7);
      expect(Number(m.netChange)).toBeCloseTo(body - 12, 7);
      expect(Number(m.restChange)).toBeCloseTo(atRest - 12, 7);
      expect(m.result).toBe(
        body - 12 > 0.001
          ? 'measured warming'
          : body - 12 < -0.001
            ? 'measured cooling'
            : 'no resolved change',
      );
      expect(actor(exert).vitals.health).toBe(actor(rest).vitals.health);
    }
    // In cave-1 the gentle round outweighs the slow insulated cooling: measured warming.
    const cave = ok(step(fresh(), { edda: trial() }));
    expect(measurement(cave).result).toBe('measured warming');
    // A warm body in the cold open still cools while it is warmer than at rest.
    const warm = place(fresh(), COLD_OPEN);
    actor(warm).vitals.temperature = 22;
    const cooling = measurement(ok(step(warm, { edda: trial() })));
    expect(cooling.result).toBe('measured cooling');
    expect(Number(cooling.heatVersusRest)).toBeCloseTo(HEAT, 7);
    // Two effort rounds against two rounds at rest in cave-1.
    const two = ok(step(fresh(), { edda: trial({ maxRounds: 2 }) }));
    const both = ok(step(two, { edda: act('continue') }));
    const rested = step(step(fresh(), { edda: REST }).world, {
      edda: REST,
    }).world;
    const gain =
      actor(both).vitals.temperature - actor(rested).vitals.temperature;
    expect(gain).toBeGreaterThan(2 * HEAT - 0.005);
    expect(gain).toBeLessThan(2 * HEAT);
    expect(job(both)?.measurements).toHaveLength(2);
  });

  it('stops at the energy reserve and at the 34 limit, and energy never goes negative', () => {
    // Exactly 11 is enough; the round leaves 10 and the reserve stops the rest.
    const low = fresh();
    actor(low).vitals.energy = 11;
    const w = ok(step(low, { edda: trial({ maxRounds: 2 }) }));
    expect(actor(w).vitals.energy).toBe(10);
    expect(job(w)).toMatchObject({
      status: 'stopped',
      completedWork: 1,
      remainingWork: 1,
      stopReason: expect.stringMatching(/below 11/) as unknown,
    });
    expect(types(w)).toEqual([
      `${PREFIX}started`,
      `${PREFIX}measured`,
      `${PREFIX}stopped`,
    ]);
    expect(mine(w)[2]?.data).toMatchObject({ cause: 'limit' });
    refused(w, act('continue'), /No paused exertion/);
    refused(w, trial(), /below 11/);
    // A heat source makes the air about 34.5: the effort heat is cut at 34 and the action stops.
    const hot = fresh();
    const cave = hot.objects.find((o) => o.id === 'cave-1');
    if (!cave) throw new Error('Missing cave-1.');
    cave.data.heating = 34.5 - forestClimate(hot, CAVE).temperature;
    actor(hot).vitals.temperature = 33.9;
    const h = ok(step(hot, { edda: trial({ maxRounds: 2 }) }));
    const m = measurement(h);
    expect(m.capped).toBe(true);
    expect(m.body).toBe(34);
    expect(Number(m.heatVersusRest)).toBeLessThan(HEAT);
    expect(Number(m.heatVersusRest)).toBeCloseTo(34 - Number(m.atRest), 7);
    expect(actor(h).vitals.temperature).toBe(34);
    expect(actor(h).vitals.health).toBe(100);
    expect(job(h)).toMatchObject({
      status: 'stopped',
      stopReason: expect.stringMatching(/reached 34/) as unknown,
    });
    refused(h, trial(), /at or above 34/);
    // Above 34 at rest, the effort adds nothing.
    const hotter = v7Clone(hot);
    const c2 = hotter.objects.find((o) => o.id === 'cave-1');
    if (!c2) throw new Error('Missing cave-1.');
    c2.data.heating =
      Number(c2.data.heating) + 40 - forestClimate(hotter, CAVE).temperature;
    actor(hotter).vitals.temperature = 33.99;
    const over = measurement(ok(step(hotter, { edda: trial() })));
    expect(Number(over.atRest)).toBeGreaterThan(34);
    expect(over.heatVersusRest).toBe(0);
    expect(over.body).toBe(over.atRest);
  });

  it('refuses below 7, without energy, starving, without room, with an open action or bad arguments, at no cost', () => {
    const cold = fresh();
    actor(cold).vitals.temperature = 6.99;
    refused(cold, trial(), /below 7, where cold damage has begun/);
    const tired = fresh();
    actor(tired).vitals.energy = 10.99;
    refused(tired, trial(), /below 11/);
    const empty = fresh();
    actor(empty).vitals.energy = 0;
    refused(empty, trial(), /below 11/);
    const hungry = fresh();
    actor(hungry).vitals.satiety = 0;
    refused(hungry, trial(), /starving/);
    const wall = place(fresh(), BY_WALL);
    refused(wall, trial({ movement: 'stepping' }), /within 0\.3 m/);
    ok(step(wall, { edda: trial() }));
    const crowded = place(fresh(), { x: CAVE.x + 0.6, y: CAVE.y }, 'tarn');
    refused(crowded, trial({ movement: 'stepping' }), /Tarn is within 0\.3 m/);
    refused(fresh(), act('trial'), /movement/);
    refused(fresh(), trial({ movement: 'running' }), /declared choices/);
    refused(fresh(), trial({ intensity: 2 }), /intensity/);
    refused(fresh(), trial({ maxRounds: 3 }), /maxRounds/);
    refused(fresh(), act('continue'), /No paused exertion/);
    refused(fresh(), act('stop'), /No open exertion/);
    const paused = ok(step(fresh(), { edda: trial({ maxRounds: 2 }) }));
    expect(job(paused)?.status).toBe('paused');
    refused(paused, trial(), /still open: continue or stop it first/);
  });

  it('continues a paused action only by request, after fresh checks and within its allowance, and stops on request', () => {
    let w = ok(step(fresh(), { edda: trial({ maxRounds: 2 }) }));
    expect(types(w)).toEqual([
      `${PREFIX}started`,
      `${PREFIX}measured`,
      `${PREFIX}paused`,
    ]);
    expect(job(w)).toMatchObject({
      status: 'paused',
      completedWork: 1,
      remainingWork: 1,
    });
    // Nothing continues by itself: a rest round adds no heat and keeps it paused.
    const idle = v7Clone(w);
    w = ok(step(w, { edda: REST }));
    expect(types(w)).toEqual([]);
    expect(job(w)?.status).toBe('paused');
    // The next effort round after a fresh check, then the allowance is used.
    const e = actor(w).vitals.energy;
    w = ok(step(w, { edda: act('continue') }));
    expect(types(w)).toEqual([
      `${PREFIX}continued`,
      `${PREFIX}measured`,
      `${PREFIX}completed`,
    ]);
    expect(actor(w).vitals.energy).toBeCloseTo(e - 1, 8);
    expect(job(w)).toMatchObject({
      status: 'completed',
      completedWork: 2,
      remainingWork: 0,
      paidEnergy: 2,
    });
    expect(measurement(w).round).toBe(2);
    refused(w, act('continue'), /No paused exertion/);
    // Stop ends a paused action at no cost and keeps its record.
    const s0 = v7Clone(idle);
    const s = ok(step(s0, { edda: act('stop') })),
      still = step(s0).world;
    expect(types(s)).toEqual([`${PREFIX}stopped`]);
    expect(mine(s)[0]?.data).toMatchObject({
      cause: 'stop',
      status: 'stopped',
      completedRounds: 1,
      paidEnergy: 1,
    });
    expect(actor(s).vitals).toEqual(actor(still).vitals);
    expect(job(s)?.measurements).toHaveLength(1);
    refused(s, act('continue'), /No paused exertion/);
    // A failed fresh check ends it without spending.
    const b0 = v7Clone(idle);
    actor(b0).vitals.temperature = 6.9;
    const b = ok(step(b0, { edda: act('continue') })),
      unchanged = step(b0).world;
    expect(types(b)).toEqual([`${PREFIX}blocked`]);
    expect(mine(b)[0]?.data).toMatchObject({
      status: 'blocked',
      cause: 'check',
      stopReason: expect.stringMatching(/below 7/) as unknown,
    });
    expect(actor(b).vitals).toEqual(actor(unchanged).vitals);
    expect(job(b)?.paidEnergy).toBe(1);
    // A new trial may start after the action ends, with its own checks.
    ok(step(s, { edda: trial() }));
  });

  it('ends at death once, keeps its record, refunds nothing and never resumes', () => {
    let w = ok(step(fresh(), { edda: trial({ maxRounds: 2 }) }));
    actor(w).vitals.health = 0.01;
    actor(w).vitals.satiety = 0;
    w = step(w).world;
    expect(
      w.events.filter((e) => e.type === 'died').map((e) => e.actor),
    ).toEqual(['edda']);
    const ended = mine(w).find((e) => e.type === `${PREFIX}stopped`);
    expect(ended?.data).toMatchObject({ cause: 'death', status: 'stopped' });
    expect(mine(w).filter((e) => e.type === `${PREFIX}stopped`)).toHaveLength(
      1,
    );
    expect(job(w)).toMatchObject({
      status: 'stopped',
      completedWork: 1,
      paidEnergy: 1,
    });
    expect(job(w)?.measurements).toHaveLength(1);
    // The respawned person has no open action to continue.
    expect(actor(w).vitals.health).toBeGreaterThan(0);
    refused(w, act('continue'), /No paused exertion/);
    w = step(w).world;
    expect(mine(w)).toEqual([]);
  });

  it('awards nothing: no satisfaction, milestone or confirmed information, and no excluded word anywhere it shows', () => {
    const seen: V7Event[] = [];
    let w = fresh();
    let idle = fresh();
    for (const a of [
      act('assess'),
      trial({ maxRounds: 2 }),
      act('continue'),
      trial({ movement: 'stepping', maxRounds: 2, intensity: 0.5 }),
      act('stop'),
      trial({ maxRounds: 2 }),
    ]) {
      w = ok(step(w, { edda: a }));
      idle = step(idle).world;
      seen.push(...w.events);
    }
    // The same cold in both worlds: the blocked round and the idle one take the same damage.
    actor(w).vitals.temperature = 6.9;
    actor(idle).vitals.temperature = 6.9;
    w = ok(step(w, { edda: act('continue') }));
    idle = step(idle).world;
    seen.push(...w.events);
    for (const e of seen.filter((e) => e.actor === 'edda'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ]).not.toContain(e.type);
    expect(seen.some((e) => e.data.qualified === true)).toBe(false);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
    expect(actor(w).wellbeing.mental).toBe(actor(idle).wellbeing.mental);
    expect(actor(w).experience?.mental).toBe(actor(idle).experience?.mental);
    expect(actor(w).experience?.pleasure).toBe(
      actor(idle).experience?.pleasure,
    );
    expect(JSON.stringify(actor(w).wellbeing.sources)).not.toContain(id);
    // Every event, record and summary the person can see.
    const text = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith(PREFIX) || e.interface === id),
      actor(w).memory.knowledge,
      actor(w).extensionState,
      collectiveJobs(w, id),
    ]);
    for (const t of [
      'assessed',
      'started',
      'continued',
      'measured',
      'paused',
      'completed',
      'stopped',
      'blocked',
    ])
      expect(text).toContain(`${PREFIX}${t}`);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('changes nothing where the revision is not installed or no effort round was paid this round', () => {
    // An installed world where the person does not exert: the same body update as without it.
    const w0 = fresh();
    const without = v7Clone(w0);
    without.revisions = without.revisions.filter((r) => r !== REVISION);
    const a = step(w0).world,
      b = step(without).world;
    expect(actor(a).vitals).toEqual(actor(b).vitals);
    // A record marked for this round heats nothing where the revision is absent.
    const marked = ok(step(fresh(), { edda: trial({ maxRounds: 2 }) }));
    const j = job(marked);
    if (!j) throw new Error('Missing record.');
    Object.assign(j, {
      status: 'active',
      effortTick: marked.tick + 1,
      measuredTick: -1,
    });
    const off = v7Clone(marked);
    off.revisions = off.revisions.filter((r) => r !== REVISION);
    const plain = v7Clone(off);
    plain.state = Object.fromEntries(
      Object.entries(plain.state).filter(
        ([, v]) =>
          !(
            v &&
            typeof v === 'object' &&
            !Array.isArray(v) &&
            v.ability === id
          ),
      ),
    );
    const x = step(off).world,
      y = step(plain).world;
    expect(mine(x)).toEqual([]);
    expect(actor(x).vitals.temperature).toBe(actor(y).vitals.temperature);
    // The ex26 world (another scope) has no such package at all.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(other.revisions).not.toContain(REVISION);
  });
});
