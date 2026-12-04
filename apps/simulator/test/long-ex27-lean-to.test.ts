import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  forestClimate,
  showcaseCold,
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
  V7Object,
  V7Package,
  V7Point,
  V7Stack,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'assemble-weather-shelter';
const REVISION = `${id}@1`;
const KIND = 'weather-lean-to';
const PREFIX = 'weather-lean-to-';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 143 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-2/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  'd4bee21129d066dee2593b9e479fb60e1d4685ea8d33515cf690a5f13aa34ea4';
/** Real sources and standing trees of the ex27 world, and spots from which they are reached. */
const BRANCHES = 'forest-branch-1';
const PILE = 'canopy-45';
const BARK = 'forest-bark-0';
const PINE = 'forest-resin-0';
const OAK = 'forest-oak-1';
const AT_BRANCHES = { x: 28.6, y: 26.9 };
const AT_PILE = { x: 36.4, y: 31.5 };
const AT_BARK = { x: 31.2, y: 23.95 };
/** The stand beside the high end for orientation 0 (support centre + (0.42, 0.6)). */
const AT_PINE = { x: 34.62, y: 29.9 };
const AT_OAK = { x: 31.62, y: 4.9 };

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const leanPackage = (): V7Package => {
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
const actor = (w: V7World, who = 'ivo'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'ivo') => {
  actor(w, who).position = { ...p };
  return w;
};
const shelter = (w: V7World): V7Object => {
  const o = w.objects.find((o) => o.kind === KIND);
  if (!o) throw new Error('Missing shelter.');
  return o;
};
/** This package's events in the round. */
const mine = (w: V7World, who = 'ivo'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'ivo') => mine(w, who).map((e) => e.type);
const of = (w: V7World, type: string) =>
  w.events.filter((e) => e.type === type);
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const ok = (r: Round, who = 'ivo') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const going = (r: Round, who = 'ivo') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(false);
  return r.world;
};
/** A study round: the first starts the study, later rounds continue it. */
const studied = (r: Round) => {
  expect(r.outcomes.ivo?.success, r.outcomes.ivo?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
/** Every tenth of a resource that is Ivo's (carried or reserved) or built into a shelter. */
function tenths(w: V7World, resource: string, who = 'ivo') {
  const own = w.stacks
    .filter((s) => s.owner === who && s.resource === resource)
    .reduce((n, s) => n + Math.round(s.quantity * 10), 0);
  const built = w.objects
    .filter((o) => o.kind === KIND)
    .flatMap((o) => [
      ...((o.data.members ?? []) as V7Data[]),
      ...((o.data.panels ?? []) as V7Data[]).flatMap(
        (p) => (p.lots ?? []) as V7Data[],
      ),
    ])
    .filter((p) => p.resource === resource)
    .reduce((n, p) => n + Math.round(Number(p.quantity) * 10), 0);
  return own + built;
}
const ground = (w: V7World, resource: string) =>
  w.stacks.filter((s) => s.owner === null && s.resource === resource);
const installed = () => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  g = v7Clone(v7Install(g, continuousRegistry(g), 'prepare-food-portions@1'));
  return v7Clone(v7Install(g, continuousRegistry(g), REVISION));
};
/** Ivo gathers 9 fallen-branch units, 1 more from a pile and 8 bark by the real gather action,
 * studies 3 rounds, and stands beside the pine rested (energy 40 restored after real work). */
function gathered() {
  let w = installed();
  const gather = (target: string, quantity: number): V7Action => ({
    interface: 'gather',
    args: { target, quantity },
  });
  w = ok(step(place(w, AT_BRANCHES), { ivo: gather(BRANCHES, 9) }));
  actor(w).vitals.energy = 40;
  w = ok(step(place(w, AT_PILE), { ivo: gather(PILE, 1) }));
  actor(w).vitals.energy = 40;
  w = ok(step(place(w, AT_BARK), { ivo: gather(BARK, 8) }));
  actor(w).vitals.energy = 40;
  const own = (origin: string) => {
    const s = w.stacks.find((s) => s.owner === 'ivo' && s.origin === origin);
    if (!s) throw new Error(`Missing gathered ${origin}.`);
    return s.id;
  };
  return { w, branch: own(BRANCHES), spare: own(PILE), bark: own(BARK) };
}
const BASE = (() => {
  const f = gathered();
  let w = f.w;
  for (let i = 0; i < 3; i++) w = studied(step(w, { ivo: LEARN }));
  expect(actor(w).mastered).toContain(id);
  actor(w).vitals.energy = 40;
  return { ...f, w: place(w, AT_PINE) };
})();
const fresh = () => v7Clone(BASE.w);
const materials = (ribs = 8, bark = 5.2) => [
  { target: BASE.branch, quantity: 1, part: 'ridge' },
  { target: BASE.branch, quantity: ribs, part: 'rib' },
  { target: BASE.bark, quantity: bark, part: 'cover' },
];
const assemble = (args: V7Data = {}) =>
  act('assemble', {
    support: PINE,
    orientation: 0,
    materials: materials(),
    ...args,
  });
/** The 12 rounds of assembly; returns the world with a tested, complete shelter. */
function built(w = fresh(), action = assemble()) {
  w = going(step(w, { ivo: action }));
  for (let i = 0; i < 10; i++) w = going(step(w, { ivo: action }));
  return ok(step(w, { ivo: action }));
}
const BUILT = built();
const inside = () => {
  const w = ok(
    step(v7Clone(BUILT), { ivo: act('enter', { shelter: shelter(BUILT).id }) }),
  );
  expect(shelter(w).data.occupants).toEqual(['ivo']);
  return w;
};
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'ivo') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(actor(r.world, who).position).toEqual(actor(idle, who).position);
  expect(collectiveJobs(r.world, id)).toEqual(collectiveJobs(idle, id));
}
const measured = (w: V7World) => of(w, `${PREFIX}exposure-measured`)[0];

