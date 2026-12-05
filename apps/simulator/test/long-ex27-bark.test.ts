import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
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

const id = 'separate-accessible-bark';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
const RECORD = 'accessibleBark';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 145 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-4/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  '343fe8aaea65c78e56df6e9b7be369979ca448dac570b9947123e6e3cd6b9e2b';
/** Real sources of the ex27 world: a pile of fallen branches, a standing oak, a loose bark
 * source, and spots within interaction reach of each. */
const PILE = 'start-2-branches';
const OAK = 'forest-oak-0';
const LOOSE = 'forest-bark-2';
const AT_PILE = { x: 17.5, y: 20.4 };
const AT_OAK = { x: 21.2, y: 19.3 };
const AT_LOOSE = { x: 13.2, y: 21.3 };
/** The stated fallen-branch model (bark-separation@1): 0.11 bark on a 1.1-mass, 2 m piece at
 * 0.6 mass per m2 (0.3 per 0.5 m2 bark unit). */
const PIECE_BARK = 0.11;
const AREAL = 0.6;
const PIECE_AREA = PIECE_BARK / AREAL;
const TENTH = 0.03;

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const close = (a: number, b: number) => {
  expect(a).toBeCloseTo(b, 6);
};
const barkPackage = (): V7Package => {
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
const actor = (w: V7World, who = 'lin'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'lin') => {
  actor(w, who).position = { ...p };
  return w;
};
const object = (w: V7World, oid: string): V7Object => {
  const o = w.objects.find((o) => o.id === oid);
  if (!o) throw new Error(`Missing ${oid}.`);
  return o;
};
const stock = (w: V7World, oid = PILE) => Number(object(w, oid).data.stock);
/** This package's events in the round. */
const mine = (w: V7World, who = 'lin'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'lin') => mine(w, who).map((e) => e.type);
const of = (w: V7World, type: string) =>
  mine(w).filter((e) => e.type === `${PREFIX}${type}`);
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const ok = (r: Round, who = 'lin') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const going = (r: Round, who = 'lin') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(false);
  return r.world;
};
/** A study round: the first starts the study, later rounds continue it. */
const studied = (r: Round) => {
  expect(r.outcomes.lin?.success, r.outcomes.lin?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const inspect = (source: string) => act('inspect', { source });
const trial = (source = PILE, args: V7Data = {}) =>
  act('trial', { source, ...args });
const collect = (maxArea: number, source = PILE, args: V7Data = {}) =>
  act('collect', { source, maxArea, ...args });
/** Worked pieces: branch items carrying this operation's record. */
const pieces = (w: V7World): V7Stack[] =>
  w.stacks.filter((s) => s.processing?.[RECORD] !== undefined);
const record = (s: V7Stack) => s.processing?.[RECORD] as V7Data;
/** Plain bark items of a person (carried) or on the ground (owner null). */
const bark = (w: V7World, who: string | null = 'lin') =>
  w.stacks
    .filter((s) => s.owner === who && s.resource === 'bark')
    .reduce((n, s) => n + Math.round(s.quantity * 10), 0);
const energy = (w: V7World) => actor(w).vitals.energy;
const installed = () => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of [
    'prepare-food-portions@1',
    'assemble-weather-shelter@1',
    'controlled-exertion@1',
    REVISION,
  ])
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Lin studies two rounds, then stands beside the pile with full energy. */
const STUDIED = (() => {
  let w = installed();
  const first = step(w, { lin: LEARN });
  expect(first.outcomes.lin?.success, first.outcomes.lin?.reason).toBe(true);
  w = first.world;
  expect(actor(w).mastered).not.toContain(id);
  w = studied(step(w, { lin: LEARN }));
  expect(actor(w).mastered).toContain(id);
  return w;
})();
const BASE = (() => {
  const w = v7Clone(STUDIED);
  actor(w).vitals.energy = 40;
  return place(w, AT_PILE);
})();
const fresh = () => v7Clone(BASE);
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'lin') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(actor(r.world, who).memory.knowledge).toEqual(
    actor(idle, who).memory.knowledge,
  );
  expect(collectiveJobs(r.world, id)).toEqual(collectiveJobs(idle, id));
}
/** Every bark tenth the pieces have lost is in products or debris, and nothing more. */
function conserved(w: V7World) {
  for (const s of pieces(w)) {
    const r = record(s);
    expect(Number(r.bark) + Number(r.removed) + Number(r.debris)).toBe(
      Number(r.start),
    );
    expect(Number(r.lifted)).toBeLessThanOrEqual(Number(r.bark));
    expect(s.physical?.unitMass).toBeCloseTo(
      (Number(r.wood) + Number(r.bark)) / 1e6,
      8,
    );
  }
  const removed = pieces(w).reduce((n, s) => n + Number(record(s).removed), 0),
    debris = pieces(w).reduce((n, s) => n + Number(record(s).debris), 0),
    made = collectiveJobs(w, id).reduce((n, j) => n + Number(j.tenths), 0),
    lost = collectiveJobs(w, id).reduce((n, j) => n + Number(j.debris), 0);
  expect(removed).toBe(made * TENTH * 1e6);
  expect(debris).toBe(lost);
  return { removed: removed / 1e6, debris: debris / 1e6, tenths: made };
}

