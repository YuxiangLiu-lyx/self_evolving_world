import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  collectiveJobs,
  continuousRegistry,
  forestClimate,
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

const id = 'place-thermal-insulation';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
const KIND = 'loose-thermal-layer';
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 146 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-5/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  'e6cfc278c29e65c1db3576053f5bdc7c952c9e80c5885e2a2faefd5e6e2ced39';
/** Rook's archived round-80 place inside cave-1 (insulation 2) and vitals; a spot within reach
 * of the dry grass Rook reported; Rook's own starting spot in the open, in the same local cold;
 * real sources of moss and stone. */
const CAVE = { x: 36.3, y: 8 };
const BY_WALL = { x: 36.78, y: 8 };
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const COLD_OPEN = { x: 38.9, y: 3.09 };
const MOSS = 'forest-moss-2';
const AT_MOSS = { x: 11.2, y: 24.6 };
const STONE = 'forest-stone-1';
const AT_STONE = { x: 37.2, y: 5 };
const ROUND80 = { health: 94.55, satiety: 32, energy: 39.8, temperature: 5.3 };
/** The declared model, restated: dry-grass units of 0.1 kg at water share 0.4 (0.06 kg dry
 * matter), 60 kg/m3 of dry matter, 0.07 W/m K, 1 cm continuous depth, 35% under a lying body,
 * 0.1 m2 K/W bare skin path, shares 0.2 (pad, 0.36 m2) and 0.7 (cover, 1.26 m2). */
