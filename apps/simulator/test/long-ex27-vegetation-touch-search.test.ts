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
  V7World,
} from '@self-evolving-world/world-core';
import {
  VEGETATION_TOUCH,
  resolveLane,
  touchCoverage,
  touchLanes,
} from '../../../packages/world-core/src/long-ex27-vegetation-touch-physics.js';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'search-vegetation-by-touch';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const PLANT = 'commons-berry-7-0';
const EVENTS = [
  'vegetation-touch-assessed',
  'vegetation-touch-refused',
  'vegetation-touch-move-started',
  'vegetation-touch-move-partial',
  'vegetation-touch-move-complete',
  'vegetation-touch-move-blocked',
  'vegetation-touch-contact-started',
  'vegetation-touch-contact-partial',
  'vegetation-touch-contact-complete',
  'vegetation-touch-contact-blocked',
  'vegetation-touch-paused',
  'vegetation-touch-cancelled',
  'vegetation-touch-report',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 172 packages registered before development-29 (up to and
 * including stationary-cold-thermogenesis@1). */
const EXISTING_DIGEST =
  'd68f7ef74d75fe857bedd72bb491e5167bbf72fe5be8ab2ce7ea969663149be1';
/** The same map over the first 171, as asserted by stationary-cold-thermogenesis@1. */
const THERMOGENESIS_DIGEST =
  'a8b57fe8d6fb79772129f17ba19b85a664119b99a755038bee72d56d7186db5f';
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
];
/** Rook's archived round-164 place and vitals: outdoors in cold rain, body 4.53. */
const ROOK_PLACE = { x: 46, y: 2 };
const ROUND164 = {
  health: 98.58153119,
  energy: 39,
  satiety: 59.3,
  temperature: 4.53382822,
};
/** A warm body, so movement and contact may run. */
const WARM = { ...ROUND164, temperature: 30 };
/** 0.29 m east of the plant centre: the whole 0.5 m patch is within reach. */
const BESIDE = { x: 43.92, y: 3.88 };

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
const actor = (w: V7World, who = 'rook'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World, tick: number): V7Event[] =>
  w.events.filter(
    (e) => e.actor === 'rook' && e.tick > tick && MINE.has(e.type),
  );
const types = (w: V7World, tick: number) => mine(w, tick).map((e) => e.type);
const one = (w: V7World, tick: number, type: string) => {
  const e = mine(w, tick).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.rook?.success, r.outcomes.rook?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const SEARCH = (args: V7Data = {}) =>
  act('search', {
    purpose: 'feel the plant for anything on its surface',
    target: PLANT,
    maxRounds: 8,
    maxEnergy: 2,
    maxDistance: 0,
    ...args,
  });
const session = (w: V7World) =>
  actor(w).extensionState[STATE] as V7Data | undefined;
const plant = (w: V7World) => {
  const o = w.objects.find((o) => o.id === PLANT);
  if (!o) throw new Error('Missing plant.');
  return o;
};
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNED = (() => {
  let w = installed();
  for (let i = 0; i < 2; i++)
    w = ok(step(w, { rook: { interface: 'learn', args: { ability: id } } }));
  return w;
})();
/** A Rook-like person at round 164 at a given place, after one observing round there. */
function rook164(at = ROOK_PLACE, vitals = ROUND164) {
  let w = v7Clone(LEARNED);
  w.tick = 163;
  w.time = 538;
  actor(w).position = { ...at };
  w = step(w).world;
  Object.assign(actor(w).vitals, vitals);
  return w;
}

/** A refusal before any cost: the round passes as an idle one would, apart from the event. */
function refused(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { rook: action }),
    idle = step(w).world,
    g = ok(r);
  expect(actor(g).vitals).toEqual(actor(idle).vitals);
  expect(actor(g).position).toEqual(actor(idle).position);
  expect(session(g)).toEqual(session(idle));
  expect(types(g, w.tick)).toEqual(['vegetation-touch-refused']);
  const e = one(g, w.tick, 'vegetation-touch-refused');
  expect(e.description).toMatch(why);
  expect(e.description).toMatch(/Nothing was spent/);
  expect(e.data.paidEnergy).toBe(0);
  expect((e.data.visual as V7Data).handSweep).toBe(false);
  expect((e.data.visual as V7Data).discoverySparkle).toBe(false);
  return e;
}
/** Runs the same search action round after round until it completes. */
function run(w: V7World, action: V7Action, max = 12) {
  let g = w;
  const rounds: Round[] = [],
    events: V7Event[] = [];
  for (let i = 0; i < max; i++) {
    const r = step(g, { rook: action });
    rounds.push(r);
    events.push(...mine(r.world, g.tick));
    g = ok(r);
    if (r.outcomes.rook?.complete) break;
  }
  return { world: g, rounds, events };
}