describe('separate accessible bark in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = barkPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[3]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 4),
    ).toEqual([
      V7_PACKAGES.find((p) => p.id === 'prepare-food-portions'),
      V7_PACKAGES.find((p) => p.id === 'assemble-weather-shelter'),
      V7_PACKAGES.find((p) => p.id === 'controlled-exertion'),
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
    for (const used of [
      'fallenBranchBarkModel',
      'barkSubstrate',
      'workPay',
      'v7Spend',
      'openRemember',
      'forestEvent',
      'materialPortion',
      'foodSetQuantity',
      'v7Reach',
    ])
      expect(pkg.reuse?.source).toContain(used);
    expect(pkg.reuse?.experiment).toContain('bark-separation@1');
    expect(pkg.reuse?.experiment).toContain('bark-extraction@1');
    expect(pkg.events?.every((e) => e.startsWith(PREFIX))).toBe(true);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      dependencies: {
        abilities: [],
        resources: ['branch', 'bark'],
        knowledge: [],
      },
      references: { source: 'optional-exact-visible' },
      practiceEvidence: `${PREFIX}completed`,
      execution: { duration: null, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'source',
      'patch',
      'maxArea',
      'processId',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'inspect',
      'trial',
      'collect',
      'resume',
      'cancel',
    ]);
    expect(ability.parameters.properties?.maxArea).toMatchObject({
      type: 'number',
      minimum: 0.01,
      maximum: 3,
    });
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
      'controlled-exertion@1',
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
    expect(Object.keys(map)).toHaveLength(145);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope can install it; the earlier bark packages are not offered here.
    const offered = continuousRegistry(g).packages.map((p) => p.id);
    for (const other of [
      'bark-separation',
      'bark-extraction',
      'inspect-strip-bark',
    ])
      expect(offered).not.toContain(other);
    const ex26 = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(continuousRegistry(ex26).packages.map((p) => p.id)).not.toContain(
      id,
    );
  });

  it('is learned in two study rounds and used only after them', () => {
    let w = place(installed(), AT_PILE);
    // Without study the operation is not available.
    expect(step(w, { lin: inspect(PILE) }).outcomes.lin?.success).toBe(false);
    w = studied(step(w, { lin: LEARN }));
    expect(actor(w).learning).not.toBeNull();
    expect(actor(w).mastered).not.toContain(id);
    w = studied(step(w, { lin: LEARN }));
    expect(actor(w).mastered).toContain(id);
    expect(mine(w)).toEqual([]);
    expect(ok(step(w, { lin: inspect(PILE) }))).toBeDefined();
  });

  it('inspects for 0.2 energy in one round, reporting only visible edges, and may find no usable patch', () => {
    const before = fresh();
    const w = ok(step(before, { lin: inspect(PILE) }));
    close(energy(w), 40 - 0.2);
    expect(stock(w)).toBe(9);
    expect(pieces(w)).toEqual([]);
    const seen = of(w, 'inspected')[0]?.data;
    expect(seen).toMatchObject({
      source: PILE,
      sourceKind: 'pile',
      status: 'hand-separable-edge',
      pieces: 9,
      energy: 0.2,
    });
    const patch = (seen?.patches as V7Data[])[0];
    expect(patch).toMatchObject({
      patch: `${PILE}:edge`,
      pieceLength: 2,
      thickness: 'not represented',
      rotOrCracks: 'none represented',
    });
    close(Number(patch?.barkAreaPerPiece), PIECE_AREA);
    expect(
      actor(w).memory.knowledge?.[`${PILE}:accessible-bark`],
    ).toMatchObject({ verified: false });
    // The standing oak: no represented loose edge, rot, split or layer; a paid look finds none.
    const o = ok(step(place(fresh(), AT_OAK), { lin: inspect(OAK) }));
    close(energy(o), 40 - 0.2);
    expect(of(o, 'inspected')[0]?.data).toMatchObject({
      sourceKind: 'standing',
      status: 'no-hand-separable-edge',
      patches: [],
      visual: { state: 'no-usable-patch', hands: false },
    });
    expect(object(o, OAK)).toEqual(object(fresh(), OAK));
    // Loose bark stock stays gather's.
    const l = ok(step(place(fresh(), AT_LOOSE), { lin: inspect(LOOSE) }));
    expect(of(l, 'inspected')[0]?.data).toMatchObject({
      sourceKind: 'loose-bark',
      status: 'loose-stock',
    });
    expect(of(l, 'inspected')[0]?.data.note).toMatch(/gather/);
  });

  it('trial: one bounded pull of at most 0.05 m2 for up to 1 energy lifts a flap that stays attached', () => {
    const w = ok(step(fresh(), { lin: trial() }));
    close(energy(w), 39);
    expect(stock(w)).toBe(8);
    const [p] = pieces(w);
    if (!p) throw new Error('Missing piece.');
    expect(p).toMatchObject({ owner: null, resource: 'branch', quantity: 1 });
    expect(p.reservedFor).toBeUndefined();
    expect(record(p)).toMatchObject({
      source: PILE,
      start: PIECE_BARK * 1e6,
      bark: PIECE_BARK * 1e6,
      lifted: 0.05 * AREAL * 1e6,
      removed: 0,
      debris: 0,
    });
    expect(bark(w)).toBe(0);
    const pulled = of(w, 'pulled')[0]?.data;
    expect(pulled?.measured).toMatchObject({
      liftedArea: 0.05,
      detached: false,
      force: 'within safe hand force',
    });
    expect(pulled?.visual).toMatchObject({ state: 'flap-lifted', hands: true });
    expect(of(w, 'detached')).toEqual([]);
    expect(of(w, 'transferred')).toEqual([]);
    expect(job(w)).toMatchObject({ mode: 'trial', status: 'completed' });
    // A smaller requested area is a smaller pull at a proportional charge.
    const small = ok(step(fresh(), { lin: trial(PILE, { maxArea: 0.02 }) }));
    close(energy(small), 40 - 0.4);
    close(Number(of(small, 'pulled')[0]?.data.separatedArea), 0.02);
    // The flap can be pulled further on the same piece; it detaches only at the far end.
    let t = w;
    for (let i = 0; i < 2; i++) t = ok(step(t, { lin: trial(p.id) }));
    expect(bark(t)).toBe(0);
    t = ok(step(t, { lin: trial(p.id) }));
    const piece = pieces(t)[0];
    if (!piece) throw new Error('Missing piece.');
    expect(record(piece)).toMatchObject({ bark: 0, lifted: 0 });
    expect(of(t, 'pulled')[0]?.data.measured).toMatchObject({ detached: true });
    // 0.1833 m2 in one sheet: three whole tenths, the rest debris.
    expect(bark(t)).toBe(3);
    expect(record(piece).debris).toBe(PIECE_BARK * 1e6 - 3 * TENTH * 1e6);
    conserved(t);
  });

  it('collect: each round separates at most 0.1 m2 for up to 2 energy and moves only whole tenths', () => {
    let w = going(step(fresh(), { lin: collect(3) }));
    expect(types(w)).toEqual(
      expect.arrayContaining([
        `${PREFIX}started`,
        `${PREFIX}detached`,
        `${PREFIX}transferred`,
      ]),
    );
    close(energy(w), 38);
    expect(bark(w)).toBe(2);
    expect(stock(w)).toBe(8);
    const p = pieces(w)[0];
    if (!p) throw new Error('Missing piece.');
    expect(p.reservedFor).toBe(job(w)?.id);
    // Second round: the rest of the piece, 0.0833 m2, for 1.667 energy: one tenth and debris.
    w = going(step(w, { lin: collect(3) }));
    close(energy(w), 38 - (2 * (PIECE_AREA - 0.1)) / 0.1);
    expect(bark(w)).toBe(3);
    const bare = w.stacks.find((s) => s.id === p.id);
    expect(bare?.reservedFor).toBeUndefined();
    expect(record(bare as V7Stack)).toMatchObject({ bark: 0 });
    // Third round draws the next piece.
    w = going(step(w, { lin: collect(3) }));
    expect(stock(w)).toBe(7);
    expect(pieces(w)).toHaveLength(2);
    expect(bark(w)).toBe(5);
    // The ceiling holds every round.
    const sheets = (job(w)?.sheets ?? []) as V7Data[];
    expect(sheets).toHaveLength(3);
    for (const s of sheets)
      expect(Number(s.area)).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(job(w)).toMatchObject({ completedWork: 3, status: 'active' });
    close(Number(job(w)?.paidEnergy), 40 - energy(w));
    // The requested area bounds the whole action: 0.15 m2 is one full and one partial round.
    let b = going(step(fresh(), { lin: collect(0.15) }));
    b = ok(step(b, { lin: collect(0.15) }));
    expect(of(b, 'completed')[0]?.data).toMatchObject({
      status: 'completed',
      separatedArea: 0.15,
      productUnits: 0.3,
    });
    close(energy(b), 40 - 3);
    const left = pieces(b)[0];
    expect(left?.reservedFor).toBeUndefined();
    expect(record(left as V7Stack).bark).toBe(
      PIECE_BARK * 1e6 - 0.15 * AREAL * 1e6,
    );
    conserved(b);
    // A carried branch gives a carried piece; the rest of the stack stays plain.
    const g = ok(
      step(fresh(), {
        lin: { interface: 'gather', args: { target: PILE, quantity: 2 } },
      }),
    );
    const own = g.stacks.find(
      (s) => s.owner === 'lin' && s.resource === 'branch',
    );
    if (!own) throw new Error('Missing gathered branches.');
    const c = going(step(g, { lin: collect(1, own.id) }));
    const split = pieces(c)[0];
    expect(split).toMatchObject({ owner: 'lin', quantity: 1 });
    expect(c.stacks.find((s) => s.id === own.id)).toMatchObject({
      quantity: 1,
    });
    expect(c.stacks.find((s) => s.id === own.id)?.processing).toBeUndefined();
  });

  it('refuses before any cost: no hand-separable edge, out of reach or unknown, loose stock, a named edge that is not there, too little energy, an open collection', () => {
    const oak = place(fresh(), AT_OAK);
    refused(oak, trial(OAK), /No hand-separable edge/);
    refused(oak, collect(1, OAK), /No hand-separable edge/);
    const far = fresh();
    refused(far, collect(1, OAK), /reach/);
    refused(far, inspect(OAK), /reach/);
    refused(far, trial('no-such-source'), /absent-or-inaccessible-identity/);
    refused(far, inspect('no-such-source'), /absent-or-inaccessible-identity/);
    // A worked piece on the ground, seen but out of reach.
    const pulled = ok(step(fresh(), { lin: trial() }));
    const lying = pieces(pulled)[0];
    if (!lying) throw new Error('Missing piece.');
    place(pulled, { x: AT_PILE.x + 1.5, y: AT_PILE.y });
    refused(pulled, trial(lying.id), /reach/);
    refused(pulled, collect(1, lying.id), /reach/);
    const loose = place(fresh(), AT_LOOSE);
    refused(loose, collect(1, LOOSE), /gather/);
    refused(fresh(), trial(PILE, { patch: `${PILE}:crack` }), /not created/);
    refused(fresh(), act('collect', { source: PILE }), /maxArea/);
    const tired = fresh();
    actor(tired).vitals.energy = 1.9;
    refused(tired, collect(1), /needs 2 energy/);
    actor(tired).vitals.energy = 0.9;
    refused(tired, trial(), /needs 1 energy/);
    actor(tired).vitals.energy = 0.1;
    refused(tired, inspect(PILE), /0.2 energy/);
    const busy = going(step(fresh(), { lin: collect(1) }));
    refused(busy, trial(), /resume or cancel/);
    refused(busy, collect(2), /resume or cancel/);
    refused(fresh(), act('resume'), /No unfinished collection/);
    refused(fresh(), act('cancel'), /No unfinished collection/);
  });

  it('conserves bark exactly: the source loses only what was transferred or left as debris, and damage persists without regrowth', () => {
    let w = fresh();
    for (let i = 0; i < 4; i++) w = going(step(w, { lin: collect(3) }));
    const tally = conserved(w);
    expect(tally.tenths).toBe(6);
    expect(bark(w)).toBe(6);
    // Two whole pieces of 0.11: 0.18 in products, 0.04 debris.
    close(tally.removed + tally.debris, 2 * PIECE_BARK);
    close(tally.removed, 6 * TENTH);
    expect(stock(w)).toBe(7);
    w = ok(step(w, { lin: act('cancel') }));
    const after = v7Clone(w);
    for (let i = 0; i < 6; i++) w = step(w).world;
    expect(stock(w)).toBe(stock(after));
    expect(pieces(w).map((s) => s.processing)).toEqual(
      pieces(after).map((s) => s.processing),
    );
    expect(bark(w)).toBe(6);
    expect(mine(w)).toEqual([]);
  });

  it('pauses when not worked, resumes without duplication, and cancel keeps products and partial work with no refund', () => {
    let w = going(step(fresh(), { lin: collect(1) }));
    w = step(w).world;
    expect(job(w)?.status).toBe('paused');
    expect(of(w, 'paused')).toHaveLength(1);
    const paused = v7Clone(w);
    w = going(step(w, { lin: act('resume') }));
    expect(of(w, 'resumed')).toHaveLength(1);
    expect(bark(w)).toBe(3);
    close(energy(w), energy(paused) - (2 * (PIECE_AREA - 0.1)) / 0.1);
    expect(job(w)?.completedWork).toBe(2);
    // Too little energy for the next round pauses it before work.
    actor(w).vitals.energy = 1;
    w = ok(step(w, { lin: act('resume') }));
    expect(of(w, 'paused')[0]?.data).toMatchObject({ requiredEnergy: 2 });
    expect(job(w)?.status).toBe('paused');
    expect(energy(w)).toBe(1);
    expect(bark(w)).toBe(3);
    actor(w).vitals.energy = 30;
    w = going(step(w, { lin: act('resume') }));
    expect(bark(w)).toBe(5);
    const held = pieces(w).find((s) => s.reservedFor === job(w)?.id);
    if (!held) throw new Error('Missing claimed piece.');
    const spent = energy(w);
    w = ok(step(w, { lin: act('cancel') }));
    expect(job(w)).toMatchObject({ status: 'cancelled' });
    expect(of(w, 'cancelled')).toHaveLength(1);
    expect(energy(w)).toBe(spent);
    expect(bark(w)).toBe(5);
    const kept = w.stacks.find((s) => s.id === held.id);
    expect(kept?.reservedFor).toBeUndefined();
    expect(record(kept as V7Stack).bark).toBe(
      PIECE_BARK * 1e6 - 0.1 * AREAL * 1e6,
    );
    conserved(w);
    refused(w, act('resume'), /No unfinished collection/);
    refused(w, act('cancel'), /No unfinished collection/);
  });

  it('at death releases the claim once; carried bark drops by the ordinary rules, nothing is duplicated or refunded', () => {
    let w = going(step(fresh(), { lin: collect(1) }));
    w = going(step(w, { lin: collect(1) }));
    w = going(step(w, { lin: collect(1) }));
    expect(bark(w)).toBe(5);
    const claimed = pieces(w).find((s) => s.reservedFor === job(w)?.id);
    if (!claimed) throw new Error('Missing claimed piece.');
    actor(w).vitals.health = 0.01;
    actor(w).vitals.satiety = 0;
    w = step(w).world;
    expect(
      w.events.filter((e) => e.type === 'died').map((e) => e.actor),
    ).toEqual(['lin']);
    const ended = of(w, 'stopped');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({ cause: 'death', status: 'stopped' });
    expect(job(w)?.status).toBe('stopped');
    expect(w.stacks.filter((s) => s.reservedFor === job(w)?.id)).toEqual([]);
    expect(bark(w, 'lin')).toBe(0);
    expect(bark(w, null)).toBe(5);
    conserved(w);
    expect(actor(w).vitals.health).toBeGreaterThan(0);
    refused(w, act('resume'), /No unfinished collection/);
    w = step(w).world;
    expect(mine(w)).toEqual([]);
    expect(bark(w, null)).toBe(5);
  });

  it('makes plain bark that the lean-to fit check accepts as cover, enough for at least one panel', () => {
    let w = fresh();
    for (let i = 0; i < 2; i++)
      w = step(w, {
        lin: {
          interface: 'learn',
          args: { ability: 'assemble-weather-shelter' },
        },
      }).world;
    w = studied(
      step(w, {
        lin: {
          interface: 'learn',
          args: { ability: 'assemble-weather-shelter' },
        },
      }),
    );
    expect(actor(w).mastered).toContain('assemble-weather-shelter');
    actor(w).vitals.energy = 40;
    w = going(step(w, { lin: collect(3) }));
    w = going(step(w, { lin: collect(3) }));
    w = going(step(w, { lin: collect(3) }));
    w = ok(step(w, { lin: act('cancel') }));
    const product = w.stacks.find(
      (s) => s.owner === 'lin' && s.resource === 'bark',
    );
    if (!product) throw new Error('Missing product.');
    expect(product.quantity).toBe(0.5);
    expect(product.processing).toBeUndefined();
    expect(product.physical).toBeUndefined();
    // The smallest lean-to panel (the foot, from the last rib at 1.5 m to the end of the 2 m
    // ridge's run on the 0.8 m fork, 0.5 m either side): its sloping area in 0.05 m2 tenths.
    const run = Math.sqrt(4 - 0.64),
      n = 1000,
      dx = (run - 1.5) / n;
    let footArea = 0;
    for (let i = 0; i < n; i++) {
      const x = 1.5 + (i + 0.5) * dx,
        h = 0.8 * (1 - x / run);
      footArea += Math.hypot(h, 0.5) * dx;
    }
    const need = Math.ceil((footArea * 10) / 0.5 - 1e-9);
    expect(Math.round(product.quantity * 10)).toBeGreaterThanOrEqual(need);
    const check = ok(
      step(place(w, AT_OAK), {
        lin: {
          interface: 'assemble-weather-shelter',
          args: {
            mode: 'inspect',
            support: OAK,
            orientation: 0,
            materials: [
              { target: product.id, quantity: product.quantity, part: 'cover' },
            ],
          },
        },
      }),
    );
    const finding = check.events.find(
      (e) => e.actor === 'lin' && e.type === 'weather-lean-to-inspected',
    )?.data;
    expect((finding?.materials as V7Data[])[0]).toMatchObject({
      item: product.id,
      part: 'cover',
      suitable: true,
      coverPerUnit: 0.5,
    });
    const problems = (finding?.problems as string[]).join('; ');
    expect(problems).toContain('cover: 4.7 more bark units are needed');
    expect(problems).not.toContain(product.id);
    // A worked piece is no plain lean-to member.
    const bare = pieces(check).find((s) => record(s).bark === 0);
    if (!bare) throw new Error('Missing bare piece.');
    let h = place(check, bare.position);
    h = ok(
      step(h, {
        lin: { interface: 'pickup', args: { target: bare.id, quantity: 1 } },
      }),
    );
    const held = h.stacks.find(
      (s) =>
        s.owner === 'lin' && s.resource === 'branch' && s.processing?.[RECORD],
    );
    if (!held) throw new Error('Missing picked-up piece.');
    expect(held.physical?.unitMass).toBeCloseTo(1.1 - PIECE_BARK, 8);
    const member = ok(
      step(place(h, AT_OAK), {
        lin: {
          interface: 'assemble-weather-shelter',
          args: {
            mode: 'inspect',
            support: OAK,
            orientation: 0,
            materials: [{ target: held.id, quantity: 1, part: 'ridge' }],
          },
        },
      }),
    );
    const rejected = member.events.find(
      (e) => e.actor === 'lin' && e.type === 'weather-lean-to-inspected',
    )?.data;
    expect((rejected?.problems as string[]).join('; ')).toContain(
      `${held.id}: worked or treated`,
    );
  });

  it('awards nothing and shows no excluded word in any event, record or summary', () => {
    const seen: V7Event[] = [];
    let w = fresh(),
      idle = fresh();
    for (const a of [
      inspect(PILE),
      trial(),
      collect(1),
      collect(1),
      collect(0.5),
      WAIT,
      act('resume'),
      act('resume'),
      act('cancel'),
      collect(0.05),
    ]) {
      w = step(w, { lin: a }).world;
      idle = step(idle).world;
      seen.push(...w.events);
    }
    for (const e of seen.filter((e) => e.actor === 'lin'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ]).not.toContain(e.type);
    expect(seen.some((e) => e.data.qualified === true)).toBe(false);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
    expect(JSON.stringify(actor(w).wellbeing.sources)).not.toContain(id);
    const text = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith(PREFIX) || e.interface === id),
      actor(w).memory.knowledge,
      actor(w).extensionState[STATE],
      collectiveJobs(w, id),
      pieces(w),
    ]);
    for (const t of [
      'inspected',
      'pulled',
      'started',
      'detached',
      'transferred',
      'paused',
      'resumed',
      'cancelled',
      'completed',
    ])
      expect(text).toContain(`${PREFIX}${t}`);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