const UNIT_VOLUME = 0.06 / 60;
const K = 0.07;
const BARE = 0.1;
const resistanceOf = (depth: number) => depth / K;
/** Insulation equivalent of layers in series with the existing insulation on their shares. */
function effective(
  insulation: number,
  layers: { share: number; coverage: number; relative: number }[],
) {
  const base = 1 + insulation;
  let g = (1 - layers.reduce((n, l) => n + l.share, 0)) / base;
  for (const l of layers)
    g += l.share * (l.coverage / (base + l.relative) + (1 - l.coverage) / base);
  return 1 / g - 1;
}
const exchange = (before: number, air: number, insulation: number) =>
  before + ((air - before) * 0.035) / (1 + insulation);

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const layerPackage = (): V7Package => {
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
const place = (w: V7World, p: V7Point, who = 'rook') => {
  actor(w, who).position = { ...p };
  return w;
};
/** This package's events in the round. */
const mine = (w: V7World, who = 'rook'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'rook') => mine(w, who).map((e) => e.type);
const of = (w: V7World, type: string, who = 'rook') =>
  mine(w, who).filter((e) => e.type === `${PREFIX}${type}`);
const job = (w: V7World) => collectiveJobs(w, id).at(-1);
const layers = (w: V7World): V7Object[] =>
  w.objects.filter((o) => o.kind === KIND);
const layer = (w: V7World): V7Object => {
  const o = layers(w).at(-1);
  if (!o) throw new Error('Missing layer.');
  return o;
};
const inLayer = (w: V7World, o: V7Object) =>
  w.stacks.filter((s) => s.reservedFor === o.id);
const tenths = (list: V7Stack[]) =>
  list.reduce((n, s) => n + Math.round(s.quantity * 10), 0);
/** Every tenth of the gathered grass, wherever it is. */
const grass = (w: V7World) =>
  tenths(
    w.stacks.filter((s) => s.resource === 'dry-grass' && s.origin === GRASS),
  );
const owned = (w: V7World, resource = 'dry-grass') =>
  w.stacks.filter(
    (s) => s.owner === 'rook' && s.resource === resource && !s.reservedFor,
  );
const ok = (r: Round, who = 'rook') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  expect(r.outcomes[who]?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const item = (w: V7World, resource = 'dry-grass') => {
  const s = owned(w, resource)[0];
  if (!s) throw new Error(`Rook owns no ${resource}.`);
  return s.id;
};
const lay = (w: V7World, placement: string, quantity: number) =>
  act('place', { placement, item: item(w), quantity });
const measurement = (w: V7World): V7Data => {
  const e = of(w, 'measured')[0];
  if (!e) throw new Error('Missing measurement.');
  return e.data.measurement as V7Data;
};
const energy = (w: V7World) => actor(w).vitals.energy;
const installed = () => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of [
    'prepare-food-portions@1',
    'assemble-weather-shelter@1',
    'controlled-exertion@1',
    'separate-accessible-bark@1',
    REVISION,
  ])
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Rook studies one round. */
const STUDIED = (() => {
  const w = ok(step(installed(), { rook: LEARN }));
  expect(actor(w).mastered).toContain(id);
  return w;
})();
const round80 = (w: V7World, p: V7Point = CAVE) => {
  Object.assign(actor(w).vitals, ROUND80);
  return place(w, p);
};
/** Rook gathers the eight dry-grass units with the existing gather, then is back in cave-1 with
 * the round-80 vitals. */
const BASE = (() => {
  const w = ok(
    step(place(v7Clone(STUDIED), AT_GRASS), {
      rook: { interface: 'gather', args: { target: GRASS, quantity: 8 } },
    }),
  );
  expect(owned(w)[0]?.quantity).toBe(8);
  return round80(w);
})();
const fresh = () => v7Clone(BASE);
/** Rook has laid all eight units as a pad in cave-1 and lies on it. */
const PADDED = (() => {
  let w = ok(step(fresh(), { rook: lay(fresh(), 'pad', 8) }));
  for (let i = 1; i < 8; i++) w = ok(step(w, { rook: act('resume') }));
  expect(job(w)?.status).toBe('completed');
  return round80(w);
})();
const padded = () => v7Clone(PADDED);
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'rook') {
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
/** The same pre-round world without any loose layer: the counterfactual body update. */
function withoutLayers(w: V7World) {
  const g = v7Clone(w),
    ids = new Set(layers(g).map((o) => o.id));
  g.objects = g.objects.filter((o) => !ids.has(o.id));
  g.stacks = g.stacks.filter((s) => !s.reservedFor || !ids.has(s.reservedFor));
  return g;
}

describe('placing loose thermal insulation in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = layerPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[4]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 5),
    ).toEqual([
      V7_PACKAGES.find((p) => p.id === 'prepare-food-portions'),
      V7_PACKAGES.find((p) => p.id === 'assemble-weather-shelter'),
      V7_PACKAGES.find((p) => p.id === 'controlled-exertion'),
      V7_PACKAGES.find((p) => p.id === 'separate-accessible-bark'),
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
      'shelterTemperature',
      'HEAT.airContact',
      'SHELTER_RAIN_KG',
      'shelterDrying',
      'smallFireComposition',
      'workReserve',
      'workPay',
      'workStop',
      'materialPortion',
      'v7Spend',
      'openRemember',
      'forestEvent',
      'v7Reach',
    ])
      expect(pkg.reuse?.source).toContain(used);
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
      references: { item: 'optional-owned', layer: 'optional-exact-visible' },
      practiceEvidence: `${PREFIX}completed`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'placement',
      'item',
      'quantity',
      'layer',
      'processId',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'inspect',
      'place',
      'measure',
      'remove',
      'resume',
      'cancel',
    ]);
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
      'separate-accessible-bark@1',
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
    expect(Object.keys(map)).toHaveLength(146);
    expect(sha(map)).toBe(EXISTING_DIGEST);
    // Only the current scope offers it.
    const other = initialLongWorld('long-ex26', 'long-culture-v2-villages');
    expect(other.revisions).not.toContain(REVISION);
    expect(continuousRegistry(other).packages.map((p) => p.id)).not.toContain(
      id,
    );
  });

  it('takes one study round without study energy and refuses before mastery at no cost', () => {
    const g = round80(installed());
    refused(g, act('inspect'), /not mastered/);
    refused(g, act('measure'), /not mastered/);
    const r = step(g, { rook: LEARN }),
      idle = step(g).world;
    const w = ok(r);
    expect(w.events.find((e) => e.actor === 'rook')?.type).toBe('mastered');
    expect(actor(w).mastered).toContain(id);
    expect(actor(w).learning).toBeNull();
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
    expect(actor(w).wellbeing.sources).toEqual(actor(idle).wellbeing.sources);
  });

  it('inspects the body, the air, owned fibre and the modelled pad and cover at 0.2 energy, placing and claiming nothing', () => {
    const w0 = fresh();
    const w = ok(step(w0, { rook: act('inspect') })),
      idle = step(w0).world;
    expect(types(w)).toEqual([`${PREFIX}inspected`]);
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    expect(actor(w).vitals.temperature).toBe(actor(idle).vitals.temperature);
    expect(w.stacks).toEqual(idle.stacks);
    expect(layers(w)).toEqual([]);
    const data = mine(w)[0]?.data ?? {};
    expect(data).toMatchObject({
      status: 'inspected',
      body: 5.3,
      indoor: true,
      enclosure: 'cave-1',
      insulation: 2,
    });
    expect(data.air).toBe(forestClimate(w, CAVE).temperature);
    // The cave air is warmer than Rook's body: a layer would slow warming, not add heat.
    expect(Number(data.air)).toBeGreaterThan(5.3);
    expect(data.direction).toMatch(/slow warming, not add heat/);
    const [m] = data.materials as V7Data[];
    const volume = 8 * UNIT_VOLUME,
      loose = volume / 0.36;
    expect(m).toMatchObject({
      resource: 'dry-grass',
      quantity: 8,
      condition: 'dry',
      usable: 'yes',
    });
    expect(Number(m?.massKg)).toBeCloseTo(0.8, 8);
    expect(Number(m?.waterShare)).toBeCloseTo(0.4, 8);
    expect(Number(m?.volumeM3)).toBeCloseTo(volume, 8);
    const pad = m?.asPad as V7Data,
      cover = m?.asCover as V7Data,
      round = m?.modelledRound as V7Data;
    expect(pad.coverage).toBe(1);
    expect(Number(pad.looseThickness)).toBeCloseTo(loose, 6);
    expect(Number(pad.thickness)).toBeCloseTo(loose * 0.35, 6);
    expect(Number(pad.resistance)).toBeCloseTo(resistanceOf(loose * 0.35), 6);
    // Eight units cover only part of the upper body at the 1 cm continuous depth.
    expect(Number(cover.coverage)).toBeCloseTo(volume / (1.26 * 0.01), 6);
    expect(Number(cover.thickness)).toBeCloseTo(0.01, 8);
    expect(Number(cover.resistance)).toBeCloseTo(resistanceOf(0.01), 6);
    expect(Number(round.withPad)).toBeLessThan(Number(round.without));
    expect(Number(round.withCover)).toBeLessThan(Number(round.withPad));
    expect(Number(round.withCover)).toBeGreaterThan(0);
    expect(mine(w)[0]?.description).toContain(
      'Nothing here is a thermal result',
    );
    const record = actor(w).memory.knowledge?.[`${id}:inspection`];
    expect(record).toMatchObject({ verified: false, subject: id });
    expect(w.events.some((e) => e.type === 'information-confirmed')).toBe(
      false,
    );
    const empty = fresh();
    actor(empty).vitals.energy = 0.1;
    refused(empty, act('inspect'), /0\.2 energy/);
  });

  it('places in 0.1-unit increments, at most 1 unit a round at 1 energy a unit, pausing after each, while the body is below 7', () => {
    const w0 = fresh();
    expect(actor(w0).vitals.temperature).toBeLessThan(7);
    const quantities: number[] = [],
      costs: number[] = [];
    let w = w0;
    for (const a of [lay(w0, 'pad', 2.5), act('resume'), act('resume')]) {
      const before = energy(w),
        next = ok(step(w, { rook: a })),
        moved = of(next, 'transferred')[0]?.data.moved as V7Data[];
      quantities.push(moved.reduce((n, x) => n + Number(x.quantity), 0));
      costs.push(before - energy(next));
      w = next;
      expect(job(w)?.status).toBe(
        quantities.length < 3 ? 'paused' : 'completed',
      );
    }
    expect(quantities).toEqual([1, 1, 0.5]);
    expect(costs[0]).toBeCloseTo(1, 8);
    expect(costs[1]).toBeCloseTo(1, 8);
    expect(costs[2]).toBeCloseTo(0.5, 8);
    expect(job(w)).toMatchObject({
      requested: 2.5,
      placed: 2.5,
      completedWork: 3,
      paidEnergy: 2.5,
    });
    expect(tenths(inLayer(w, layer(w)))).toBe(25);
    expect(layer(w).data).toMatchObject({
      placement: 'pad',
      status: 'placed',
      placedBy: 'rook',
      occupant: 'rook',
      compressed: true,
      quantity: 2.5,
    });
    expect(actor(w).extensionState[STATE]).toMatchObject({
      status: 'completed',
      placed: 2.5,
      remaining: 0,
    });
    // The body kept losing health to cold the whole time; placing was never refused for it.
    expect(actor(w).vitals.health).toBeLessThan(ROUND80.health);
    expect(types(w)).toEqual([`${PREFIX}transferred`, `${PREFIX}completed`]);
    refused(w, act('resume'), /No paused placement/);
    // A single tenth-size increment costs its share.
    const small = ok(step(fresh(), { rook: lay(fresh(), 'cover', 0.3) }));
    expect(energy(fresh()) - energy(small)).toBeCloseTo(0.3, 8);
    expect(tenths(inLayer(small, layer(small)))).toBe(3);
    expect(job(small)?.status).toBe('completed');
    // Quantities are whole tenths; a fresh place adds to the pad you lie on.
    refused(fresh(), lay(fresh(), 'pad', 0.15), /tenths/);
    const more = ok(step(w, { rook: lay(w, 'pad', 1) }));
    expect(layers(more)).toHaveLength(1);
    expect(tenths(inLayer(more, layer(more)))).toBe(35);
  });

  it('refuses before any cost: no owned fibre, wet, damp or unsuitable fibre, out of reach, too little energy, no room, collapse or an open placement', () => {
    // No owned fibre.
    const bare = round80(v7Clone(STUDIED));
    refused(
      bare,
      act('place', { placement: 'pad', item: 'dry-grass', quantity: 1 }),
      /reference|no valid/i,
    );
    refused(bare, act('place', { placement: 'pad', quantity: 1 }), /item/);
    // Wet moss and a damp lot of grass.
    let wet = ok(
      step(place(fresh(), AT_MOSS), {
        rook: { interface: 'gather', args: { target: MOSS, quantity: 1 } },
      }),
    );
    wet = round80(wet);
    refused(
      wet,
      act('place', { placement: 'pad', item: item(wet, 'moss'), quantity: 1 }),
      /wet: water share 0\.8 is above 0\.5/,
    );
    const damp = fresh();
    const lot = owned(damp)[0];
    if (!lot) throw new Error('Missing grass.');
    lot.physical = { unitMass: 0.15, unitWater: 0.09, unitSolids: 0.06 };
    refused(damp, lay(damp, 'cover', 1), /damp: water share 0\.6/);
    // Stone is not loose plant fibre.
    let stone = ok(
      step(place(fresh(), AT_STONE), {
        rook: { interface: 'gather', args: { target: STONE, quantity: 1 } },
      }),
    );
    stone = round80(stone);
    refused(
      stone,
      act('place', {
        placement: 'pad',
        item: item(stone, 'stone'),
        quantity: 1,
      }),
      /not loose plant fibre/,
    );
    // Out of reach: a layer 3 m away is visible but not within arm's length.
    const far = place(ok(step(fresh(), { rook: lay(fresh(), 'pad', 1) })), {
      x: 33.4,
      y: 8,
    });
    refused(far, act('remove', { layer: layer(far).id }), /out of reach/);
    refused(far, act('inspect', { layer: layer(far).id }), /out of reach/);
    // Too little energy for the increment, the measurement or the removal.
    const tired = fresh();
    actor(tired).vitals.energy = 0.9;
    refused(tired, lay(tired, 'pad', 1), /below the 1/);
    const weak = padded();
    actor(weak).vitals.energy = 0.1;
    refused(weak, act('measure'), /0\.2 energy/);
    refused(weak, act('remove', { layer: layer(weak).id }), /below the 1/);
    // No room: a wall, or another body overlapping the 0.34 m footprint.
    const wall = place(fresh(), BY_WALL);
    refused(wall, lay(wall, 'pad', 1), /wall, solid object or water/);
    const crowded = fresh();
    place(crowded, { x: 35.8, y: 8 }, 'edda');
    refused(
      crowded,
      lay(crowded, 'pad', 1),
      /Edda's body overlaps the pad footprint/,
    );
    // A collapsed body cannot do hand work; cold alone is no reason.
    const collapsed = fresh();
    actor(collapsed).vitals.health = 15;
    refused(collapsed, lay(collapsed, 'pad', 1), /collapsed/);
    // One open placement at a time.
    const busy = ok(step(fresh(), { rook: lay(fresh(), 'pad', 3) }));
    refused(busy, lay(busy, 'cover', 1), /still open/);
    // Another person's layer is theirs to remove.
    const theirs = place(padded(), { x: 36.3, y: 8.5 }, 'edda');
    actor(theirs, 'edda').mastered.push(id);
    refused(
      theirs,
      act('remove', { layer: layer(theirs).id }),
      /laid by someone else/,
      'edda',
    );
  });

  it('conserves every tenth: set-aside, placed, displaced and returned fibre keep mass, water and origin', () => {
    let w = fresh();
    const total = grass(w);
    expect(total).toBe(80);
    for (const a of [
      lay(w, 'pad', 3),
      act('resume'),
      act('cancel'),
      act('remove', { quantity: 0.5 }),
    ]) {
      if (a.args.mode === 'remove') a.args.layer = layer(w).id;
      w = ok(step(w, { rook: a }));
      expect(grass(w)).toBe(total);
    }
    expect(tenths(inLayer(w, layer(w)))).toBe(15);
    expect(tenths(owned(w))).toBe(65);
    for (const s of w.stacks.filter((s) => s.resource === 'dry-grass')) {
      expect(s.origin).toBe(GRASS);
      expect(s.harvestedAt).toBe(BASE.tick);
    }
    // A cover outdoors loses tenths to the wind as plain loose fibre on the ground.
    let open = round80(fresh(), COLD_OPEN);
    open = ok(step(open, { rook: lay(open, 'cover', 1) }));
    for (let i = 0; i < 3; i++) open = step(open).world;
    const ground = open.stacks.filter(
      (s) => s.resource === 'dry-grass' && s.owner === null && !s.reservedFor,
    );
    expect(tenths(ground)).toBeGreaterThan(0);
    expect(grass(open)).toBe(total);
    expect(layer(open).data.quantity).toBe((10 - tenths(ground)) / 10);
  });

  it('measures against the same-round exchange without the layers, in cave-1 and in the cold open', () => {
    // cave-1 at Rook's 5.3: the air is warmer, so the pad slows the warming.
    const w0 = padded();
    const w = ok(step(w0, { rook: act('measure') })),
      cf = step(withoutLayers(w0)).world,
      m = measurement(w);
    expect(energy(w0) - energy(w)).toBeCloseTo(0.2, 8);
    const loose = (8 * UNIT_VOLUME) / 0.36,
      relative = resistanceOf(loose * 0.35) / BARE,
      air = forestClimate(w, CAVE).temperature,
      insulation = effective(2, [{ share: 0.2, coverage: 1, relative }]);
    expect(m).toMatchObject({
      bodyBefore: 5.3,
      body: actor(w).vitals.temperature,
      withoutLayers: actor(cf).vitals.temperature,
      air,
      insulation: 2,
      enclosure: { id: 'cave-1', insulation: 2 },
      outcome: 'net warming slowed by the layers',
    });
    expect(Number(m.body)).toBeCloseTo(exchange(5.3, air, insulation), 6);
    expect(Number(m.withoutLayers)).toBeCloseTo(exchange(5.3, air, 2), 6);
    expect(Number(m.effectiveInsulation)).toBeCloseTo(insulation, 6);
    expect(Number(m.netChange)).toBeGreaterThan(0);
    expect(Number(m.modelledDifference)).toBeLessThan(0);
    expect((m.layers as V7Data[])[0]).toMatchObject({
      placement: 'pad',
      coverage: 1,
      compressed: true,
      condition: 'dry',
    });
    expect(of(w, 'measured')[0]?.data).toMatchObject({
      newInformation: true,
      reward: expect.stringMatching(/^none/) as unknown,
    });
    // A warmer body in cave-1: the same pad reduces the loss; net cooling stays.
    const warm = padded();
    actor(warm).vitals.temperature = 14;
    const wm = measurement(ok(step(warm, { rook: act('measure') })));
    expect(wm.outcome).toBe('net cooling reduced');
    expect(Number(wm.netChange)).toBeLessThan(0);
    expect(Number(wm.modelledDifference)).toBeGreaterThan(0);
    expect(Number(wm.withoutLayers)).toBe(
      actor(step(withoutLayers(warm)).world).vitals.temperature,
    );
    // The cold open: a three-unit pad, no enclosure, a body warmer than the air.
    let open = round80(fresh(), COLD_OPEN);
    open = ok(step(open, { rook: lay(open, 'pad', 3) }));
    open = ok(step(open, { rook: act('resume') }));
    open = ok(step(open, { rook: act('resume') }));
    actor(open).vitals.temperature = 12;
    const o = ok(step(open, { rook: act('measure') })),
      om = measurement(o),
      [l] = om.layers as V7Data[],
      oair = forestClimate(o, COLD_OPEN).temperature;
    expect(oair).toBeLessThan(12);
    expect(om).toMatchObject({
      enclosure: null,
      insulation: 0,
      air: oair,
      body: actor(o).vitals.temperature,
      withoutLayers: actor(step(withoutLayers(open)).world).vitals.temperature,
      outcome: 'net cooling reduced',
    });
    const oi = effective(0, [
      {
        share: 0.2,
        coverage: Number(l?.coverage),
        relative: Number(l?.relative),
      },
    ]);
    expect(Number(om.body)).toBeCloseTo(exchange(12, oair, oi), 6);
    expect(Number(om.withoutLayers)).toBeCloseTo(exchange(12, oair, 0), 6);
    expect(Number(om.modelledDifference)).toBeGreaterThan(0);
    // Passive protection reduces the loss; it does not reverse it.
    expect(Number(om.netChange)).toBeLessThan(0);
  });

  it('acts only while the body lies on the pad, and a cover slides off when the body moves', () => {
    const off = place(padded(), { x: 35.6, y: 8 });
    const w = ok(step(off, { rook: act('measure') })),
      m = measurement(w);
    expect(m.outcome).toBe('no layer lies on your body this round');
    expect(m.body).toBe(m.withoutLayers);
    expect(actor(w).vitals.temperature).toBe(
      actor(step(withoutLayers(off)).world).vitals.temperature,
    );
    expect(layer(w).data).toMatchObject({ occupant: null, compressed: false });
    // Back on it, it acts again.
    const back = place(v7Clone(w), CAVE);
    const b = measurement(ok(step(back, { rook: act('measure') })));
    expect(Number(b.modelledDifference)).not.toBe(0);
    // A cover acts while Rook stays; navigating away slides it off.
    let c = ok(step(fresh(), { rook: lay(fresh(), 'cover', 2) }));
    c = ok(step(c, { rook: act('resume') }));
    const on = measurement(ok(step(c, { rook: act('measure') })));
    expect((on.layers as V7Data[])[0]).toMatchObject({
      placement: 'cover',
      compressed: false,
    });
    expect(Number(on.modelledDifference)).not.toBe(0);
    const moved = ok(
      step(c, {
        rook: { interface: 'navigate', args: { target: '', x: 35.6, y: 8 } },
      }),
    );
    expect(of(moved, 'displaced')[0]?.data).toMatchObject({
      cause: 'the body under it moved',
      status: 'displaced',
    });
    expect(layer(moved).data.status).toBe('displaced');
    const after = measurement(ok(step(moved, { rook: act('measure') })));
    expect(after.outcome).toBe('no layer lies on your body this round');
  });

  it('loses resistance when compressed or wet; rain wets an outdoor layer, never one in cave-1', () => {
    // Compressed under the body, the pad is 35% of its loose depth.
    const on = layer(padded()).data,
      offWorld = step(place(padded(), { x: 35.6, y: 8 })).world,
      off = layer(offWorld).data;
    expect(on.compressed).toBe(true);
    expect(off.compressed).toBe(false);
    expect(Number(on.thickness)).toBeCloseTo(Number(off.thickness) * 0.35, 6);
    expect(Number(on.resistance)).toBeLessThan(Number(off.resistance));
    // Wet fibre: water share 0.65 halves the dry resistance and shrinks the measured effect.
    const dry = measurement(ok(step(padded(), { rook: act('measure') })));
    const damp = padded();
    for (const s of inLayer(damp, layer(damp)))
      s.physical = { unitMass: 0.1714, unitWater: 0.1114, unitSolids: 0.06 };
    const dm = measurement(ok(step(damp, { rook: act('measure') })));
    const [dl] = dm.layers as V7Data[];
    expect(dl?.condition).toBe('damp');
    expect(Number(dl?.wetness)).toBeLessThan(0.55);
    expect(Math.abs(Number(dm.modelledDifference))).toBeLessThan(
      Math.abs(Number(dry.modelledDifference)),
    );
    // Soaked fibre gives no resistance at all.
    const soaked = padded();
    for (const s of inLayer(soaked, layer(soaked)))
      s.physical = { unitMass: 0.6, unitWater: 0.54, unitSolids: 0.06 };
    const sm = measurement(ok(step(soaked, { rook: act('measure') })));
    expect(sm.outcome).toBe('no resolved difference');
    expect(sm.body).toBe(sm.withoutLayers);
    // Rain outdoors adds water to a pad under Rook; a share crossing 0.5 is reported once.
    let open = round80(fresh(), COLD_OPEN);
    open = ok(step(open, { rook: lay(open, 'pad', 1) }));
    expect(Number(forestClimate(open, COLD_OPEN).rain)).toBeGreaterThan(0);
    const water0 = Number(layer(open).data.waterKg);
    open = step(open).world;
    expect(Number(layer(open).data.waterKg)).toBeGreaterThan(water0);
    for (const s of inLayer(open, layer(open)))
      s.physical = { unitMass: 0.1198, unitWater: 0.0598, unitSolids: 0.06 };
    const wetted = step(open).world;
    expect(of(wetted, 'wet')).toHaveLength(1);
    expect(layer(wetted).data.condition).toBe('damp');
    expect(of(step(wetted).world, 'wet')).toHaveLength(0);
    // In cave-1 no rain reaches it and air-dry fibre stays air-dry.
    const cave = padded(),
      before = layer(cave).data.waterKg;
    expect(layer(step(cave).world).data.waterKg).toBe(before);
  });

  it('removes at most 1 unit a round at 1 energy a unit, returning surviving fibre once', () => {
    let w = ok(step(fresh(), { rook: lay(fresh(), 'pad', 2) }));
    w = ok(step(w, { rook: act('resume') }));
    const o = layer(w).id,
      start = owned(w).length;
    const e0 = energy(w);
    w = ok(step(w, { rook: act('remove', { layer: o }) }));
    expect(e0 - energy(w)).toBeCloseTo(1, 8);
    expect(of(w, 'removed')[0]?.data).toMatchObject({
      layer: o,
      remaining: 1,
    });
    expect(owned(w)).toHaveLength(start + 1);
    expect(owned(w).at(-1)).toMatchObject({ quantity: 1, origin: GRASS });
    refused(w, act('remove', { layer: o, quantity: 1.5 }), /quantity/);
    const e1 = energy(w);
    w = ok(step(w, { rook: act('remove', { layer: o, quantity: 0.4 }) }));
    expect(e1 - energy(w)).toBeCloseTo(0.4, 8);
    w = ok(step(w, { rook: act('remove', { layer: o }) }));
    expect(of(w, 'removed')[0]?.description).toContain('the layer is gone');
    expect(layers(w)).toEqual([]);
    expect(tenths(owned(w))).toBe(80);
    refused(w, act('remove', { layer: o }), /reference|Name one of your/i);
  });

  it('resumes only after fresh checks, cancels once for free, and ends at death leaving placed layers', () => {
    let w = ok(step(fresh(), { rook: lay(fresh(), 'pad', 3) }));
    // Off the pad, resume is refused with an event and costs nothing.
    const away = place(v7Clone(w), { x: 35.4, y: 8 });
    const r = ok(step(away, { rook: act('resume') }));
    expect(types(r)).toEqual([`${PREFIX}refused`]);
    expect(energy(r)).toBe(energy(step(away).world));
    expect(job(r)).toMatchObject({ status: 'paused', placed: 1 });
    expect(job(r)?.stopReason).toMatch(/not lying on your pad/);
    // Back on it, resume pays for the next unit only.
    const e = energy(w);
    w = ok(step(w, { rook: act('resume') }));
    expect(e - energy(w)).toBeCloseTo(1, 8);
    expect(job(w)?.placed).toBe(2);
    // Cancel is free and returns the set-aside rest once; the layer stays.
    const before = energy(w);
    const c = ok(step(w, { rook: act('cancel') }));
    expect(energy(c)).toBe(before);
    expect(of(c, 'interrupted')[0]?.data).toMatchObject({
      cause: 'cancel',
      released: 1,
      status: 'stopped',
    });
    expect(c.stacks.filter((s) => s.reservedFor === job(c)?.id)).toEqual([]);
    expect(tenths(owned(c))).toBe(60);
    expect(tenths(inLayer(c, layer(c)))).toBe(20);
    refused(c, act('cancel'), /No open placement/);
    refused(c, act('resume'), /No paused placement/);
    // Death ends the work once; set-aside fibre drops where Rook died; the pad stays.
    let d = ok(step(fresh(), { rook: lay(fresh(), 'pad', 3) }));
    actor(d).vitals.health = 0.01;
    actor(d).vitals.satiety = 0;
    d = step(d).world;
    expect(
      d.events.filter((e) => e.type === 'died').map((e) => e.actor),
    ).toEqual(['rook']);
    const ended = of(d, 'interrupted');
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({ cause: 'death', released: 2 });
    const dropped = d.stacks.filter(
      (s) => s.resource === 'dry-grass' && s.owner === null && !s.reservedFor,
    );
    expect(tenths(dropped)).toBe(70);
    expect(dropped.every((s) => s.position.x === CAVE.x)).toBe(true);
    expect(tenths(inLayer(d, layer(d)))).toBe(10);
    expect(grass(d)).toBe(80);
    expect(actor(d).vitals.health).toBeGreaterThan(0);
    refused(d, act('resume'), /No paused placement/);
  });

  it('awards nothing and shows no excluded word in any event, record or summary', () => {
    const seen: V7Event[] = [];
    let w = fresh();
    for (const a of [
      act('inspect'),
      lay(w, 'pad', 2),
      act('measure'),
      act('resume'),
      act('measure'),
      act('remove', { quantity: 0.5 }),
      lay(w, 'cover', 2),
    ]) {
      if (a.args.mode === 'remove') a.args.layer = layer(w).id;
      if (a.args.mode === 'place') a.args.item = item(w);
      w = ok(step(w, { rook: a }));
      seen.push(...w.events);
    }
    // Resume refused off the cover, then cancel; the cover slides off.
    for (const a of [act('resume'), act('cancel')]) {
      w = ok(step(place(w, { x: 35.6, y: 8 }), { rook: a }));
      seen.push(...w.events);
    }
    // Outdoors: wind and a crossing into the damp band.
    let open = round80(fresh(), COLD_OPEN);
    open = ok(step(open, { rook: lay(open, 'cover', 1) }));
    seen.push(...open.events);
    for (const s of inLayer(open, layer(open)))
      s.physical = { unitMass: 0.1198, unitWater: 0.0598, unitSolids: 0.06 };
    for (let i = 0; i < 3; i++) {
      open = step(open).world;
      seen.push(...open.events);
    }
    for (const e of seen.filter((e) => e.actor === 'rook'))
      expect([
        'satisfaction',
        'practice-confirmed',
        'information-confirmed',
      ]).not.toContain(e.type);
    expect(seen.some((e) => e.data.qualified === true)).toBe(false);
    expect(JSON.stringify(actor(w).wellbeing.sources)).not.toContain(id);
    expect(actor(w).wellbeing.sources).toEqual(
      actor(fresh()).wellbeing.sources,
    );
    const text = JSON.stringify([
      ...seen.filter((e) => e.type.startsWith(PREFIX) || e.interface === id),
      actor(w).memory.knowledge,
      actor(w).extensionState,
      collectiveJobs(w, id),
      layers(w),
      layers(open),
    ]);
    for (const t of [
      'inspected',
      'refused',
      'transferred',
      'progress',
      'completed',
      'measured',
      'displaced',
      'wet',
      'removed',
      'interrupted',
    ])
      expect(text).toContain(`${PREFIX}${t}`);
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });

  it('changes nothing where the revision is not installed or no layer lies on the body', () => {
    // An installed world without layers: the same body update as without the revision.
    const w0 = fresh();
    const without = v7Clone(w0);
    without.revisions = without.revisions.filter((r) => r !== REVISION);
    expect(actor(step(w0).world).vitals).toEqual(
      actor(step(without).world).vitals,
    );
    // A pad under Rook does nothing where the revision is absent.
    const off = padded();
    off.revisions = off.revisions.filter((r) => r !== REVISION);
    const plain = withoutLayers(off);
    expect(actor(step(off).world).vitals.temperature).toBe(
      actor(step(plain).world).vitals.temperature,
    );
    // With the revision the same pad changes the body update.
    expect(actor(step(padded()).world).vitals.temperature).not.toBe(
      actor(step(withoutLayers(padded())).world).vitals.temperature,
    );
  });
});
