import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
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
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'assess-friction-ignition';
const REVISION = `${id}@1`;
const PREFIX = 'friction-assessment-';
const REPORTS = `long:${id}:reports`;
const STATE = `long:work:${id}`;
const KNOWLEDGE = `${id}:report`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 150 packages registered before this change (computed by a
 * scratch check before this change). */
const EXISTING_DIGEST =
  '6ddf29f72b4d36e811519d43300aae50b6b2b5ab42fb0e4d912767d0119eed58';
const EARLIER = [
  'prepare-food-portions@1',
  'assemble-weather-shelter@1',
  'controlled-exertion@1',
  'separate-accessible-bark@1',
  'place-thermal-insulation@1',
  'tend-small-warming-fire@1',
  'passive-thermal-contact@1',
  'percussion-fire-start@1',
];
/** Edda's archived round-87 place inside cave-1 and vitals. */
const CAVE = { x: 35.1, y: 7.4 };
const ROUND87 = {
  health: 97.47,
  satiety: 48.6,
  energy: 37.51,
  temperature: 5.96755835,
};
/** Real sources and spots in reach of each (as in the ex27 percussion test). */
const STONE1 = 'forest-stone-1';
const AT_STONE1 = { x: 37.2, y: 4.9 };
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const BRANCH = 'forest-branch-2';
const AT_BRANCH = { x: 39.2, y: 10.6 };
const SAND = 'forest-sand-2';
const AT_SAND = { x: 23.6, y: 9.3 };
/** Open ground east of cave-1 and a spot more than 2 m from it for the others. */
const STAND = { x: 40.6, y: 3.1 };
const SITE = { x: 40, y: 2.5 };
const AWAY = { x: 38.9, y: 6.91 };

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const assessPackage = (): V7Package => {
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
const mine = (w: V7World, who = 'edda'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'edda') => mine(w, who).map((e) => e.type);
const one = (w: V7World, type: string, who = 'edda'): V7Event => {
  const e = mine(w, who).find((e) => e.type === `${PREFIX}${type}`);
  if (!e) throw new Error(`Missing ${type} of ${who}.`);
  return e;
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
const energy = (w: V7World, who = 'edda') => actor(w, who).vitals.energy;
const jobs = (w: V7World) => collectiveJobs(w, id);
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (e: V7Event) => e.data.report as V7Data;
const list = (v: unknown) => (v as string[]).join(' | ');
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Agent-visible text of this package's events in a world. */
const visibleText = (w: V7World) =>
  JSON.stringify(
    w.events
      .filter((e) => e.type.startsWith(PREFIX))
      .map((e) => [e.type, e.description, e.data]),
  );
/** A refused attempt spends nothing, makes no report and leaves the world as an idle round
 * would, apart from its own refused event. */
function refused(w: V7World, action: V7Action, reason: RegExp) {
  const r = step(w, { edda: action }),
    idle = step(w).world;
  expect(r.outcomes.edda?.reason).toMatch(reason);
  expect(r.outcomes.edda?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([...types(idle), `${PREFIX}refused`]);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(jobs(r.world)).toEqual(jobs(idle));
  return r.world;
}

/** Edda studies this operation (2 rounds). */
const STUDIED = (() => {
  let w = installed();
  for (let i = 0; i < 2; i++) {
    const r = step(w, { edda: LEARN });
    expect(r.outcomes.edda?.success).toBe(true);
    w = r.world;
  }
  expect(actor(w).mastered).toContain(id);
  return w;
})();
/** Edda as at round 87: inside cave-1, empty inventory, cold, with a dated sighting of the grass. */
const EDDA = (() => {
  const w = place(v7Clone(STUDIED), CAVE);
  Object.assign(actor(w).vitals, ROUND87);
  w.stacks = w.stacks.filter((s) => s.owner !== 'edda');
  actor(w).memory.objects = w.objects
    .filter((o) => o.id === GRASS)
    .map((o) => ({ object: v7Clone(o), seenAt: 0 }));
  return w;
})();
const edda = () => v7Clone(EDDA);
const ASSESSED = ok(step(edda(), { edda: act('assess') }));
/** Edda gathers a stone, dry grass, branches and sand with the existing gather, then stands
 * outdoors, warm and rested, with the others away. */
const STOCKED = (() => {
  let w = v7Clone(STUDIED);
  for (const [p, target, quantity] of [
    [AT_STONE1, STONE1, 1],
    [AT_GRASS, GRASS, 1],
    [AT_BRANCH, BRANCH, 1],
    [AT_SAND, SAND, 2],
  ] as const)
    w = ok(
      step(place(w, p), {
        edda: { interface: 'gather', args: { target, quantity } },
      }),
    );
  Object.assign(actor(w).vitals, { energy: 40, temperature: 22 });
  place(w, AWAY, 'rook');
  place(w, { x: 44, y: 6 }, 'tarn');
  return place(w, STAND);
})();
const stocked = () => v7Clone(STOCKED);
const ownedOf = (w: V7World, resource: string) => {
  const s = w.stacks.find((s) => s.owner === 'edda' && s.resource === resource);
  if (!s) throw new Error(`Edda owns no ${resource}.`);
  return s.id;
};
/** An open action of this operation left by a round cut short, paid or not. */
function openJob(w: V7World, paid: boolean) {
  const j = {
    id: 'manual-test-open',
    owner: 'edda',
    ability: id,
    mode: 'assess',
    status: 'active',
    initialWork: 1,
    completedWork: paid ? 1 : 0,
    remainingWork: paid ? 0 : 1,
    paidEnergy: paid ? 0.2 : 0,
    escrow: [],
    sources: [],
    ...actor(w).position,
    target: null,
    outputs: [],
    lastPaid: paid ? w.tick - 1 : -1,
  };
  w.state[`collective:work:${j.id}`] = j;
  actor(w).extensionState[`collective:work:${id}`] = j.id;
  return j.id;
}

describe('assessing friction-ignition feasibility in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = assessPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[8]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 9),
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
      'base:request:1/request',
      'base:navigate:1/navigate',
      'base:gather:1/gather',
      'foundation-forest@1',
      'forest.gather',
      'tend-small-warming-fire@1',
      'percussion-fire-start@1',
      'controlled-exertion@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'warmingSiteProblems',
      'warmingUnsuitable',
      'forestResolveReference',
      'EXERTION.cold',
      'workPay',
      'openRemember',
      'forestEvent',
      'v7Visible',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.reuse?.description).toMatch(
      /friction-heating-trial@1, local-fire@1\) with declared generic constants; none is installed here and none is offered/,
    );
    expect(pkg.events).toEqual([
      `${PREFIX}started`,
      `${PREFIX}completed`,
      `${PREFIX}refused`,
      `${PREFIX}cancelled`,
    ]);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      learning: 2,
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
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'reassess',
      'cancel',
    ]);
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
      ...EARLIER,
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
    expect(Object.keys(map)).toHaveLength(150);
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

  it('takes two study rounds at no extra energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { edda: act('assess') });
    expect(early.outcomes.edda?.success).toBe(false);
    expect(early.outcomes.edda?.reason).toMatch(/master/i);
    expect(energy(early.world)).toBe(energy(step(g).world));
    const first = step(g, { edda: LEARN });
    expect(first.outcomes.edda?.success).toBe(true);
    expect(actor(first.world).mastered).not.toContain(id);
    expect(energy(first.world)).toBe(energy(step(g).world));
    const second = step(first.world, { edda: LEARN });
    expect(second.outcomes.edda?.success).toBe(true);
    expect(actor(second.world).mastered).toContain(id);
    expect(energy(second.world)).toBe(energy(step(first.world).world));
  });

  it('assesses Edda in the cave for one round and 0.2 energy below body 7: unresolved, evidence apart from unknowns, every missing requirement listed', () => {
    const w0 = edda(),
      idle = step(w0).world,
      w = ASSESSED;
    expect(w.tick).toBe(w0.tick + 1);
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    // Ordinary cold continues during the round: the body is the same as an idle round's.
    expect(actor(w).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(actor(w).vitals.health).toBe(actor(idle).vitals.health);
    expect(actor(w).vitals.temperature).toBeLessThan(7);
    expect(actor(w).position).toEqual(CAVE);
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    const e = one(w, 'completed'),
      r = report(e);
    expect(e.interface).toBe(id);
    expect(e.data).toMatchObject({ status: 'unresolved', energy: 0.2 });
    expect(r).toMatchObject({
      actor: 'edda',
      mode: 'assess',
      observedAt: w0.tick + 1,
      status: 'unresolved',
      newInformation: true,
      repeats: null,
      paid: { energy: 0.2, rounds: 1, completion: 'completed' },
      measurements: [],
      requirements: {
        availability: 'missing',
        moisture: 'unknown',
        combustibility: 'unknown',
        dimensions: 'unknown',
        geometry: 'unknown',
        frictionThermal: 'unknown',
        hotParticles: 'unknown',
        ember: 'unknown',
        tinder: 'missing',
        spindleHearth: 'missing',
        outdoorBed: 'missing',
        suppression: 'missing',
        body: 'blocked',
      },
    });
    const missing = list(r.missing),
      unknown = list(r.unknown),
      evidence = list(r.evidence);
    expect(missing).toMatch(/your inventory is empty/);
    expect(missing).toMatch(
      new RegExp(
        `verified current stock and tinder suitability of ${GRASS}, seen at round 0`,
      ),
    );
    expect(missing).toMatch(/no owned spindle or hearth material/);
    expect(missing).toMatch(/their properties are not established/);
    expect(missing).toMatch(/no prepared outdoor bed of your own/);
    expect(missing).toMatch(/2\.01 kg of sand or clay for smothering/);
    expect(missing).toMatch(
      /a body of 7 or more for any physical trial or preparation: yours is 5\.968/,
    );
    expect(missing).toMatch(/no friction preparation or trial operation/);
    // Unknown properties are unknown, never failures or favourable defaults.
    for (const p of [
      /friction coefficient, thermal conductivity and heat capacity: not represented/,
      /hot wear dust/,
      /smouldering ember/,
      /piece length and thickness/,
      /takes an ember from friction dust/,
    ])
      expect(unknown).toMatch(p);
    expect(evidence).toMatch(
      /inside cave-1: not an outdoor site; its insulation is not a fire source/,
    );
    expect(evidence).toMatch(/your body 5\.968/);
    // Evidence and unknowns never share an entry.
    for (const x of r.evidence as string[])
      expect(r.unknown as string[]).not.toContain(x);
    expect(r.sources).toEqual([
      {
        id: GRASS,
        kind: 'remembered',
        revision: 'foundation-forest@1; seen 0',
      },
    ]);
    // Stored on the person: the dated report, the action record and the remembered summary.
    expect(reports(w)).toEqual([r]);
    expect(actor(w).extensionState[STATE]).toMatchObject({
      actionId: e.data.actionId,
      status: 'completed',
      paidEnergy: 0.2,
    });
    expect(actor(w).memory.knowledge?.[KNOWLEDGE]).toMatchObject({
      verified: false,
      tick: w0.tick + 1,
      value: { status: 'unresolved', sources: [GRASS] },
    });
    expect(jobs(w).map((j) => [j.status, j.paidEnergy])).toEqual([
      ['completed', 0.2],
    ]);
  });

  it('keeps a remembered sighting dated: it is never current availability, and naming it unseen is refused', () => {
    const r = report(one(ASSESSED, 'completed'));
    expect(list(r.unknown)).toMatch(
      new RegExp(
        `${GRASS} \\(dry-grass\\) seen at round 0 \\(${String(EDDA.tick + 1)} rounds ago\\) at \\(36\\.2, 14\\.3\\): its current stock and tinder suitability unverified; a dated lead, not current availability`,
      ),
    );
    expect(list(r.evidence)).not.toMatch(new RegExp(GRASS));
    const started = one(ASSESSED, 'started');
    expect(started.data.visual).toMatchObject({
      targets: [GRASS],
      evidenceAge: { newest: EDDA.tick + 1, oldest: EDDA.tick + 1 },
    });
    // The grass is out of sight from the cave: naming it is refused before any cost.
    refused(
      edda(),
      act('assess', { source: GRASS }),
      /not a source or item you see now/,
    );
  });

  it('refuses before any cost: collapsed, low energy, invalid or unseen references, a repeated first assessment and an unknown mode', () => {
    const weak = edda();
    actor(weak).vitals.health = 19.9;
    refused(weak, act('assess'), /health 19\.9 is below 20/);
    const poor = edda();
    actor(poor).vitals.energy = 10.1;
    refused(
      poor,
      act('assess'),
      /below 10\.2: an assessment costs 0\.2 and keeps 10/,
    );
    refused(
      edda(),
      act('assess', { item: 'item-none' }),
      /not one of your own unreserved items/,
    );
    refused(
      edda(),
      act('assess', { source: 'forest-stone-1' }),
      /not a source or item you see now/,
    );
    refused(
      edda(),
      act('assess', { record: 'no-such-record' }),
      /not a record in your own memory/,
    );
    refused(
      edda(),
      act('assess', { x: SITE.x, y: SITE.y }),
      /is not in your sight/,
    );
    refused(edda(), act('assess', { x: 36 }), /both x and y/);
    refused(edda(), act('reassess'), /no report to reassess: assess first/);
    refused(
      v7Clone(ASSESSED),
      act('assess'),
      /you already hold report .* reassess makes a new paid observation/,
    );
    // An undeclared mode fails the declared choices before the handler, at no cost.
    const bad = step(edda(), { edda: act('ignite') });
    expect(bad.outcomes.edda?.success).toBe(false);
    expect(bad.outcomes.edda?.reason).toMatch(/outside the declared choices/);
    expect(energy(bad.world)).toBe(energy(step(edda()).world));
    // A dead body: the handler refuses at no cost (the kernel gives the dead no turn).
    const dead = edda(),
      a = actor(dead);
    a.vitals.health = 0;
    const handler = assessPackage().handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const before = energy(dead);
    handler({
      world: dead,
      actor: a,
      action: act('assess'),
      work: { remaining: 1, spend: () => undefined },
      emit: () => undefined,
    });
    expect(energy(dead)).toBe(before);
    expect(types(dead)).toEqual([`${PREFIX}refused`]);
    expect(one(dead, 'refused').data.reason).toBe('you are not alive');
    expect(reports(dead)).toEqual([]);
    expect(jobs(dead)).toEqual([]);
  });

  it('reassesses as a new paid observation; unchanged evidence adds no information', () => {
    const w0 = v7Clone(ASSESSED),
      idle = step(w0).world;
    const w = ok(step(w0, { edda: act('reassess') }));
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    const first = report(one(ASSESSED, 'completed')),
      e = mine(w)
        .filter((x) => x.type === `${PREFIX}completed`)
        .at(-1);
    if (!e) throw new Error('Missing reassessment.');
    expect(report(e)).toMatchObject({
      mode: 'reassess',
      observedAt: w0.tick + 1,
      status: 'unresolved',
      repeats: first.report,
      newInformation: false,
    });
    expect(e.description).toMatch(
      /evidence unchanged since report .*, no new information/,
    );
    // No knowledge is rewritten and no trial record is emitted for a repeat.
    expect(actor(w).memory.knowledge).toEqual(actor(idle).memory.knowledge);
    expect(w.events.some((x) => x.type === 'trial-result')).toBe(false);
    expect(reports(w)).toHaveLength(2);
    // Changed evidence (an owned item) is new information.
    const changed = v7Clone(ASSESSED);
    changed.stacks.push({
      id: 'item-test-branch',
      resource: 'branch',
      quantity: 1,
      quantityTenths: 10,
      position: { ...CAVE },
      owner: 'edda',
      origin: 'test-branch',
    });
    const c = ok(step(changed, { edda: act('reassess') }));
    expect(report(one(c, 'completed'))).toMatchObject({
      newInformation: true,
      repeats: null,
    });
    expect(actor(c).memory.knowledge?.[KNOWLEDGE]?.tick).toBe(changed.tick + 1);
  });

  it('reports owned items, a named site and a measurement record outdoors as evidence, and a noncombustible named item as infeasible under the stated conditions', () => {
    let w = stocked();
    // A real measurement record obtained earlier with probe observe.
    w = ok(
      step(place(w, AT_GRASS), {
        edda: {
          interface: 'probe',
          args: { target: GRASS, mode: 'observe', intensity: 0 },
        },
      }),
    );
    const key = `${GRASS}:observed-state`;
    expect(actor(w).memory.knowledge?.[key]).toBeDefined();
    const recorded = actor(w).memory.knowledge?.[key]?.tick;
    place(w, STAND);
    Object.assign(actor(w).vitals, { energy: 40, temperature: 22 });
    w = ok(step(w, { edda: act('assess', { record: key, ...SITE }) }));
    const r = report(one(w, 'completed'));
    expect(r.status).toBe('unresolved');
    const evidence = list(r.evidence);
    expect(evidence).toMatch(/\(dry-grass, owned\): quantity 1 now/);
    expect(evidence).toMatch(
      /\(dry-grass\): water share 0\.4 .* fuel value 4, 0\.1 kg a unit, hardness 0, flexibility 5/,
    );
    expect(evidence).toMatch(
      /\(branch\) is owned piece wood; its friction properties are unknown/,
    );
    expect(evidence).toMatch(
      /\(dry-grass\) is fine tinder by the bed rule of tend-small-warming-fire/,
    );
    expect(evidence).toMatch(/2\.8 kg of sand or clay for smothering/);
    expect(evidence).toMatch(
      /site \(40, 2\.5\) passes the bed site checks now; nothing is prepared there/,
    );
    expect(evidence).toMatch(
      new RegExp(
        `record ${key} \\(dry-grass, visible state, round ${String(recorded)}`,
      ),
    );
    expect(r.measurements).toEqual([
      expect.objectContaining({
        key,
        tick: recorded,
        method: 'direct observation',
        verified: false,
      }),
    ]);
    expect(r.requirements).toMatchObject({
      tinder: 'unknown',
      suppression: 'evidence',
      body: 'evidence',
      moisture: 'evidence',
      combustibility: 'evidence',
      frictionThermal: 'unknown',
      ember: 'unknown',
      spindleHearth: 'missing',
      outdoorBed: 'missing',
    });
    expect(list(r.missing)).not.toMatch(
      /body of 7|inventory is empty|no owned tinder/,
    );
    // Named stone only: its represented fuel value is 0, so its dust can form no ember.
    const s = stocked();
    const stone = ownedOf(s, 'stone');
    const x = ok(step(s, { edda: act('assess', { item: stone }) }));
    const sr = report(one(x, 'completed'));
    expect(sr.status).toBe('verified-infeasible-under-stated-conditions');
    expect(list(sr.evidence)).toMatch(
      /stone: represented fuel value 0, so no ember of their dust can form/,
    );
    // Never verified feasible: friction, thermal and ember properties stay unknown.
    for (const g of [w, x])
      expect(mine(g).some((e) => e.data.status === 'verified-feasible')).toBe(
        false,
      );
  });

  it('cancels an open unpaid assessment free, completes an interrupted paid one without charging again, and ends one at death', () => {
    refused(edda(), act('cancel'), /no open assessment of yours to cancel/);
    // Cancellation before execution: free, nothing reserved or returned.
    const w0 = edda(),
      j = openJob(w0, false),
      idle = step(w0).world;
    refused(
      v7Clone(w0),
      act('assess'),
      /is open and unpaid: cancel it first \(free\)/,
    );
    const w = ok(step(w0, { edda: act('cancel') }));
    expect(energy(w)).toBe(energy(idle));
    expect(jobs(w).find((x) => x.id === j)?.status).toBe('stopped');
    expect(one(w, 'cancelled').data).toMatchObject({
      actionId: j,
      status: 'cancelled',
      cause: 'cancel',
      paidEnergy: 0,
    });
    expect(one(w, 'cancelled').description).toMatch(
      /Nothing was spent; nothing was reserved, so nothing is returned/,
    );
    // Interrupted after payment: the next request completes it, never charging again.
    const p0 = edda(),
      pj = openJob(p0, true),
      pidle = step(p0).world;
    const p = ok(step(p0, { edda: act('assess') }));
    expect(energy(p)).toBe(energy(pidle));
    expect(types(p)).toEqual([`${PREFIX}completed`]);
    expect(report(one(p, 'completed'))).toMatchObject({
      report: pj,
      paid: {
        energy: 0.2,
        completion: 'completed after interruption, not charged again',
      },
    });
    expect(jobs(p).find((x) => x.id === pj)).toMatchObject({
      status: 'completed',
      paidEnergy: 0.2,
    });
    // A completed paid report is kept when a later open action is cancelled: no refund.
    const kept = v7Clone(ASSESSED);
    openJob(kept, true);
    const k = ok(step(kept, { edda: act('cancel') }));
    expect(one(k, 'cancelled').description).toMatch(
      /0\.2 energy already paid is not refunded/,
    );
    expect(reports(k)).toEqual(reports(ASSESSED));
    // Death ends an open assessment once; earlier reports stay.
    const dying = v7Clone(ASSESSED),
      dj = openJob(dying, false);
    Object.assign(actor(dying).vitals, { health: 0.01, temperature: 2 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    expect(jobs(d).find((x) => x.id === dj)?.status).toBe('stopped');
    expect(one(d, 'cancelled').data).toMatchObject({
      actionId: dj,
      cause: 'death',
    });
    expect(reports(d)).toEqual(reports(ASSESSED));
  });

  it('emits the four events with their metadata, no reward or confirmation event, no fire visuals and no excluded word', () => {
    const refusedWorld = refused(edda(), act('reassess'), /no report/);
    const cancelled = (() => {
      const w = edda();
      openJob(w, false);
      return ok(step(w, { edda: act('cancel') }));
    })();
    const reassessed = ok(step(v7Clone(ASSESSED), { edda: act('reassess') }));
    const events = [
      one(ASSESSED, 'started'),
      one(ASSESSED, 'completed'),
      one(refusedWorld, 'refused'),
      one(cancelled, 'cancelled'),
    ];
    for (const e of events) {
      expect(e.actor).toBe('edda');
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'edda',
        round: e.tick,
        reward: 'none',
        visual: {
          component: 'assessment',
          method: 'friction',
          phase: 'evidence-review',
        },
      });
      expect(e.data).toHaveProperty('actionId');
      expect(e.data).toHaveProperty('evidenceRefs');
      expect(e.data).toHaveProperty('status');
      expect(e.data.visual).toHaveProperty('targets');
      expect(e.data.visual).toHaveProperty('evidenceAge');
      expect(e.data.visual).toHaveProperty('missing');
      expect(JSON.stringify(e.data.visual)).not.toMatch(
        /spark|smoke|\bember|glow|flame|warm/i,
      );
    }
    expect(one(ASSESSED, 'completed').data.visual).toMatchObject({
      missing: {
        inventory: true,
        tinder: true,
        spindleHearth: true,
        outdoorBed: true,
        suppression: true,
        bodyCold: true,
        remembered: true,
        frictionModel: true,
      },
    });
    expect(one(refusedWorld, 'refused').data).toMatchObject({
      actionId: null,
      status: 'refused',
    });
    for (const g of [ASSESSED, refusedWorld, cancelled, reassessed]) {
      const own = g.events.filter((e) => e.actor === 'edda');
      for (const type of [
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ])
        expect(own.some((e) => e.type === type)).toBe(false);
      expect(g.objects.some((o) => o.kind.includes('fire'))).toBe(false);
      const shown = visibleText(g);
      expect(shown).not.toMatch(IMPORT_EXCLUDED_WORDS);
      expect(shown).not.toMatch(EXTRA_EXCLUDED);
      expect(shown).not.toMatch(MENTION);
    }
    // Nothing is warmed: the assessed body matches an idle round's.
    expect(actor(ASSESSED).vitals.temperature).toBe(
      actor(step(edda()).world).vitals.temperature,
    );
  });
});