describe('assembling a simple weather shelter in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 3, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = leanPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[1]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 2),
    ).toEqual([V7_PACKAGES.find((p) => p.id === 'prepare-food-portions'), pkg]);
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
    expect(pkg.events?.every((e) => e.startsWith(PREFIX))).toBe(true);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      learning: 3,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      dependencies: { abilities: [], resources: [], knowledge: [] },
      references: {
        support: 'optional-exact-visible',
        shelter: 'optional-exact-visible',
        materials: 'owned',
      },
      practiceEvidence: `${PREFIX}test-passed`,
      execution: { duration: null, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'support',
      'orientation',
      'shelter',
      'materials',
      'processId',
    ]);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'inspect',
      'assemble',
      'test',
      'repair',
      'enter',
      'exit',
      'dismantle',
      'resume',
      'cancel',
    ]);
    expect(ability.costs).toContain('12 rounds, 23 energy');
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
    expect(Object.keys(map)).toHaveLength(143);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope can install it.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
    expect(() => v7Install(other, continuousRegistry(), REVISION)).toThrow(
      /not approved/,
    );
    // Installing changes no person, object, item, process or state.
    const before = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
    expect(v7Signature(g.actors)).toBe(v7Signature(before.actors));
    expect(v7Signature(g.objects)).toBe(v7Signature(before.objects));
    expect(v7Signature(g.stacks)).toBe(v7Signature(before.stacks));
    expect(v7Signature(g.state)).toBe(v7Signature(before.state));
    expect(g.processes).toEqual(before.processes);
  });

  it('takes three study rounds without study energy and refuses before mastery at no cost', () => {
    const { w: w0 } = gathered();
    refused(place(w0, AT_PINE), assemble(), /not mastered/);
    let w = w0;
    const idle = step(step(step(w0).world).world).world;
    const remaining: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      w = studied(step(w, { ivo: LEARN }));
      remaining.push(
        w.events.find((e) => e.actor === 'ivo' && e.type === 'learning')?.data
          .remaining ?? 'mastered',
      );
      expect(actor(w).mastered.includes(id)).toBe(i === 2);
    }
    expect(remaining).toEqual([2, 1, 'mastered']);
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
  });

  it('refuses before any cost without suitable own materials, a standing tree in reach or energy', () => {
    const w = fresh();
    refused(
      w,
      act('assemble', { support: PINE, orientation: 0 }),
      /ridge: 0 of 1 .*rib: 0 of 8 .*cover: 5\.2 more bark/,
    );
    // Too few ribs, bark named as a member and branches named as cover.
    refused(w, assemble({ materials: materials(7) }), /rib: 7 of 8/);
    refused(
      w,
      assemble({ materials: materials(8, 5.1) }),
      /cover: 0\.1 more bark/,
    );
    refused(
      w,
      assemble({
        materials: [
          { target: BASE.bark, quantity: 1, part: 'ridge' },
          { target: BASE.branch, quantity: 8, part: 'rib' },
          { target: BASE.branch, quantity: 1, part: 'cover' },
        ],
      }),
      /bark has no represented member length.*branch has no represented overlapped coverage/,
    );
    refused(
      w,
      assemble({ materials: materials(9) }),
      /holds 9, less than named/,
    );
    // Supports: a pile of fallen branches, a tree out of reach, a tree out of sight.
    refused(w, assemble({ support: PILE }), /not a standing tree/);
    refused(
      place(v7Clone(w), { x: 36.6, y: 29.9 }),
      assemble(),
      /within reach of the support/,
    );
    refused(w, assemble({ support: OAK }), /absent-or-inaccessible/);
    const tired = v7Clone(w);
    actor(tired).vitals.energy = 0.5;
    refused(tired, assemble(), /fit check needs 1 energy/);
    // Nothing to work on yet.
    refused(w, act('resume'), /No unfinished shelter work/);
    refused(w, act('cancel'), /No unfinished shelter work/);
    refused(
      w,
      act('enter', { shelter: 'nothing' }),
      /absent-or-inaccessible|weather lean-to in view/,
    );
  });

  it('a paid fit check that finds the floor taken spends 1 energy and reserves nothing', () => {
    const w0 = place(fresh(), { x: 35.6, y: 29.3 }, 'wren');
    const r = step(w0, { ivo: assemble() }),
      idle = step(w0).world;
    const w = ok(r);
    expect(types(w)).toEqual([`${PREFIX}inspected`]);
    expect(mine(w)[0]?.data).toMatchObject({
      suitable: false,
      problems: ['a person is on the floor'],
      needs: { ridge: 1, ribs: 8, barkUnits: 5.2 },
    });
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 1,
      8,
    );
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects.filter((o) => o.kind === KIND)).toEqual([]);
    expect(collectiveJobs(w, id)).toEqual([]);
    // The record is a personal unverified finding.
    const record = Object.values(actor(w).memory.knowledge ?? {}).find(
      (k) => k.subject === 'weather-lean-to',
    );
    expect(record?.verified).toBe(false);
  });

  it('assembles in 12 paid rounds and 23 energy, moving the exact inputs into one shelter and conserving them', () => {
    let w = fresh();
    const energy = actor(w).vitals.energy;
    expect([tenths(w, 'branch'), tenths(w, 'bark')]).toEqual([100, 80]);
    const r1 = step(w, { ivo: assemble() });
    w = going(r1);
    expect(types(w)).toEqual([`${PREFIX}inspected`, `${PREFIX}started`]);
    expect(actor(w).vitals.energy).toBeCloseTo(energy - 1, 8);
    const reserved = w.stacks.filter((s) => s.reservedFor);
    expect(reserved).toHaveLength(10);
    expect(reserved.every((s) => s.owner === 'ivo')).toBe(true);
    expect(
      reserved.filter((s) => s.resource === 'branch').map((s) => s.quantity),
    ).toEqual(Array(9).fill(1));
    expect(reserved.find((s) => s.resource === 'bark')?.quantity).toBe(5.2);
    const o0 = shelter(w);
    expect(o0.data).toMatchObject({
      status: 'planned',
      owner: 'ivo',
      support: PINE,
      supportRevision: 'foundation-forest@1',
      orientation: 0,
      entrance: 'A',
    });
    expect(o0.spatial).toMatchObject({ x: 35.63651514, y: 29.3, angle: 0 });
    expect(job(w)?.sources).toHaveLength(10);
    const stages: string[] = [];
    for (let i = 0; i < 10; i++) {
      const before = actor(w).vitals.energy;
      w = going(step(w, { ivo: assemble() }));
      expect(actor(w).vitals.energy).toBeCloseTo(before - 2, 8);
      expect(types(w)).toEqual([`${PREFIX}installed`]);
      const stage = shelter(w).data.stage;
      stages.push(typeof stage === 'string' ? stage : '');
      expect(shelter(w).data.status).toBe('in-progress');
      expect([tenths(w, 'branch'), tenths(w, 'bark')]).toEqual([100, 80]);
    }
    expect(stages).toEqual([
      'ridge',
      'high-ribs',
      'middle-ribs',
      'low-ribs',
      'foot-cover',
      'lower-cover',
      'cover-A-1',
      'cover-B-1',
      'cover-A-0',
      'cover-B-0',
    ]);
    w = ok(step(w, { ivo: assemble() }));
    expect(types(w)).toEqual([`${PREFIX}test-passed`]);
    expect(actor(w).vitals.energy).toBeCloseTo(energy - 23, 8);
    expect(job(w)).toMatchObject({
      status: 'completed',
      paidEnergy: 23,
      completedWork: 11,
    });
    const o = shelter(w);
    expect(o.data.status).toBe('complete');
    expect(o.data.structure).toMatchObject({
      test: 'load',
      result: 'passed',
      broken: [],
      supportPresent: true,
    });
    expect(Number((o.data.structure as V7Data).movement)).toBeGreaterThan(0);
    expect(o.data.view).toMatchObject({
      status: 'complete',
      structure: 'passed',
      weather: 'unverified',
      work: { completed: 12, required: 12, fraction: 1 },
      floor: { length: 1.83303028, width: 1 },
      ridge: { forkHeight: 0.8 },
    });
    // Exactly the inputs: 9 branch units and 52 bark tenths, with their origins.
    const members = o.data.members as V7Data[];
    expect(members).toHaveLength(9);
    expect(
      members.every((m) => m.origin === BRANCHES && m.quantity === 1),
    ).toBe(true);
    const panels = o.data.panels as V7Data[];
    expect(panels.map((p) => p.need)).toEqual([9, 7, 6, 4, 9, 7, 6, 4]);
    expect(
      panels
        .flatMap((p) => p.lots as V7Data[])
        .reduce((n, l) => n + Math.round(Number(l.quantity) * 10), 0),
    ).toBe(52);
    expect([tenths(w, 'branch'), tenths(w, 'bark')]).toEqual([100, 80]);
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    expect(
      w.stacks
        .filter((s) => s.owner === 'ivo' && s.resource !== 'berry')
        .map((s) => [s.origin, s.quantity]),
    ).toEqual([
      [PILE, 1],
      [BARK, 2.8],
    ]);
  });

  it('admits one occupant by an explicit entry through the open high end and lets them leave', () => {
    const o = shelter(BUILT);
    // An unfinished shelter admits nobody.
    const unfinished = going(step(fresh(), { ivo: assemble() }));
    refused(
      unfinished,
      act('enter', { shelter: shelter(unfinished).id }),
      /Work on this shelter is still open/,
    );
    // From too far away, or not by the high end.
    refused(
      place(v7Clone(BUILT), { x: 35.6, y: 30.6 }),
      act('enter', { shelter: o.id }),
      /Stand beside the high end/,
    );
    const start = { ...actor(BUILT).position };
    const r = step(v7Clone(BUILT), { ivo: act('enter', { shelter: o.id }) }),
      idle = step(v7Clone(BUILT)).world;
    let w = ok(r);
    // Physiology follows the action: the first covered round is measured at once.
    expect(types(w)).toEqual([
      `${PREFIX}entered`,
      `${PREFIX}exposure-measured`,
    ]);
    expect(actor(w).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.5,
      8,
    );
    const lie = (shelter(w).data.view as V7Data).entrance as V7Data;
    expect(actor(w).position).toEqual(lie.lie);
    expect(v7Distance(start, actor(w).position)).toBeLessThanOrEqual(0.8);
    expect(shelter(w).data.occupants).toEqual(['ivo']);
    expect((shelter(w).data.view as V7Data).occupied).toBe(true);
    // One person only: Wren is refused while Ivo is inside.
    place(w, AT_PINE, 'wren');
    refused(w, act('enter', { shelter: o.id }), /not mastered/, 'wren');
    actor(w, 'wren').mastered.push(id);
    refused(w, act('enter', { shelter: o.id }), /floor is taken/, 'wren');
    place(w, { x: 37, y: 33 }, 'wren');
    // Staying inside keeps the occupancy; exit takes the body out by the same end.
    w = step(w).world;
    expect(shelter(w).data.occupants).toEqual(['ivo']);
    const before = { ...actor(w).position };
    w = ok(step(w, { ivo: act('exit') }));
    expect(types(w)).toEqual([`${PREFIX}exited`]);
    expect(actor(w).position).toEqual(AT_PINE);
    expect(v7Distance(before, actor(w).position)).toBeLessThanOrEqual(0.8);
    expect(shelter(w).data.occupants).toEqual([]);
    refused(w, act('exit'), /not inside/);
    // Walking off the floor by other means ends occupancy too.
    let walk = inside();
    walk = step(walk, {
      ivo: { interface: 'navigate', args: { target: PILE, x: 36.4, y: 31.6 } },
    }).world;
    expect(shelter(walk).data.occupants).toEqual([]);
    expect(of(walk, `${PREFIX}exited`)[0]?.data).toMatchObject({
      cause: 'moved',
    });
  });

  it('measures the protection against the same-round open update, without cancelling the cold, also in the cold area', () => {
    const check = (sheltered: V7World) => {
      // The same body at the same place and round with the shelter removed.
      const open = v7Clone(sheltered);
      open.objects = open.objects.filter((o) => o.kind !== KIND);
      const before = actor(sheltered).vitals.temperature;
      const a = step(sheltered).world,
        b = step(open).world;
      const m = measured(a);
      expect(m?.actor).toBe('ivo');
      expect(measured(b)).toBeUndefined();
      const data = m?.data ?? {};
      // Air temperature is unchanged; only the rain and wind chill on the body is cut.
      const at = actor(a).position;
      expect(forestClimate(a, at).temperature).toBe(
        forestClimate(b, at).temperature,
      );
      expect(data.ambient).toBe(forestClimate(a, at).temperature);
      expect(data.withheld).toBeNull();
      expect(data.rainShield).toBe(0.8);
      expect(data.windShield).toBe(0.5);
      expect(Number(data.avoidedChill)).toBeLessThan(Number(data.outdoorChill));
      const t1 = actor(a).vitals.temperature,
        t2 = actor(b).vitals.temperature;
      expect(data.unshelteredBody).toBe(t2);
      expect(data.shelteredBody).toBe(t1);
      expect(t1).toBeGreaterThan(t2);
      expect(t1 - t2).toBeCloseTo(Number(data.avoidedCooling), 6);
      // The body still cools: the shelter reduces cooling but does not cancel it.
      expect(t1).toBeLessThan(before);
      expect(t1 - t2).toBeLessThan(before - t2);
      return {
        avoided: t1 - t2,
        cooling: before - t2,
        ambient: Number(data.ambient),
      };
    };
    const forest = check(inside());
    // In the cold area: the same assembly against the oak, inside the local cold.
    let w = place(fresh(), AT_OAK);
    w = built(w, assemble({ support: OAK }));
    const o = shelter(w);
    expect(o.data.status).toBe('complete');
    expect(showcaseCold(w, o.spatial)).toBeGreaterThan(5);
    w = ok(step(w, { ivo: act('enter', { shelter: o.id }) }));
    const cold = check(w);
    expect(cold.ambient).toBeLessThan(forest.ambient - 5);
    expect(cold.avoided).toBeGreaterThan(0);
    expect(cold.avoided).toBeLessThan(cold.cooling);
    // Several rounds inside stay colder than the air would allow without cold: no heat source.
    let stay = w;
    for (let i = 0; i < 5; i++) stay = step(stay).world;
    expect(of(stay, `${PREFIX}exposure-measured`)).toHaveLength(1);
    expect(actor(stay).vitals.temperature).toBeLessThan(
      actor(w).vitals.temperature,
    );
  });

  it('inspects a site or a shelter for 1 energy and repairs cover and members with exact inputs, repeating the tests', () => {
    // Site inspection without materials reports the needs and reserves nothing.
    let w = fresh();
    const site = ok(
      step(w, { ivo: act('inspect', { support: PINE, orientation: 0 }) }),
    );
    expect(types(site)).toEqual([`${PREFIX}inspected`]);
    expect(mine(site)[0]?.data).toMatchObject({
      suitable: false,
      stand: AT_PINE,
      interior: { needed: 0.64 },
      needs: { ridge: 1, ribs: 8, barkUnits: 5.2 },
    });
    expect(actor(site).vitals.energy).toBeCloseTo(
      actor(step(w).world).vitals.energy - 1,
      8,
    );
    expect(site.stacks).toEqual(step(w).world.stacks);
    // A sound shelter: inspection finds no defect, and repair has nothing to do.
    w = v7Clone(BUILT);
    const o = shelter(w);
    const seen = ok(step(w, { ivo: act('inspect', { shelter: o.id }) }));
    expect(mine(seen)[0]?.data).toMatchObject({
      status: 'complete',
      defects: [],
    });
    refused(w, act('repair', { shelter: o.id }), /Nothing to repair/);
    // Worn cover with gaps: patching panel A-0 takes 1 round and 2 energy and 0.9 bark.
    const panel = (x: V7World, pid: string) =>
      (shelter(x).data.panels as V7Data[]).find((p) => p.id === pid) ?? {};
    panel(w, 'A-0').condition = 0.6;
    const oldLots = (panel(w, 'A-0').lots as V7Data[]).map((l) => l.quantity);
    expect(oldLots).toEqual([0.9]);
    const insp = ok(step(w, { ivo: act('inspect', { shelter: o.id }) }));
    expect(mine(insp)[0]?.data.defects).toEqual([
      { part: 'A-0', condition: 0.6, cover: 0.8 },
    ]);
    refused(w, act('repair', { shelter: o.id }), /cover: 0\.9 more bark/);
    const patch = act('repair', {
      shelter: o.id,
      materials: [{ target: BASE.bark, quantity: 0.9, part: 'cover' }],
    });
    const idle = step(w).world;
    let p = ok(step(w, { ivo: patch }));
    expect(types(p)).toEqual([`${PREFIX}started`, `${PREFIX}repaired`]);
    expect(actor(p).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 2,
      8,
    );
    // New cover at full condition, worn by this round's weather only.
    expect(Number(panel(p, 'A-0').condition)).toBeGreaterThan(0.99);
    expect((shelter(p).data.view as V7Data).gaps).toEqual([]);
    expect(shelter(p).data.status).toBe('complete');
    expect((shelter(p).data.view as V7Data).weather).toBe('unverified');
    const removed = ground(p, 'bark');
    expect(removed.map((s) => s.quantity)).toEqual([0.9]);
    expect(removed[0]?.processing?.weatherLeanToPart).toMatchObject({
      shelter: o.id,
      part: 'cover',
      slot: 'A-0',
      condition: 0.6,
    });
    expect(tenths(p, 'bark') + 9).toBe(80);
    // A worn rib: 2 rounds at 2 energy with the spare branch, then a new load test.
    const ribs = shelter(p).data.members as V7Data[];
    const rib = ribs.find((m) => m.slot === 'rib-A-5');
    if (!rib) throw new Error('Missing rib.');
    rib.condition = 0.6;
    const mend = act('repair', {
      shelter: o.id,
      materials: [{ target: BASE.spare, quantity: 1, part: 'rib' }],
    });
    const e0 = actor(p).vitals.energy;
    p = going(step(p, { ivo: mend }));
    p = ok(step(p, { ivo: mend }));
    expect(actor(p).vitals.energy).toBeCloseTo(e0 - 4, 8);
    expect(shelter(p).data.status).toBe('untested');
    expect(
      (shelter(p).data.members as V7Data[]).find((m) => m.slot === 'rib-A-5'),
    ).toMatchObject({ origin: PILE, condition: 1 });
    expect(
      ground(p, 'branch').map((s) => s.processing?.weatherLeanToPart),
    ).toMatchObject([{ part: 'rib', slot: 'rib-A-5', condition: 0.6 }]);
    refused(
      p,
      act('enter', { shelter: o.id }),
      /untested; only a tested complete shelter/,
    );
    // The load test with one own bark unit as test load: it holds and the load is kept.
    const e1 = actor(p).vitals.energy;
    p = ok(
      step(p, {
        ivo: act('test', {
          shelter: o.id,
          materials: [{ target: BASE.bark, quantity: 1, part: 'load' }],
        }),
      }),
    );
    expect(types(p)).toEqual([`${PREFIX}test-passed`]);
    expect(actor(p).vitals.energy).toBeCloseTo(e1 - 2, 8);
    expect(shelter(p).data.structure).toMatchObject({
      load: 0.3,
      result: 'passed',
    });
    expect(shelter(p).data.status).toBe('complete');
    // The test load is taken back: still carried, nothing dropped.
    expect(p.stacks.find((s) => s.id === BASE.bark)).toMatchObject({
      owner: 'ivo',
      quantity: 1.9,
    });
    expect((shelter(p).data.structure as V7Data).dropped).toEqual([]);
  });

  it('reads rain above and below the roof per interval: passed, failed through gaps, inconclusive without rain', () => {
    let w = v7Clone(BUILT);
    const o = shelter(w);
    for (let i = 0; i < 3; i++) w = step(w).world;
    let t = ok(step(w, { ivo: act('test', { shelter: o.id }) }));
    expect(types(t)).toEqual([`${PREFIX}test-passed`]);
    const reading = mine(t)[0]?.data ?? {};
    expect(reading).toMatchObject({
      test: 'weather',
      result: 'passed',
      rainBeneath: 0,
      leakShare: 0,
    });
    expect(Number(reading.rainAbove)).toBeGreaterThan(0.005);
    expect((shelter(t).data.view as V7Data).weather).toBe('passed');
    expect(actor(t).vitals.energy).toBeCloseTo(
      actor(step(w).world).vitals.energy - 1,
      8,
    );
    // No rain measured in the interval: unverified, not passed.
    shelter(t).data.interval = {
      since: t.tick,
      above: 0,
      beneath: 0,
      runoff: 0,
      rounds: 0,
    };
    const none = ok(step(t, { ivo: act('test', { shelter: o.id }) }));
    expect(types(none)).toEqual([`${PREFIX}test-inconclusive`]);
    expect(mine(none)[0]?.data).toMatchObject({ result: 'inconclusive' });
    // Worn cover leaks: more than a fifth of the rain reaches the floor.
    for (const p of shelter(t).data.panels as V7Data[]) p.condition = 0.55;
    t = step(t).world;
    expect(of(t, `${PREFIX}leaking`)).toHaveLength(1);
    const water = shelter(t).data.water as V7Data;
    expect(Number(water.above)).toBeCloseTo(
      Number(water.beneath) + Number(water.runoff) + Number(water.absorbed),
      7,
    );
    for (let i = 0; i < 2; i++) t = step(t).world;
    const leak = ok(step(t, { ivo: act('test', { shelter: o.id }) }));
    expect(types(leak)).toEqual([`${PREFIX}test-failed`]);
    expect(Number(mine(leak)[0]?.data.leakShare)).toBeGreaterThan(0.2);
  });

  it('wears the cover by the weather law, displaces loose cover to the ground and collapses a broken ridge', () => {
    let w = v7Clone(BUILT);
    const o = shelter(w);
    const before = (o.data.panels as V7Data[]).map((p) => Number(p.condition));
    const climate = forestClimate(
      { ...w, tick: w.tick + 1, time: w.time + 1 },
      o.spatial,
    );
    w = step(w).world;
    const after = (shelter(w).data.panels as V7Data[]).map((p) =>
      Number(p.condition),
    );
    const wear =
      0.0005 + 0.002 * (climate.rain ?? 0) + 0.002 * (climate.wind ?? 0);
    for (const [i, c] of after.entries())
      expect(c).toBeCloseTo((before[i] ?? 0) - wear, 6);
    // A panel below 0.5 is displaced: its bark lies on the ground, recoverable.
    const panel = (shelter(w).data.panels as V7Data[]).find(
      (p) => p.id === 'B-3',
    );
    if (!panel) throw new Error('Missing panel.');
    panel.condition = 0.5005;
    w = step(w).world;
    expect(of(w, `${PREFIX}cover-displaced`)).toHaveLength(1);
    const loose = ground(w, 'bark');
    expect(loose.map((s) => s.quantity)).toEqual([0.4]);
    expect(loose[0]?.position).toEqual(AT_PINE);
    expect((shelter(w).data.view as V7Data).gaps).toEqual(['B-3']);
    expect(tenths(w, 'bark') + 4).toBe(80);
    // A ridge too weak for its load breaks in the load test: the frame collapses, the
    // fragment stays and the test load falls beside the high end.
    const s = shelter(w);
    const ridge = (s.data.members as V7Data[]).find((m) => m.slot === 'ridge');
    if (!ridge) throw new Error('Missing ridge.');
    ridge.condition = 0.03;
    s.data.status = 'untested';
    const r = ok(
      step(w, {
        ivo: act('test', {
          shelter: s.id,
          materials: [{ target: BASE.bark, quantity: 1, part: 'load' }],
        }),
      }),
    );
    expect(types(r)).toEqual([`${PREFIX}test-failed`]);
    expect(of(r, `${PREFIX}collapsed`)).toHaveLength(1);
    expect(shelter(r).data.status).toBe('collapsed');
    expect((shelter(r).data.structure as V7Data).broken).toEqual(['ridge']);
    expect(
      (shelter(r).data.members as V7Data[]).find((m) => m.slot === 'ridge'),
    ).toMatchObject({ broken: true, condition: 0, quantity: 1 });
    expect(
      ground(r, 'bark')
        .map((s) => s.quantity)
        .sort(),
    ).toEqual([0.4, 1]);
    expect(tenths(r, 'bark') + 14).toBe(80);
    refused(r, act('enter', { shelter: s.id }), /collapsed/);
    // Repair replaces the broken ridge (2 rounds) and re-covers the displaced panel (1 round);
    // the frame then needs its load test again before anyone may enter.
    const fix = act('repair', {
      shelter: s.id,
      materials: [
        { target: BASE.spare, quantity: 1, part: 'ridge' },
        { target: BASE.bark, quantity: 0.4, part: 'cover' },
      ],
    });
    let m = going(step(r, { ivo: fix }));
    expect(job(m)).toMatchObject({ mode: 'repair', initialWork: 3 });
    m = going(step(m, { ivo: fix }));
    m = ok(step(m, { ivo: fix }));
    expect(types(m)).toEqual([`${PREFIX}repaired`]);
    expect(shelter(m).data.status).toBe('untested');
    expect(
      ground(m, 'branch').map((x) => x.processing?.weatherLeanToPart),
    ).toMatchObject([{ part: 'ridge', broken: true, condition: 0 }]);
    m = ok(step(m, { ivo: act('test', { shelter: s.id }) }));
    expect(types(m)).toEqual([`${PREFIX}test-passed`]);
    expect(shelter(m).data.status).toBe('complete');
    expect(tenths(m, 'branch') + 10).toBe(100);
  });

  it('dismantles in 4 rounds at 1 energy, returning every surviving part once beside the high end', () => {
    let w = v7Clone(BUILT);
    const o = shelter(w);
    refused(
      inside(),
      act('dismantle', { shelter: o.id }),
      /A person is on the floor/,
    );
    place(w, { x: 34.62, y: 28.7 }, 'wren');
    actor(w, 'wren').mastered.push(id);
    refused(
      w,
      act('dismantle', { shelter: o.id }),
      /Only the person who built/,
      'wren',
    );
    place(w, { x: 37, y: 33 }, 'wren');
    const e0 = actor(w).vitals.energy;
    for (let i = 0; i < 3; i++) {
      w = going(step(w, { ivo: act('dismantle', { shelter: o.id }) }));
      expect(types(w)).toEqual([`${PREFIX}removed`]);
    }
    w = ok(step(w, { ivo: act('dismantle', { shelter: o.id }) }));
    expect(types(w)).toEqual([`${PREFIX}dismantled`]);
    expect(actor(w).vitals.energy).toBeCloseTo(e0 - 4, 8);
    expect(w.objects.filter((o) => o.kind === KIND)).toEqual([]);
    const branches = ground(w, 'branch'),
      bark = ground(w, 'bark');
    expect(branches.reduce((n, s) => n + s.quantity, 0)).toBe(9);
    expect(bark.reduce((n, s) => n + Math.round(s.quantity * 10), 0)).toBe(52);
    for (const s of [...branches, ...bark]) {
      expect(s.position).toEqual(AT_PINE);
      expect(s.processing?.weatherLeanToPart).toMatchObject({ shelter: o.id });
    }
    expect(new Set([...branches, ...bark].map((s) => s.id)).size).toBe(
      branches.length + bark.length,
    );
    expect(branches.every((s) => s.origin === BRANCHES)).toBe(true);
    refused(
      w,
      act('dismantle', { shelter: o.id }),
      /weather lean-to in view|absent-or-inaccessible/,
    );
    // A recovered branch is picked up again as an ordinary sound member.
    const take = ok(
      step(w, {
        ivo: {
          interface: 'pickup',
          args: { target: branches[0]?.id ?? '', quantity: 1 },
        },
      }),
    );
    expect(
      take.stacks.find(
        (s) => s.owner === 'ivo' && s.resource === 'branch' && s.processing,
      ),
    ).toBeDefined();
  });

  it('pauses on another action, moving away or too little energy, and resumes after rechecking', () => {
    let w = going(step(fresh(), { ivo: assemble() }));
    w = going(step(w, { ivo: assemble() }));
    const reserved = w.stacks.filter((s) => s.reservedFor).map((s) => s.id);
    // Another action: the work pauses at the end of the round, keeping progress and inputs.
    w = step(w).world;
    expect(types(w)).toEqual([`${PREFIX}paused`]);
    expect(mine(w)[0]?.interface).toBe(id);
    expect(job(w)).toMatchObject({
      status: 'paused',
      completedWork: 1,
      paidEnergy: 3,
    });
    expect(
      w.stacks
        .filter((s) => s.reservedFor)
        .map((s) => s.id)
        .sort(),
    ).toEqual(reserved.filter((x) => w.stacks.some((s) => s.id === x)).sort());
    w = step(w).world;
    expect(mine(w)).toEqual([]);
    // Away from the site, resume is refused at no cost.
    const away = place(v7Clone(w), { x: 33, y: 31.5 });
    refused(away, act('resume'), /beyond reach/);
    // Too little energy for the next round: refused at no cost, never negative.
    const tired = v7Clone(w);
    actor(tired).vitals.energy = 1.5;
    refused(tired, act('resume'), /needs 2/);
    // Resume pays the next round, and the bound resume continues round by round.
    const e = actor(w).vitals.energy;
    w = going(step(w, { ivo: act('resume') }));
    expect(types(w)).toEqual([`${PREFIX}resumed`, `${PREFIX}installed`]);
    expect(actor(w).vitals.energy).toBeCloseTo(e - 2, 8);
    expect(job(w)).toMatchObject({ status: 'active', completedWork: 2 });
    w = going(step(w, { ivo: act('resume') }));
    expect(job(w)?.completedWork).toBe(3);
    // A continuing round with too little energy pauses without spending.
    actor(w).vitals.energy = 1;
    w = ok(step(w, { ivo: act('resume') }));
    expect(types(w)).toEqual([`${PREFIX}paused`]);
    expect(actor(w).vitals.energy).toBe(1);
    expect(job(w)?.completedWork).toBe(3);
  });

  it('cancels by returning unbuilt inputs once and leaving built parts until dismantled', () => {
    let w = going(step(fresh(), { ivo: assemble() }));
    for (let i = 0; i < 3; i++) w = going(step(w, { ivo: assemble() }));
    w = step(w).world;
    const idle = step(w).world;
    w = ok(step(w, { ivo: act('cancel') }));
    expect(types(w)).toEqual([`${PREFIX}cancelled`]);
    expect(mine(w)[0]?.data).toMatchObject({
      cause: 'cancel',
      status: 'stopped',
    });
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    const o = shelter(w);
    expect(o.data.status).toBe('unfinished');
    expect((o.data.members as V7Data[]).map((m) => m.slot)).toEqual([
      'ridge',
      'rib-A-0',
      'rib-B-0',
      'rib-A-5',
      'rib-B-5',
      'rib-A-10',
      'rib-B-10',
    ]);
    expect([tenths(w, 'branch'), tenths(w, 'bark')]).toEqual([100, 80]);
    expect(
      w.stacks
        .filter((s) => s.owner === 'ivo' && s.origin === BRANCHES)
        .reduce((n, s) => n + s.quantity, 0),
    ).toBe(2);
    refused(w, act('cancel'), /No unfinished shelter work/);
    refused(w, act('enter', { shelter: o.id }), /unfinished/);
    // Only dismantling recovers the built parts.
    for (let i = 0; i < 3; i++)
      w = going(step(w, { ivo: act('dismantle', { shelter: o.id }) }));
    w = ok(step(w, { ivo: act('dismantle', { shelter: o.id }) }));
    expect(ground(w, 'branch').reduce((n, s) => n + s.quantity, 0)).toBe(7);
  });

  it('at death leaves unbuilt inputs where the person died, once, keeps the built parts and ends occupancy', () => {
    let w = going(step(fresh(), { ivo: assemble() }));
    w = going(step(w, { ivo: assemble() }));
    const reserved = w.stacks.filter((s) => s.reservedFor).map((s) => s.id);
    const where = { ...actor(w).position };
    actor(w).vitals.health = 0.01;
    actor(w).vitals.satiety = 0;
    w = step(w).world;
    expect(of(w, 'died').map((e) => e.actor)).toEqual(['ivo']);
    const ended = mine(w).find((e) => e.type === `${PREFIX}cancelled`);
    expect(ended?.data).toMatchObject({ cause: 'death', status: 'stopped' });
    expect(job(w)?.status).toBe('stopped');
    expect(w.stacks.some((s) => s.reservedFor)).toBe(false);
    for (const sid of reserved.filter((x) => w.stacks.some((s) => s.id === x)))
      expect(w.stacks.find((s) => s.id === sid)).toMatchObject({
        owner: null,
        position: where,
      });
    expect(shelter(w).data.status).toBe('unfinished');
    expect((shelter(w).data.members as V7Data[]).map((m) => m.slot)).toEqual([
      'ridge',
    ]);
    // Death inside ends the occupancy; the shelter stays as it is.
    let d = inside();
    actor(d).vitals.health = 0.01;
    actor(d).vitals.satiety = 0;
    d = step(d).world;
    expect(of(d, 'died').map((e) => e.actor)).toEqual(['ivo']);
    expect(shelter(d).data.occupants).toEqual([]);
    expect(shelter(d).data.status).toBe('complete');
    expect(of(d, `${PREFIX}exited`)[0]?.data).toMatchObject({ cause: 'death' });
  });

  it('awards nothing: no satisfaction, milestone or confirmed information, and no excluded word anywhere it shows', () => {
    const seen: V7Event[] = [];
    let w = fresh();
    let idle = fresh();
    for (let i = 0; i < 12; i++) {
      w = step(w, { ivo: assemble() }).world;
      idle = step(idle).world;
      seen.push(...w.events);
    }
    const o = shelter(w);
    for (const a of [
      act('enter', { shelter: o.id }),
      WAIT,
      act('test', { shelter: o.id }),
      act('exit'),
      act('inspect', { shelter: o.id }),
    ]) {
      w = step(w, { ivo: a }).world;
      idle = step(idle).world;
      seen.push(...w.events);
    }
    for (const e of seen.filter((e) => e.actor === 'ivo'))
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
    // Every event, record, object and work summary the person can see.
    let text = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith(PREFIX) || e.interface === id),
      actor(w).memory.knowledge,
      actor(w).extensionState,
      w.objects.filter((o) => o.kind === KIND),
    ]);
    let p = going(step(fresh(), { ivo: assemble() }));
    p = step(p).world;
    text += JSON.stringify(mine(p));
    p = ok(step(p, { ivo: act('cancel') }));
    text += JSON.stringify(mine(p));
    expect(text).toContain(`${PREFIX}paused`);
    expect(text).toContain(`${PREFIX}cancelled`);
    expect(text).toContain(`${PREFIX}exposure-measured`);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('changes nothing where the revision is not installed: the exposure chain stays the same', () => {
    const w = inside();
    const without = v7Clone(w);
    without.revisions = without.revisions.filter((r) => r !== REVISION);
    const plain = v7Clone(without);
    plain.objects = plain.objects.filter((o) => o.kind !== KIND);
    const a = step(without).world,
      b = step(plain).world;
    expect(measured(a)).toBeUndefined();
    expect(actor(a).vitals.temperature).toBe(actor(b).vitals.temperature);
    // The ex26 world (another scope) has no such package at all.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(other.revisions).not.toContain(REVISION);
    const s: V7Stack[] = other.stacks;
    expect(s.some((x) => x.processing?.weatherLeanToPart)).toBe(false);
  });
});