describe('search reachable surfaces and vegetation by touch in ex27', () => {
  it('is registered as scoped[30] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[30]).toBe(pkg);
    expect(scoped[29]?.id).toBe('stationary-cold-thermogenesis');
    expect(scoped.slice(0, 30)).toEqual(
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
      'foundation-forest@1 kernel.navigate',
      'base:navigate:1',
      'search-surfaces-by-touch@1',
      'examine-material-by-touch@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    expect(pkg.reuse?.source).toContain('v7NavigateStep');
    expect(pkg.events).toEqual(EVENTS);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Search reachable surfaces and vegetation by touch',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: { target: 'optional-exact-visible' },
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: { duration: null, interruption: 'cancel' },
    });
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'search',
      'resume',
      'cancel',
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
    expect(V7_PACKAGES[171]?.id).toBe('stationary-cold-thermogenesis');
    expect(V7_PACKAGES[172]).toBe(pkg);
    expect(digest(172)).toBe(EXISTING_DIGEST);
    expect(digest(171)).toBe(THERMOGENESIS_DIGEST);
  });

  it('is learned in two rounds without study energy and cannot be used before', () => {
    let g = installed();
    expect(step(g, { rook: act('cancel') }).outcomes.rook?.success).toBe(false);
    for (let i = 0; i < 2; i++) {
      const idle = step(g).world,
        r = step(g, { rook: { interface: 'learn', args: { ability: id } } });
      g = ok(r);
      expect(actor(g).vitals.energy).toBe(actor(idle).vitals.energy);
    }
    expect(actor(g).mastered).toContain(id);
  });

  it('gives a Rook-like person (body 4.53 in cold rain) an assessment with disclosed exposure and refuses a search before any cost', () => {
    const w = rook164();
    expect(actor(w).vitals.temperature).toBeLessThan(7);
    // A search below body 7 is refused before any cost, never moving or touching.
    const e = refused(
      w,
      SEARCH({ maxDistance: 4 }),
      /body temperature 4\.53 is below 7/,
    );
    expect(e.data.reasonCodes).toContain('body-below-7');
    // Assessment first discloses the cold and hunger exposure and needs acceptance.
    const d = refused(
      w,
      act('assess', { purpose: 'quote a touch search', target: PLANT }),
      /cold and hunger exposure/,
    );
    expect(d.data.reasonCodes).toContain('exposure-not-accepted');
    expect(d.data.quote).toBeTruthy();
    // Accepted: 1 round, 0.2 energy, no movement or contact.
    const idle = step(w).world,
      g = ok(
        step(w, {
          rook: act('assess', {
            purpose: 'quote a touch search',
            target: PLANT,
            maxRounds: 10,
            maxEnergy: 8,
            maxDistance: 4,
            acceptExposure: true,
          }),
        }),
      );
    expect(types(g, w.tick)).toEqual(['vegetation-touch-assessed']);
    expect(actor(g).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      6,
    );
    expect(actor(g).position).toEqual(actor(idle).position);
    const a = one(g, w.tick, 'vegetation-touch-assessed'),
      q = a.data.quote as V7Data,
      conv = q.conversion as V7Data;
    expect(conv.timeUnitsPerRound).toBe(w.config.dt);
    expect(conv.speedPerTimeUnit).toBe(0.8);
    expect(conv.distancePerRound).toBeCloseTo(
      (w.config.speed * w.config.dt) / Number(conv.travelFactor),
      6,
    );
    expect(Number(q.routeDistance)).toBeGreaterThan(2);
    expect(q.navigationRounds).toBe(
      Math.ceil(Number(q.routeDistance) / Number(conv.distancePerRound)),
    );
    expect(q.contactLanes).toBe(5);
    expect(q.contactEnergy).toBe(1);
    expect((q.exposure as V7Data).cold).toMatch(/below 7/);
    expect((q.exposure as V7Data).hunger).toMatch(/satiety/);
    expect(a.data.searchExecutableNow).toBe(false);
    expect(a.data.searchReasons).toContain('body-below-7');
    expect(a.data.paidEnergy).toBe(0.2);
    expect(session(g)).toBeUndefined();
    expect(plant(g).data).toEqual(plant(idle).data);
  });

  it('refuses before any cost on a failing forecast, missing ceilings, an unobserved target and people as surfaces', () => {
    const w = rook164(BESIDE, WARM);
    refused(w, act('search', { purpose: 'x', target: PLANT }), /maxRounds/);
    // Below the schema minimum the action is rejected before the handler, at no cost.
    const zero = step(w, { rook: SEARCH({ maxRounds: 0 }) });
    expect(zero.outcomes.rook?.success).toBe(false);
    expect(actor(zero.world).vitals).toEqual(actor(step(w).world).vitals);
    refused(w, SEARCH({ maxEnergy: 0 }), /maxEnergy/);
    // An unobserved or absent target fails reference resolution before the handler, at no cost.
    const absent = step(w, { rook: SEARCH({ target: 'no-such-plant' }) });
    expect(absent.outcomes.rook?.success).toBe(false);
    expect(actor(absent.world).vitals).toEqual(actor(step(w).world).vitals);
    refused(w, SEARCH({ purpose: '' }), /purpose/);
    // The next ordinary body update must stay at 7 or more.
    const cold = v7Clone(w);
    actor(cold).vitals.temperature = 7.0001;
    const f = refused(cold, SEARCH(), /next ordinary body update/);
    expect(f.data.reasonCodes).toContain('forecast-below-7');
    // Another person in the patch is never a surface.
    const crowded = v7Clone(w);
    actor(crowded, 'kai').position = { x: 43.45, y: 3.88 };
    refused(crowded, SEARCH(), /people are not surfaces/);
    // A stationary search with the plant out of reach and distance 0 is refused.
    const far = rook164(ROOK_PLACE, WARM);
    refused(far, SEARCH(), /exceeds maxDistance/);
  });

  it('resolves lanes against real geometry and reach: 0.1 m lanes, 0.5 m patch, clipping, no empty area', () => {
    const w = rook164(BESIDE, WARM),
      a = actor(w),
      o = plant(w),
      patch = { x: o.spatial.x, y: o.spatial.y, side: 0.5 },
      lanes = touchLanes(a.position, patch, 0);
    expect(VEGETATION_TOUCH).toMatchObject({
      side: 0.5,
      lanes: 5,
      laneWidth: 0.1,
      reach: 0.65,
      laneEnergy: 0.2,
      assessEnergy: 0.2,
    });
    expect(lanes).toHaveLength(5);
    for (const l of lanes) {
      expect(l.width).toBeLessThanOrEqual(0.1);
      expect(l.length).toBeLessThanOrEqual(0.5);
    }
    // Stacked from the edge nearest the body (east) toward the far edge.
    expect(lanes[0]?.from.x).toBeGreaterThan(lanes[4]?.from.x ?? 99);
    const out = lanes.map((l) => resolveLane(w, a, l, [o]));
    const radius =
      o.spatial.shape.kind === 'circle' ? o.spatial.shape.radius : 0;
    for (const [i, x] of out.entries()) {
      const l = lanes[i];
      if (!l) throw new Error('lane');
      const offset = Math.abs(l.from.x - o.spatial.x),
        chord = 2 * Math.sqrt(Math.max(0, radius ** 2 - offset ** 2));
      expect(x.status).toBe('complete');
      expect(x.contacted).toBeCloseTo(chord, 1);
      expect(x.contacted + x.off).toBeCloseTo(l.length, 6);
      expect(x.area).toBeCloseTo(x.contacted * l.width, 6);
      expect(x.surfaces).toEqual([PLANT]);
    }
    // Only represented surface counts: the swept area is about the disc, not the 0.25 m2 square.
    const area = out.reduce((n, x) => n + x.area, 0);
    expect(area).toBeLessThan(0.25);
    expect(area).toBeCloseTo(Math.PI * radius ** 2, 1);
    // Beyond 0.65 m of the body nothing is contacted.
    const away = v7Clone(a);
    away.position = { x: o.spatial.x + 0.85, y: o.spatial.y };
    const far = lanes.map((l) => resolveLane(w, away, l, [o]));
    expect(far.every((x) => x.contacted === 0 || x.beyond > 0)).toBe(true);
    expect(far.some((x) => x.status === 'empty')).toBe(true);
    // A lane off every surface counts nothing.
    const empty = resolveLane(
      w,
      a,
      { ...lanes[0], from: { x: 45, y: 5 }, to: { x: 45, y: 5.5 } } as never,
      [o],
    );
    expect(empty).toMatchObject({ status: 'empty', contacted: 0, area: 0 });
  });

  it('sweeps one lane a round at 0.2 energy into a coverage ledger, with unresolved structure, no hidden stock and nothing collected', () => {
    const w = rook164(BESIDE, WARM),
      before = plant(w),
      stacks = JSON.stringify(w.stacks);
    const { world: g, rounds, events } = run(w, SEARCH());
    expect(rounds).toHaveLength(5);
    const pick = (type: string) => {
      const e = events.find((e) => e.type === type);
      if (!e) throw new Error(`Missing ${type}.`);
      return e;
    };
    for (const [i, r] of rounds.entries())
      expect(r.outcomes.rook?.complete).toBe(i === 4);
    const t = events.map((e) => e.type);
    expect(
      t.filter((x) => x === 'vegetation-touch-contact-started'),
    ).toHaveLength(5);
    expect(
      t.filter((x) => x === 'vegetation-touch-contact-complete'),
    ).toHaveLength(5);
    expect(t.at(-1)).toBe('vegetation-touch-report');
    expect(t.some((x) => x.includes('move'))).toBe(false);
    const s = session(g) as V7Data;
    expect(s.status).toBe('completed');
    expect(s.used).toEqual({ rounds: 5, energy: 1, distance: 0, moves: 0 });
    const ledger = s.ledger as V7Data[];
    expect(ledger.map((e) => e.status)).toEqual(Array(5).fill('complete'));
    for (const e of ledger) {
      expect(e.energy).toBe(0.2);
      expect(e.revisions).toEqual(['foundation-forest@1']);
      expect(e.pose).toMatchObject({ x: BESIDE.x, y: BESIDE.y });
    }
    const report = pick('vegetation-touch-report').data.report as V7Data,
      cov = report.coverage as V7Data;
    expect(cov).toMatchObject({
      requestedLanes: 5,
      requestedArea: 0.25,
      lanesComplete: 5,
      lanesPartial: 0,
      lanesBlocked: 0,
      lanesUnexamined: 0,
    });
    expect(Number(cov.contactedArea)).toBeLessThan(0.25);
    expect(cov).toEqual(
      touchCoverage([{ x: 43.63, y: 3.88, side: 0.5 }], ledger as never),
    );
    const contact = (report.contacts as V7Data[])[0] as V7Data;
    expect(contact).toMatchObject({
      id: PLANT,
      revision: 'foundation-forest@1',
      structure: 'surface contacted; structure unresolved',
    });
    expect(['visible identification', 'unidentified touch']).toContain(
      contact.label,
    );
    expect(report.negativeScope).toBeNull();
    expect(JSON.stringify(report)).not.toMatch(/"stock"|"capacity"|"growth"/);
    expect(report.inventory).toBe('unchanged');
    // Stock, ownership and inventory are untouched; no reward account moves.
    expect(plant(g).data.stock).toBe(before.data.stock);
    expect(JSON.stringify(g.stacks)).toBe(stacks);
    expect(
      g.events.some(
        (e) =>
          e.actor === 'rook' && e.type === 'satisfaction' && e.tick > w.tick,
      ),
    ).toBe(false);
    expect(report.experience).toMatch(/award 0/);
    expect(report.informative).toBe(true);
    for (const e of events) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'rook',
        reward: 'none',
      });
      expect((e.data.visual as V7Data).discoverySparkle).toBe(false);
      expect((e.data.visual as V7Data).collectedIcon).toBe(false);
      expect((e.data.visual as V7Data).foodGain).toBe(false);
      expect(e.data.qualified).toBeUndefined();
    }
    const lane = pick('vegetation-touch-contact-complete');
    expect(lane.data).toMatchObject({ mode: 'search', paidEnergy: 0.2 });
    expect(lane.data.lane).toMatchObject({ patch: 0, lane: 0, width: 0.1 });
    expect(lane.data.interval).toEqual({ start: w.tick + 1, end: w.tick + 1 });
    // A repeat of the same sweep adds no new information.
    const again = run(g, SEARCH()).world,
      second = (actor(again).extensionState[REPORTS] as V7Data[]).at(
        -1,
      ) as V7Data;
    expect(second.informative).toBe(false);
  });

  it('stops before an indivisible lane that would pass a ceiling and charges only started work', () => {
    const w = rook164(BESIDE, WARM);
    const { world: g, rounds } = run(w, SEARCH({ maxEnergy: 0.5 }));
    expect(rounds).toHaveLength(3);
    const s = session(g) as V7Data;
    expect(s.status).toBe('stopped');
    expect(s.used).toMatchObject({ rounds: 2, energy: 0.4 });
    expect(s.stopReason).toMatch(/energy ceiling/);
    const byRounds = run(w, SEARCH({ maxRounds: 2 })).world;
    expect(session(byRounds)).toMatchObject({
      status: 'stopped',
      used: { rounds: 2, energy: 0.4 },
    });
  });

  it('moves in bounded navigate segments at navigate speed and cost, checked before each, then sweeps', () => {
    const w = rook164(ROOK_PLACE, WARM),
      start = { ...actor(w).position };
    const {
      world: g,
      rounds,
      events,
    } = run(w, SEARCH({ maxDistance: 4, maxRounds: 12, maxEnergy: 8 }), 14);
    const moves = events.filter((e) =>
      [
        'vegetation-touch-move-partial',
        'vegetation-touch-move-complete',
      ].includes(e.type),
    );
    expect(moves.length).toBeGreaterThanOrEqual(3);
    expect(events[0]?.type).toBe('vegetation-touch-move-started');
    let total = 0;
    for (const e of moves) {
      const seg = e.data.segment as V7Data,
        conv = seg.conversion as V7Data;
      expect(Number(seg.distance)).toBeLessThanOrEqual(
        Number(conv.distancePerRound) + 1e-6,
      );
      expect(Number(seg.distance)).toBeLessThanOrEqual(0.8 + 1e-6);
      expect(Number(seg.energy)).toBeCloseTo(
        Number(seg.distance) * 2 * Number(conv.travelFactor),
        5,
      );
      total += Number(seg.distance);
    }
    const s = session(g) as V7Data;
    expect((s.used as V7Data).distance).toBeCloseTo(total, 5);
    expect((s.used as V7Data).moves).toBe(moves.length);
    expect(
      Math.hypot(actor(g).position.x - start.x, actor(g).position.y - start.y),
    ).toBeGreaterThan(2);
    expect(rounds.length).toBe(Number((s.used as V7Data).rounds));
    expect(s.status).toBe('completed');
    expect(
      (s.ledger as V7Data[]).filter((e) => e.status === 'complete').length,
    ).toBeGreaterThan(0);
    // An energy ceiling stops before the segment that would pass it; only travel is charged.
    const short = run(
      w,
      SEARCH({ maxDistance: 4, maxRounds: 12, maxEnergy: 3 }),
    ).world;
    const cut = session(short) as V7Data;
    expect(cut).toMatchObject({ status: 'stopped' });
    expect(cut.stopReason).toMatch(/energy ceiling/);
    expect(Number((cut.used as V7Data).energy)).toBeLessThanOrEqual(3);
    expect(cut.ledger).toEqual([]);
  });

  it('records an obstruction as a partial lane, pauses, resumes after fresh checks, and cancels free', () => {
    const w = rook164(BESIDE, WARM);
    let g = ok(step(w, { rook: SEARCH() }));
    g = ok(step(g, { rook: SEARCH() }));
    // Another person steps into the far side of the patch after two lanes.
    actor(g, 'kai').position = { x: 43.45, y: 3.88 };
    const t1 = g.tick;
    g = ok(step(g, { rook: SEARCH() }));
    expect(types(g, t1)).toEqual([
      'vegetation-touch-contact-started',
      'vegetation-touch-contact-partial',
      'vegetation-touch-paused',
    ]);
    const lane = one(g, t1, 'vegetation-touch-contact-partial');
    expect(lane.data.obstruction).toBe('person kai');
    expect(lane.data.paidEnergy).toBe(0.2);
    let s = session(g) as V7Data;
    expect(s.status).toBe('paused');
    expect((s.ledger as V7Data[]).map((e) => e.status)).toEqual([
      'complete',
      'complete',
      'partial',
    ]);
    expect(Number((s.ledger as V7Data[])[2]?.contacted)).toBeGreaterThan(0);
    expect(Number((s.ledger as V7Data[])[2]?.unswept)).toBeGreaterThan(0);
    expect(s.used).toMatchObject({ rounds: 3, energy: 0.6 });
    // Resume rechecks and continues with the next lane; paid lanes are not repeated.
    actor(g, 'kai').position = { x: 20, y: 20 };
    const t2 = g.tick;
    g = ok(step(g, { rook: act('resume') }));
    expect(types(g, t2)).toEqual([
      'vegetation-touch-contact-started',
      'vegetation-touch-contact-complete',
    ]);
    s = session(g) as V7Data;
    expect((s.ledger as V7Data[]).map((e) => e.lane)).toEqual([0, 1, 2, 3]);
    // Cancel is immediate and free and keeps the record.
    const idle = step(g).world,
      t3 = g.tick,
      c = ok(step(g, { rook: act('cancel') }));
    expect(types(c, t3)).toEqual(['vegetation-touch-cancelled']);
    expect(actor(c).vitals).toEqual(actor(idle).vitals);
    expect(session(c)).toMatchObject({
      status: 'cancelled',
      used: { rounds: 4, energy: 0.8 },
    });
    refused(c, act('resume'), /no search is open/);
    refused(c, act('cancel'), /no search is open/);
  });

  it('pauses on a changed body before a lane, invalidates future lanes on changed target geometry, and ends once on death', () => {
    const w = rook164(BESIDE, WARM);
    let g = ok(step(w, { rook: SEARCH() }));
    // Cooled below 7 between lanes: the next lane is not started and costs nothing.
    const cooled = v7Clone(g);
    actor(cooled).vitals.temperature = 5;
    const idle = step(cooled).world,
      c = ok(step(cooled, { rook: SEARCH() }));
    expect(types(c, cooled.tick)).toEqual(['vegetation-touch-paused']);
    expect(actor(c).vitals.energy).toBe(actor(idle).vitals.energy);
    expect(session(c)).toMatchObject({ status: 'paused' });
    refused(c, SEARCH(), /resume or cancel/);
    // Changed target geometry: remaining lanes are invalidated, history kept.
    const changed = v7Clone(g);
    plant(changed).revision = 'changed@1';
    const t = changed.tick;
    g = ok(step(changed, { rook: SEARCH() }));
    expect(types(g, t)).toEqual(['vegetation-touch-report']);
    const ledger = (session(g) as V7Data).ledger as V7Data[];
    expect(ledger.map((e) => e.status)).toEqual([
      'complete',
      'invalidated',
      'invalidated',
      'invalidated',
      'invalidated',
    ]);
    expect(ledger[0]?.revisions).toEqual(['foundation-forest@1']);
    // Death ends an open session exactly once.
    const d = ok(step(w, { rook: SEARCH() })),
      pkg = pkgOf(),
      n = d.events.length;
    pkg.onDeath?.(d, actor(d));
    pkg.onDeath?.(d, actor(d));
    expect(d.events.slice(n).map((e) => e.type)).toEqual([
      'vegetation-touch-report',
    ]);
    expect(session(d)).toMatchObject({
      status: 'ended',
      stopReason: 'ended by death',
    });
  });
});
