import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  v7Clone,
  v7Distance,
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

const id = 'bounded-measured-exertion';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const GENTLE = 'controlled-exertion';
/** controlled-exertion@1's conversion: 0.35 for 3 energy. */
const HEAT = 0.35 / 3;
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'exertion-inspection',
  'exertion-start',
  'exertion-measurement',
  'exertion-stop',
  'exertion-refused',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 162 packages registered before development-21 (up to and
 * including apply-basal-fuel-support@1). */
const EXISTING_DIGEST =
  '31a7440b6a4f85c7b3d69ed50e1aee1833f074737d4a17333cb506bd0382cbb7';
/** The same map over the first 161, as asserted by apply-basal-fuel-support@1. */
const BASAL_DIGEST =
  'fc30c0c6ac4e1e109422801617d953366c45e13890d3288d8de512ba3a5b13c4';
/** sha256 of JSON.stringify of controlled-exertion@1 alone. */
const GENTLE_SHA =
  'd13f91015bcdf123583a8c9abf3c3cca1f659e64b12feae4c4b3ac5256e36e9d';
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
];
/** Wren's round-139 place in the open and vitals; Ivo's reported place (0.99 m away). */
const WREN_PLACE = { x: 33.5, y: 28.5 };
const IVO_PLACE = { x: 32.8, y: 29.2 };
const ROUND139 = {
  health: 100,
  energy: 39.4,
  satiety: 51,
  temperature: 9.36295147,
};
const PRE = {
  body: ROUND139.temperature,
  health: ROUND139.health,
  energy: ROUND139.energy,
  satiety: ROUND139.satiety,
};
/** Beside cave-1's inner west wall: room for limb movement, not for stepping. */
const BY_WALL = { x: 33.37, y: 7.937 };
const MISSING_LIMBS =
  'a moderate limb-only effort rule: no expenditure rate for limb movement above the gentle 1 energy a round of controlled-exertion@1 is represented (navigate covers leg locomotion only)';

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
const actor = (w: V7World, who = 'wren'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'wren') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World, who = 'wren'): V7Event[] =>
  w.events.filter((e) => e.actor === who && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.wren?.success, r.outcomes.wren?.reason).toBe(true);
  expect(r.outcomes.wren?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const trial = (energy: number, args: V7Data = {}) =>
  act('trial', { movement: 'stepping', energy, ...args });
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const STUDIED = (() => {
  const r = step(installed(), { wren: LEARN });
  expect(r.outcomes.wren?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Wren as at round 139 in the open, carrying nothing, with Ivo at his reported place and
 * everyone else well away; the clock and season are set to round 139's (time 514), so the next
 * round has round 140's air. */
const WREN = (() => {
  const w = v7Clone(STUDIED);
  w.tick = 139;
  w.time = 514;
  place(w, WREN_PLACE);
  Object.assign(actor(w).vitals, ROUND139);
  place(w, IVO_PLACE, 'ivo');
  w.stacks = w.stacks.filter((s) => s.owner !== 'wren');
  for (const a of w.actors)
    if (!['wren', 'ivo'].includes(a.id))
      expect(v7Distance(a.position, WREN_PLACE)).toBeGreaterThan(2);
  return w;
})();
const wren139 = () => v7Clone(WREN);
/** The same world without this person's record of the operation. */
const unmark = (w: V7World) => {
  const a = actor(w);
  a.extensionState = Object.fromEntries(
    Object.entries(a.extensionState).filter(([k]) => k !== STATE),
  );
};
const measurement = (w: V7World): V7Data =>
  one(w, 'exertion-measurement').data.measurement as V7Data;

/** A refused request spends nothing and leaves the world as an idle round would, apart from its
 * own refusal event. */
function refused(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  expect(r.outcomes.wren?.success, r.outcomes.wren?.reason).toBe(true);
  expect(types(r.world)).toEqual([...types(idle), 'exertion-refused']);
  const e = one(r.world, 'exertion-refused');
  expect(e.description).toMatch(why);
  expect(e.data).toMatchObject({ paidEnergy: 0, reward: 'none' });
  expect((e.data.visual as V7Data).animate).toBe(false);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).extensionState[STATE]).toEqual(
    actor(idle).extensionState[STATE],
  );
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  return e;
}
/** A thrown argument error: nothing at all happens beyond an idle round. */
function invalid(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  expect(r.outcomes.wren?.success).toBe(false);
  expect(r.outcomes.wren?.reason).toMatch(why);
  expect(types(r.world)).toEqual(types(idle));
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
}

describe('bounded measured exertion in ex27', () => {
  it('is registered after apply-basal-fuel-support@1 for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[20]).toBe(pkg);
    expect(V7_PACKAGES[162]).toBe(pkg);
    expect(scoped.slice(0, 21)).toEqual([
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
    for (const name of ['controlled-exertion@1', 'navigate', 'probe'])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'room',
      'EXERTION',
      'v7Spend',
      'forestEvent',
      'forestPhysiology',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual([
      'exertion-inspection',
      'exertion-start',
      'exertion-measurement',
      'exertion-stop',
      'exertion-refused',
    ]);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded measured exertion',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'exertion-measurement',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    const props = ability.parameters.properties ?? {};
    expect(Object.keys(props)).toEqual([
      'mode',
      'movement',
      'energy',
      'duration',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['inspect', 'trial', 'stop']);
    expect(props.movement?.enum).toEqual(['stepping', 'limbs']);
    expect(props.energy).toEqual({ type: 'number', minimum: 0, maximum: 3 });
    expect(props.duration).toEqual({ type: 'integer', enum: [1] });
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
    // Every package registered before development-21, by id@version, is byte-identical.
    const digest = (list: V7Package[]) =>
      sha(
        Object.fromEntries(
          list
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    expect(existing).toHaveLength(162);
    expect(existing.at(-1)?.id).toBe('apply-basal-fuel-support');
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 161))).toBe(BASAL_DIGEST);
    // controlled-exertion@1, whose conversion and checks are reused, keeps its gentle limits.
    const gentle = V7_PACKAGES.find((p) => p.id === GENTLE);
    expect(sha(gentle)).toBe(GENTLE_SHA);
    const gentleProps = gentle?.abilities[0]?.parameters.properties ?? {};
    expect(gentleProps.intensity).toEqual({
      type: 'number',
      minimum: 0.25,
      maximum: 1,
    });
    expect(gentleProps.maxRounds).toEqual({
      type: 'integer',
      minimum: 1,
      maximum: 2,
    });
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
    const early = step(g, { wren: trial(1) });
    expect(early.outcomes.wren?.success).toBe(false);
    expect(early.outcomes.wren?.reason).toMatch(/master/i);
    expect(actor(early.world).vitals.energy).toBe(
      actor(step(g).world).vitals.energy,
    );
    expect(types(early.world)).toEqual([]);
    const learned = step(g, { wren: LEARN });
    expect(learned.outcomes.wren?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(actor(learned.world).vitals.energy).toBe(
      actor(step(g).world).vitals.energy,
    );
  });

  it("reads the moderate capacity from the world's own unloaded navigate round, 1.6 energy, and reports the limb-only rule as missing", () => {
    // The capacity source, executed: one full unloaded navigate round spends speed x dt x 2.
    const w = wren139();
    expect(w.config.speed * w.config.dt * 2).toBeCloseTo(1.6, 10);
    const walk = step(w, {
      wren: { interface: 'navigate', args: { target: '', x: 33.5, y: 25 } },
    });
    expect(walk.outcomes.wren?.success, walk.outcomes.wren?.reason).toBe(true);
    const walked = walk.world;
    expect(v7Distance(actor(walked).position, WREN_PLACE)).toBeCloseTo(0.8, 6);
    expect(ROUND139.energy - actor(walked).vitals.energy).toBeCloseTo(1.6, 6);
    // inspect: 0.2 energy, no heat, a dated report for each movement.
    const r = step(w, { wren: act('inspect') }),
      idle = step(w).world;
    const seen = ok(r);
    expect(types(seen)).toEqual(['exertion-inspection']);
    expect(actor(seen).vitals.energy).toBe(r8(actor(idle).vitals.energy - 0.2));
    expect(actor(seen).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(actor(seen).memory.knowledge).toEqual(actor(idle).memory.knowledge);
    expect(actor(seen).extensionState[STATE]).toBeUndefined();
    const e = one(seen, 'exertion-inspection');
    expect((e.data.visual as V7Data).animate).toBe(false);
    expect(e.description).toMatch(
      /^Inspection without exertion \(0\.2 energy\): .*Stepping: allowed now, at most 1\.6 energy\. Limbs: not now \(a moderate capacity rule: missing .*\)\. A dated report, not clearance/,
    );
    expect(e.data).toMatchObject({
      actor: 'wren',
      actionId: `wren:${id}:${String(seen.tick)}`,
      mode: 'inspect',
      revision: REVISION,
      tick: seen.tick,
      dated: seen.tick,
      paidEnergy: 0.2,
      reward: 'none',
      energy: 39.2,
      rules: {
        operation: REVISION,
        conversion: 'controlled-exertion@1',
        bodyUpdate: 'foundation-forest@1',
        capacity: 'foundation-v7@1 navigate',
      },
    });
    const movements = e.data.movements as Record<string, V7Data>;
    expect(movements.stepping).toMatchObject({
      available: true,
      limit: 1.6,
      clearance: 0.3,
      permissibleNow: 1.6,
      heatAtMost: r8(1.6 * HEAT),
      failedChecks: [],
      allowedNow: true,
      missing: null,
    });
    expect(movements.limbs).toMatchObject({
      available: false,
      limit: null,
      clearance: 0.15,
      permissibleNow: 0,
      heatAtMost: 0,
      allowedNow: false,
      missing: MISSING_LIMBS,
    });
    // It keeps 15: refused free when 0.2 would breach it.
    const low = wren139();
    actor(low).vitals.energy = 15.1;
    refused(low, act('inspect'), /inspection needs 0\.2 energy above the 15/);
  });

  it("gives Wren's round-139 body one moderate stepping round at 1.6 energy, measured against the same round at rest, ended at its boundary", () => {
    const w = wren139();
    const r = step(w, { wren: trial(1.6) }),
      idle = step(w).world;
    const done = ok(r);
    expect(types(done)).toEqual([
      'exertion-start',
      'exertion-measurement',
      'exertion-stop',
    ]);
    const a = actor(done),
      rest = actor(idle);
    expect(a.position).toEqual(WREN_PLACE);
    expect(a.vitals.energy).toBe(r8(rest.vitals.energy - 1.6));
    expect(a.vitals.energy).toBe(37.8);
    expect(a.vitals.satiety).toBe(rest.vitals.satiety);
    expect(a.vitals.health).toBe(rest.vitals.health);
    const heat = r8(1.6 * HEAT);
    expect(heat).toBe(0.18666667);
    expect(a.vitals.temperature).toBe(r8(rest.vitals.temperature + heat));
    const m = measurement(done);
    const net = r8(a.vitals.temperature - ROUND139.temperature);
    expect(m).toMatchObject({
      pre: PRE,
      atRest: rest.vitals.temperature,
      restChange: r8(rest.vitals.temperature - ROUND139.temperature),
      post: {
        body: a.vitals.temperature,
        health: 100,
        energy: 37.8,
        satiety: a.vitals.satiety,
      },
      debit: 1.6,
      heat,
      heatPerEnergy: r8(HEAT),
      capped: false,
      versusRest: heat,
      netChange: net,
      healthChange: 0,
      tolerance: 0.001,
      result: net > 0.001 ? 'actual warming' : 'reduced cooling',
    });
    expect(m.rounding).toMatch(/rounded down to 0\.01 energy/);
    const start = one(done, 'exertion-start'),
      measured = one(done, 'exertion-measurement'),
      end = one(done, 'exertion-stop');
    for (const e of [start, measured, end])
      expect(e.data).toMatchObject({
        operation: id,
        revision: REVISION,
        actor: 'wren',
        actionId: `wren:${id}:${String(done.tick)}`,
        mode: 'trial',
        movement: 'stepping',
        tick: done.tick,
        position: WREN_PLACE,
      });
    // Movement shows only for the committed round; the class is reported apart from it.
    expect((start.data.visual as V7Data).animate).toBe(true);
    expect((measured.data.visual as V7Data).animate).toBe(false);
    expect((end.data.visual as V7Data).animate).toBe(false);
    expect(start.data).toMatchObject({ debit: 1.6, permissible: 1.6 });
    expect(end.data).toMatchObject({
      cause: 'round end',
      dangers: [],
      result: m.result,
    });
    expect(a.extensionState[STATE]).toMatchObject({
      status: 'ended',
      debit: 1.6,
      stopReason: 'the one effort round ended at its boundary',
    });
    // No automatic continuation: the next round adds no effort, event or heat.
    const after = step(done).world,
      control = v7Clone(done);
    unmark(control);
    expect(types(after)).toEqual([]);
    expect(actor(after).vitals).toEqual(actor(step(control).world).vitals);
    // Ivo's reported place is not clearance: the check is fresh, and he is 0.99 m away.
    expect(v7Distance(actor(w, 'ivo').position, WREN_PLACE)).toBeCloseTo(
      0.99,
      2,
    );
  });

  it('classifies actual warming, reduced cooling, unchanged and cooling with the 0.001 tolerance', () => {
    const w = wren139();
    const idle = step(w).world;
    const cooling = r8(ROUND139.temperature - actor(idle).vitals.temperature);
    expect(cooling).toBeGreaterThan(0.01);
    expect(cooling).toBeLessThan(1.6 * HEAT - 0.002);
    // The full capacity outweighs this round's cooling.
    expect(measurement(ok(step(w, { wren: trial(1.6) }))).result).toBe(
      'actual warming',
    );
    // 0.01 energy adds 0.00116667: less cooling than at rest.
    const small = measurement(ok(step(w, { wren: trial(0.01) })));
    expect(small).toMatchObject({
      debit: 0.01,
      heat: 0.00116667,
      result: 'reduced cooling',
    });
    // The 0.01 step nearest the cooling leaves the body unchanged within 0.001.
    const even = Math.round((cooling / HEAT) * 100) / 100;
    const flat = measurement(ok(step(w, { wren: trial(even) })));
    expect(Math.abs(Number(flat.netChange))).toBeLessThanOrEqual(0.001);
    expect(flat.result).toBe('unchanged');
    // Heat within the tolerance (a record of 0.005 energy, below any trial's 0.01) is cooling.
    const tiny = wren139();
    actor(tiny).extensionState[STATE] = {
      operation: id,
      actionId: 'wren:manual',
      actor: 'wren',
      mode: 'trial',
      movement: 'stepping',
      status: 'active',
      tick: tiny.tick + 1,
      position: { ...WREN_PLACE },
      debit: 0.005,
      pre: { ...PRE },
      atRest: null,
      heat: null,
      capped: false,
      heatTick: null,
      stopReason: null,
    };
    expect(measurement(step(tiny).world)).toMatchObject({
      heat: r8(0.005 * HEAT),
      result: 'cooling',
    });
  });

  it('rounds the selected debit down to 0.01 energy and states the rounding', () => {
    const done = ok(step(wren139(), { wren: trial(1.237) }));
    const m = measurement(done);
    expect(m).toMatchObject({ debit: 1.23, heat: r8(1.23 * HEAT) });
    expect(one(done, 'exertion-start').data).toMatchObject({
      requested: 1.237,
      debit: 1.23,
    });
    expect(actor(done).vitals.energy).toBe(r8(ROUND139.energy - 1.23));
    refused(wren139(), trial(0.004), /a positive debit of at least 0\.01/);
  });

  it('refuses before payment on the body, the reserve, the capacity, the limb-only rule and the free room, and rejects bad arguments', () => {
    const at = (vitals: Partial<typeof ROUND139>) => {
      const w = wren139();
      Object.assign(actor(w).vitals, vitals);
      return w;
    };
    refused(at({ health: 19.9 }), trial(1), /health at least 20 \(now 19\.9\)/);
    refused(
      at({ temperature: 6.99 }),
      trial(1),
      /body at least 7 and below 34 \(now 6\.99\)/,
    );
    refused(at({ temperature: 34 }), trial(1), /body at least 7 and below 34/);
    refused(at({ satiety: 0 }), trial(1), /satiety above 0/);
    // 15 must stay after the debit.
    refused(
      at({ energy: 16 }),
      trial(1.6),
      /selected 1\.6 energy at most the permissible 1/,
    );
    refused(at({ energy: 15 }), trial(1), /a permissible debit: none/);
    // At most the verified capacity, even under the reviewed bound of 3.
    const over = refused(
      wren139(),
      trial(3),
      /selected 3 energy at most the permissible 1\.6/,
    );
    expect(over.data).toMatchObject({ requested: 3, permissible: 1.6 });
    // Limb-only movement has no moderate rule: unavailable, never inferred from the conversion.
    const limbs = refused(
      wren139(),
      trial(1, { movement: 'limbs' }),
      /a moderate capacity rule: missing a moderate limb-only effort rule/,
    );
    expect(limbs.data.failedChecks).toEqual([
      `a moderate capacity rule: missing ${MISSING_LIMBS}`,
    ]);
    // Another body inside the 0.3 m stepping envelope, checked fresh.
    const crowded = wren139();
    place(crowded, { x: 33.5, y: 29.1 }, 'ivo');
    refused(crowded, trial(1), /clearance: Ivo is within 0\.3 m of your body/);
    // A wall within 0.3 m.
    refused(
      place(wren139(), BY_WALL),
      trial(1),
      /clearance: a wall, solid object or water lies within 0\.3 m/,
    );
    invalid(wren139(), trial(3.5), /energy/);
    invalid(wren139(), trial(1, { duration: 2 }), /duration/);
    invalid(wren139(), act('trial', { energy: 1 }), /movement/);
    invalid(wren139(), act('continue'), /mode/);
  });

  it('stops free, refunds nothing and never resumes', () => {
    const w = wren139();
    const r = step(w, { wren: act('stop') }),
      idle = step(w).world;
    const stopped = ok(r);
    expect(types(stopped)).toEqual(['exertion-stop']);
    expect(actor(stopped).vitals).toEqual(actor(idle).vitals);
    expect(one(stopped, 'exertion-stop').data).toMatchObject({
      mode: 'stop',
      cause: 'stop',
      paidEnergy: 0,
    });
    const done = ok(step(w, { wren: trial(1) }));
    const later = ok(step(done, { wren: act('stop') }));
    expect(actor(later).vitals.energy).toBe(
      actor(step(done).world).vitals.energy,
    );
    expect(actor(later).extensionState[STATE]).toMatchObject({
      status: 'ended',
    });
  });

  it('awards nothing, shows no excluded word, and changes nothing where the revision is not installed', () => {
    const seen: V7Event[] = [];
    let w = wren139();
    let idle = wren139();
    for (const a of [
      act('inspect'),
      trial(1.6),
      act('stop'),
      trial(1, { movement: 'limbs' }),
      trial(0.5),
    ]) {
      w = ok(step(w, { wren: a }));
      idle = step(idle).world;
      seen.push(...w.events);
    }
    for (const e of seen.filter((e) => e.actor === 'wren'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
        'finding-accepted',
      ]).not.toContain(e.type);
    expect(seen.some((e) => e.data.qualified === true)).toBe(false);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
    expect(actor(w).experience?.pleasure).toBe(
      actor(idle).experience?.pleasure,
    );
    expect(Object.keys(actor(w).extensionState)).not.toContain(
      'open:practice:body:bounded-exertion:moderate-in-place:1',
    );
    const text = JSON.stringify([
      ...seen.filter((e) => MINE.has(e.type)),
      actor(w).extensionState[STATE],
    ]);
    for (const t of EVENTS) expect(text).toContain(t);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
    // The controlled-exertion@1 hook is untouched by this one: its own records stay empty.
    expect(collectiveJobs(w, GENTLE)).toEqual([]);
    // A committed record heats nothing where the revision is absent.
    const marked = ok(step(wren139(), { wren: trial(1) }));
    Object.assign(actor(marked).extensionState[STATE] as V7Data, {
      status: 'active',
      tick: marked.tick + 1,
      heatTick: null,
    });
    const off = v7Clone(marked);
    off.revisions = off.revisions.filter((r) => r !== REVISION);
    const plain = v7Clone(off);
    unmark(plain);
    const x = step(off).world,
      y = step(plain).world;
    expect(types(x)).toEqual([]);
    expect(actor(x).vitals).toEqual(actor(y).vitals);
  });
});
