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

const id = 'bounded-friction-ignition';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const KIND = `${id}-residue`;
const FIRE = 'tend-small-warming-fire';
const WAIT: V7Action = { interface: 'wait', args: {} };
const EVENTS = [
  'friction-ignition-quoted',
  'friction-ignition-rubbed',
  'friction-ignition-transferred',
  'friction-ignition-measured',
  'friction-ignition-refused',
  'friction-ignition-cooled',
  'friction-ignition-ended',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 170 packages registered before development-27 (up to and
 * including bounded-local-thermal-protection@1). */
const EXISTING_DIGEST =
  'b856153f5ab490e9b05ce2e2b4ff2744280adb5305ee675452c0579fe46e8867';
/** The same map over the first 169, as asserted by bounded-local-thermal-protection@1. */
const PROTECTION_DIGEST =
  'a487d4a7b58da08b4638f8d5349a196e4799d76baef805c9cab91ac60f275843';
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
];
/** Wren's archived round-152 place and vitals; her branch lots lie 4.8 m away, the 0.6 sample
 * 1.22 m away, and Ivo stands 0.56 m from her. */
const WREN_PLACE = { x: 33.5, y: 28.5 };
const LOTS_PLACE = { x: 29.26150931, y: 26.25412808 };
const SAMPLE_PLACE = { x: 32.30482472, y: 28.75695464 };
const IVO_PLACE = { x: 32.94452122, y: 28.41316227 };
const ROUND152 = {
  health: 100,
  energy: 39.3,
  satiety: 54.2,
  temperature: 7.65244455,
};
/** Open ground of the ex27 fire tests: bed site A within reach of STAND on a calm dry night. */
const STAND = { x: 40.6, y: 3.1 };
const A = { x: 40, y: 2.5 };
const AWAY = { x: 38.9, y: 6.91 };
const CALM = 100;
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const BRANCH = 'forest-branch-2';
const AT_BRANCH = { x: 39.2, y: 10.6 };
const SAND = 'forest-sand-2';
const AT_SAND = { x: 23.6, y: 9.3 };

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
const actor = (w: V7World, who = 'wren'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const place = (w: V7World, p: V7Point, who = 'wren') => {
  actor(w, who).position = { ...p };
  return w;
};
const mine = (w: V7World, tick: number, who = 'wren'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.tick >= tick && MINE.has(e.type));
const one = (w: V7World, tick: number, type: string, who = 'wren') => {
  const e = mine(w, tick, who).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round, who = 'wren') => {
  expect(r.outcomes[who]?.success, r.outcomes[who]?.reason).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const fire = (mode: string, args: V7Data = {}): V7Action => ({
  interface: FIRE,
  args: { mode, ...args },
});
const str = (v: unknown): string =>
  typeof v === 'string' ? v : JSON.stringify(v);
const residues = (w: V7World): V7Object[] =>
  w.objects.filter((o) => o.kind === KIND);
const residue = (o: V7Object) => o.data.friction as V7Data;
const lot = (
  idOf: string,
  quantity: number,
  p: V7Point,
  owner = 'wren',
): V7Stack => ({
  id: idOf,
  resource: 'branch',
  quantity,
  quantityTenths: Math.round(quantity * 10),
  position: { ...p },
  owner,
  origin: 'forest-branch-1',
  harvestedAt: 100,
});
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const LEARNED = (() => {
  let w = installed();
  for (let i = 0; i < 2; i++)
    w = ok(step(w, { wren: { interface: 'learn', args: { ability: id } } }));
  return w;
})();
/** A Wren-like person at round 152: nine whole branch lots where hers lie, the 0.6 sample, Ivo
 * beside her, rain and cold as archived. */
const WREN152 = (() => {
  const w = v7Clone(LEARNED);
  w.tick = 152;
  w.time = 525;
  place(w, WREN_PLACE);
  place(w, IVO_PLACE, 'ivo');
  Object.assign(actor(w).vitals, ROUND152);
  for (let i = 1; i <= 9; i++)
    w.stacks.push(lot(`lot-branch-${String(i)}`, 1, LOTS_PLACE));
  w.stacks.push(lot('lot-sample', 0.6, SAMPLE_PLACE));
  return w;
})();
/** The same person beside two of her lots with Ivo away and a body of 9. */
const BESIDE = (() => {
  const w = v7Clone(WREN152);
  place(w, LOTS_PLACE);
  place(w, { x: 36, y: 30 }, 'ivo');
  actor(w).vitals.temperature = 9;
  return w;
})();
const beside = () => v7Clone(BESIDE);
const PAIR = { rubbing: 'lot-branch-1', base: 'lot-branch-2' };
const CONFIRM = { confirm: ['lot-branch-1', 'lot-branch-2'], maxWearKg: 0.002 };
const rubArgs = (effort: number, extra: V7Data = {}) => ({
  ...PAIR,
  effort,
  ...CONFIRM,
  ...extra,
});

/** A refusal before any cost: the round passes as an idle one would. */
function refused(w: V7World, action: V7Action, why: RegExp, who = 'wren') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(why);
  expect(r.outcomes[who]?.reason).toMatch(/Nothing was spent/);
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world, who).extensionState[STATE]).toEqual(
    actor(idle, who).extensionState[STATE],
  );
  expect(mine(r.world, w.tick, who)).toEqual([]);
  return r.outcomes[who]?.reason ?? '';
}

const T0 = installed().time;
/** Edda learns this operation and tend-small-warming-fire, gathers grass, branch and sand with
 * the existing gather and prepares her own bed at A with 2.4 kg of sand set aside; two branch
 * test lots lie at STAND; Rook and Tarn stand away; calm and dry. */
const READY = (() => {
  let w = installed();
  for (const ability of [FIRE, id])
    for (let i = 0; i < 2; i++)
      w = ok(
        step(w, { edda: { interface: 'learn', args: { ability } } }),
        'edda',
      );
  for (const [p, target, quantity] of [
    [AT_GRASS, GRASS, 2],
    [AT_BRANCH, BRANCH, 2],
    [AT_SAND, SAND, 2],
  ] as const)
    w = ok(
      step(place(w, p, 'edda'), {
        edda: { interface: 'gather', args: { target, quantity } },
      }),
      'edda',
    );
  const item = (resource: string) =>
    w.stacks.find(
      (s) => s.owner === 'edda' && s.resource === resource && !s.reservedFor,
    )?.id ?? '';
  const calm = () => {
    Object.assign(actor(w, 'edda').vitals, { energy: 40, temperature: 22 });
    place(w, AWAY, 'rook');
    place(w, { x: 44, y: 6 }, 'tarn');
    w.time = T0 + CALM;
    place(w, STAND, 'edda');
  };
  calm();
  w = ok(step(w, { edda: fire('inspect', { ...A }) }), 'edda');
  w = ok(
    step(w, {
      edda: fire('prepare', {
        ...A,
        use: 'tinder',
        item: item('dry-grass'),
        quantity: 1,
      }),
    }),
    'edda',
  );
  w = ok(step(w, { edda: fire('resume') }), 'edda');
  const target = w.objects.find((o) => o.kind === 'small-warming-fire')?.id;
  w = ok(
    step(w, {
      edda: fire('prepare', {
        target: target ?? '',
        use: 'fuel',
        item: item('branch'),
        quantity: 1,
      }),
    }),
    'edda',
  );
  w = ok(
    step(w, {
      edda: fire('prepare', {
        target: target ?? '',
        use: 'cover',
        item: item('sand'),
        quantity: 1.5,
      }),
    }),
    'edda',
  );
  w = ok(step(w, { edda: fire('resume') }), 'edda');
  calm();
  w.stacks.push(lot('edda-rub', 1, STAND, 'edda'));
  w.stacks.push(lot('edda-base', 1, STAND, 'edda'));
  return w;
})();
const bedOf = (w: V7World) =>
  w.objects.find((o) => o.kind === 'small-warming-fire')?.id ?? '';
const EDDA = {
  rubbing: 'edda-rub',
  base: 'edda-base',
  confirm: ['edda-rub', 'edda-base'],
  maxWearKg: 0.002,
};

describe('bounded friction ignition in ex27', () => {
  it('is registered as scoped[28] for long-ex27 with new names, learning 2, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[28]).toBe(pkg);
    expect(scoped[27]?.id).toBe('bounded-local-thermal-protection');
    expect(scoped.slice(0, 28)).toEqual(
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
      'assess-friction-ignition@1',
      'tend-small-warming-fire@1',
      'small-combustion-source@1',
      'percussion-fire-start@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    expect(pkg.reuse?.description).toMatch(/no ability is granted/);
    expect(pkg.events).toEqual(EVENTS);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Bounded friction ignition',
      learning: 2,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'friction-ignition-rubbed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'quote',
      'rub',
      'transfer',
      'measure',
      'resume',
      'cancel',
    ]);
    expect(ability.references).toMatchObject({
      rubbing: 'optional-owned',
      base: 'optional-owned',
      target: 'optional-exact-visible',
    });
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
    expect(V7_PACKAGES[169]?.id).toBe('bounded-local-thermal-protection');
    expect(V7_PACKAGES[170]).toBe(pkg);
    expect(digest(170)).toBe(EXISTING_DIGEST);
    expect(digest(169)).toBe(PROTECTION_DIGEST);
  });

  it('is learned in two rounds without study energy and cannot be used before', () => {
    const w = installed(),
      before = step(w, { wren: act('quote') });
    expect(before.outcomes.wren?.success).toBe(false);
    let g = w;
    for (let i = 0; i < 2; i++) {
      const idle = step(g).world,
        r = step(g, { wren: { interface: 'learn', args: { ability: id } } });
      expect(actor(r.world).vitals.energy).toBe(actor(idle).vitals.energy);
      g = r.world;
      expect(actor(g).mastered.includes(id)).toBe(i === 1);
    }
    expect(actor(LEARNED).mastered).not.toContain(FIRE);
  });

  it("quotes Wren's round-152 lots, reach, parameters and the missing conditions for 0.2 energy, moving nothing", () => {
    const w = v7Clone(WREN152);
    const r = step(w, {
        wren: act('quote', {
          rubbing: 'lot-sample',
          base: 'lot-branch-1',
          effort: 0.5,
          target: '',
        }),
      }),
      idle = step(w).world;
    const g = ok(r),
      e = one(g, w.tick, 'friction-ignition-quoted');
    expect(actor(g).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.2,
      8,
    );
    expect(g.stacks).toEqual(idle.stacks);
    expect(residues(g)).toEqual([]);
    const lots = e.data.lots as V7Data[];
    expect(lots).toHaveLength(10);
    const sample = lots.find((l) => l.item === 'lot-sample');
    expect(sample).toMatchObject({
      quantity: 0.6,
      inReach: false,
      wholeUnits: false,
      waterShare: 0.5,
      rubbing: 'fits',
    });
    expect(Number(sample?.distance)).toBeCloseTo(1.2225, 3);
    expect(lots.find((l) => l.item === 'lot-branch-1')).toMatchObject({
      quantity: 1,
      inReach: false,
      wholeUnits: true,
      pieceKg: 1.1,
    });
    const resin = (e.data.visibleLeads as V7Data[]).find(
      (l) => l.object === 'forest-resin-0',
    );
    expect(resin?.status).toMatch(/not owned, not verified tinder/);
    const params = e.data.parameters as V7Data;
    for (const k of ['effort', 'friction', 'wear', 'ember', 'unresolved'])
      expect(params[k]).toBeDefined();
    expect(str(params.unresolved)).toMatch(/sustained-oxidation/);
    const trial = e.data.trial as V7Data;
    expect(trial.quote).toMatchObject({
      effort: 0.5,
      handWorkJ: 10800,
      contactWorkJ: 8100,
      rubSeconds: 540,
    });
    const failed = (trial.failedNow as string[]).join('; ');
    expect(failed).toMatch(/lot-sample lies 1\.22\d* m away/);
    expect(failed).toMatch(/lot-branch-1 lies 4\.79\d* m away/);
    expect(failed).toMatch(/Ivo/);
    expect((trial.emberCapableMissing as string[]).join('; ')).toMatch(
      /prepared unlit outdoor bed/,
    );
    expect(e.data).toMatchObject({ reward: 'none', workPaid: 0.2 });
  });

  it('applies the contact model: work bound per paid energy, heat allocation, conserved wear and moisture, labelled units', () => {
    const w = beside();
    const before = w.stacks.find((s) => s.id === 'lot-branch-2');
    const r = step(w, { wren: act('rub', rubArgs(0.5)) }),
      idle = step(w).world;
    const g = ok(r),
      e = one(g, w.tick, 'friction-ignition-rubbed');
    expect(actor(g).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.5,
      8,
    );
    const contact = e.data.contact as V7Data;
    expect(contact.handWorkJ).toBe(10800);
    expect(contact.boundJ).toBe(0.5 * 21600);
    expect(Number(contact.contactWorkJ)).toBeLessThan(Number(contact.boundJ));
    expect(contact).toMatchObject({ normalForceN: 40, rubSeconds: 540 });
    expect(Number(contact.slidingDistanceM)).toBeGreaterThan(0);
    const heat = e.data.heat as V7Data;
    const parts = ['toPiecesJ', 'toAirJ', 'evaporationJ', 'vapourSensibleJ']
      .map((k) => Number(heat[k]))
      .concat(Number(heat.storedJ), Number(heat.residualJ));
    expect(parts.reduce((n, x) => n + x, 0)).toBeCloseTo(
      Number(heat.contactJ),
      4,
    );
    for (const k of ['toPiecesJ', 'toAirJ', 'evaporationJ'])
      expect(Number(heat[k])).toBeGreaterThan(0);
    expect(Math.abs(Number(heat.residualJ))).toBeLessThan(
      0.05 * Number(heat.contactJ),
    );
    expect(heat.handLossJ).toBe(10800 - 8100);
    const wear = e.data.wear as V7Data,
      moisture = e.data.moisture as V7Data,
      res = e.data.residue as V7Data;
    expect(Number(wear.totalKg)).toBeCloseTo(8100 / 10_800_000, 8);
    expect(Number(wear.baseKg)).toBeCloseTo(3 * Number(wear.rubbingKg), 8);
    // Worn wet mass = dust solids + dust water + dust vapour; the dust carries the pieces' water.
    const dustVapour =
      Number(moisture.vapourKg) - Number(moisture.layerWaterLostKg);
    expect(Number(res.solidsKg) + Number(res.waterKg) + dustVapour).toBeCloseTo(
      Number(wear.totalKg),
      8,
    );
    // The pieces' total mass falls by exactly the wear plus the boiled track water.
    const kg = (world: V7World, ids: string[]) =>
      world.stacks
        .filter((s) => ids.includes(s.id))
        .reduce((n, s) => n + s.quantity * (s.physical?.unitMass ?? 1.1), 0);
    const returned = e.data.returned as string[];
    expect(kg(g, returned)).toBeCloseTo(
      2.2 - Number(wear.totalKg) - Number(moisture.layerWaterLostKg),
      8,
    );
    expect(before?.quantity).toBe(1);
    expect(g.stacks.find((s) => s.id === 'lot-branch-2')).toBeUndefined();
    for (const s of g.stacks.filter((s) => returned.includes(s.id))) {
      expect(s.owner).toBe('wren');
      expect(s.reservedFor).toBeUndefined();
    }
    expect(str(e.data.label)).toMatch(/modelled, not observed/);
    const [o] = residues(g);
    expect(o?.id).toBe(res.id);
    expect(o?.spatial.x).toBeCloseTo(LOTS_PLACE.x, 8);
    expect(residue(o as V7Object).owner).toBe('wren');
  });

  it('enforces the conservative below-ember bound without a bed and states the cap, refusing before cost', () => {
    const w = beside();
    const why = refused(w, act('rub', rubArgs(1)), /below-ember trial/);
    expect(why).toMatch(/effort at most 0\.\d+ here/);
    expect(why).toMatch(/300 C limit/);
    const r = ok(step(w, { wren: act('rub', rubArgs(0.3)) }));
    const e = one(r, w.tick, 'friction-ignition-rubbed');
    expect(str(e.data.safety)).toMatch(
      /below-ember: effort 0\.3 within the cap/,
    );
    const t = e.data.temperatures as V7Data;
    expect(Number(t.peakC)).toBeLessThan(300);
    expect(e.data.ember).toMatchObject({ formed: false });
  });

  it('refuses ignition-capable rubbing under rain above 0.15 and without bed safety, never renaming it a test', () => {
    // Where Wren stands, beside the visible resin lead, with two lots brought into reach.
    const w = beside();
    place(w, WREN_PLACE);
    for (const s of w.stacks.filter(
      (s) => s.id in { 'lot-branch-1': 1, 'lot-branch-2': 1 },
    ))
      s.position = { ...WREN_PLACE };
    const why = refused(
      w,
      act('rub', rubArgs(0.3, { target: 'forest-resin-0' })),
      /rain at most 0\.15 \(now 0\.8\)/,
    );
    expect(why).toMatch(
      /forest-resin-0 is not a bed of tend-small-warming-fire/,
    );
    expect(why).toMatch(/not renamed as a test/);
  });

  it('forms no ember even with every bed and weather check held: sustained oxidation is unresolved', () => {
    const w = v7Clone(READY),
      bed = bedOf(w);
    const r = step(w, {
      edda: act('rub', { ...EDDA, effort: 1, target: bed }),
    });
    const g = ok(r, 'edda'),
      e = one(g, w.tick, 'friction-ignition-rubbed', 'edda');
    expect(str(e.data.safety)).toMatch(/ember-capable/);
    const ember = e.data.ember as V7Data;
    expect(ember.formed).toBe(false);
    expect((ember.checks as V7Data).sustainedOxidation).toBe('unresolved');
    expect(str(e.data.outcome)).toMatch(/sustainedOxidation \(unresolved\)/);
    const o = residues(g)[0];
    expect(residue(o as V7Object).ember).toBeNull();
    expect((e.data.visual as V7Data).flame).toBe(false);
    // The bed is untouched: not lit, not covered.
    const b = g.objects.find((x) => x.id === bed);
    expect(b?.visual.state).toBe('prepared-unlit');
    // Above the 0.65 wind limit the same step is refused before cost.
    const windy = v7Clone(READY);
    let t = windy.time;
    const wind = (x: number) =>
      0.5 + 0.5 * Math.sin(x / 53 + (windy.config.seed % 7));
    while (wind(t) <= 0.7) t += 1;
    windy.time = t;
    refused(
      windy,
      act('rub', { ...EDDA, effort: 1, target: bed }),
      /wind at most 0\.65|wind/,
      'edda',
    );
  });

  it('wears whole units or the sample only when named and confirmed with a sufficient maximum, and needs two lots', () => {
    const w = beside();
    refused(
      w,
      act('rub', { ...PAIR, effort: 0.3 }),
      /confirm naming lot-branch-1 \(a whole unit\)/,
    );
    refused(
      w,
      act('rub', {
        ...PAIR,
        effort: 0.3,
        confirm: ['lot-branch-1'],
        maxWearKg: 1,
      }),
      /confirm naming lot-branch-2/,
    );
    refused(
      w,
      act('rub', rubArgs(0.3, { maxWearKg: 0.0001 })),
      /maxWearKg at least the quoted 0\.00045 kg/,
    );
    refused(
      w,
      act('rub', rubArgs(0.3, { base: 'lot-branch-1' })),
      /two different lots/,
    );
    const s = v7Clone(w);
    place(s, SAMPLE_PLACE);
    refused(
      s,
      act('rub', rubArgs(0.3, { rubbing: 'lot-sample' })),
      /confirm naming lot-sample/,
    );
  });

  it('refuses before cost at body below 7, a predicted crossing, health below 20, low energy, out of reach or with someone close', () => {
    const w = beside();
    const cold = v7Clone(w);
    actor(cold).vitals.temperature = 6.9;
    refused(cold, act('rub', rubArgs(0.3)), /body at least 7 and below 34/);
    const edge = v7Clone(w);
    actor(edge).vitals.temperature = 7.01;
    refused(
      edge,
      act('rub', rubArgs(0.3)),
      /next ordinary update predicted at 7 or above/,
    );
    const hurt = v7Clone(w);
    actor(hurt).vitals.health = 19;
    refused(hurt, act('rub', rubArgs(0.3)), /health at least 20/);
    const tired = v7Clone(w);
    actor(tired).vitals.energy = 15.2;
    refused(tired, act('rub', rubArgs(0.3)), /15 energy kept/);
    refused(
      v7Clone(WREN152),
      act('rub', rubArgs(0.3)),
      /beyond your 0\.87 m reach/,
    );
    const close = v7Clone(w);
    place(close, { x: LOTS_PLACE.x + 0.5, y: LOTS_PLACE.y }, 'ivo');
    refused(close, act('rub', rubArgs(0.3)), /nobody within .* \(Ivo/);
    refused(w, act('rub', { ...PAIR, ...CONFIRM }), /effort, the energy debit/);
  });

  it('cools hot dust through ordinary rounds after stop and cancel, keeps no open labour, and adds no body heat', () => {
    const w = beside();
    const r = step(w, { wren: act('rub', rubArgs(0.8)) }),
      idle = step(w).world;
    let g = ok(r);
    // No exertion or contact heat reaches the body: the same body as an idle round.
    expect(actor(g).vitals.temperature).toBe(actor(idle).vitals.temperature);
    const o = residues(g)[0] as V7Object,
      t0 = Number(residue(o).temperature);
    const e = one(g, w.tick, 'friction-ignition-rubbed');
    expect((e.data.body as V7Data).externalHeat).toBe(0);
    expect(g.stacks.some((s) => s.reservedFor)).toBe(false);
    const tick = g.tick;
    g = ok(step(g, { wren: act('cancel') }));
    expect(one(g, tick, 'friction-ignition-ended').data.cause).toBe('cancel');
    expect((actor(g).extensionState[STATE] as V7Data).open).toBe(false);
    for (let i = 0; i < 3; i++) g = step(g).world;
    const after = residue(residues(g)[0] as V7Object);
    expect(Number(after.lastTick)).toBeGreaterThan(tick + 1);
    const air = Number((e.data.temperatures as V7Data).airC);
    expect(Math.abs(Number(after.temperature) - air)).toBeLessThanOrEqual(
      Math.abs(t0 - air) + 1,
    );
    expect(after.state).toBe('worn-dust');
    refused(g, act('cancel'), /No trial series/);
  });

  it('resumes only with fresh checks and confirmation, and ends at death without refund while dust keeps cooling', () => {
    let g = ok(step(beside(), { wren: act('rub', rubArgs(0.3)) }));
    const last = (actor(g).extensionState[STATE] as V7Data).last as V7Data;
    const ids = [
      str((last.rubbing as V7Data).item),
      str((last.base as V7Data).item),
    ];
    refused(g, act('resume'), /confirm naming/);
    const injured = v7Clone(g);
    actor(injured).vitals.health -= 1;
    refused(
      injured,
      act('resume', { confirm: ids, maxWearKg: 0.002 }),
      /no injury since your last trial round/,
    );
    const tick = g.tick;
    g = ok(
      step(g, { wren: act('resume', { confirm: ids, maxWearKg: 0.002 }) }),
    );
    expect(one(g, tick, 'friction-ignition-rubbed').data.mode).toBe('resume');
    expect(residues(g)).toHaveLength(2);
    const energy = actor(g).vitals.energy;
    pkgOf().onDeath?.(g, actor(g));
    expect(one(g, tick, 'friction-ignition-ended').data.cause).toBe('death');
    expect(actor(g).vitals.energy).toBe(energy);
    const n = g.events.length;
    pkgOf().onDeath?.(g, actor(g));
    expect(g.events.length).toBe(n);
    const before = residues(g).map((o) => residue(o).lastTick);
    g = step(g).world;
    expect(residues(g).map((o) => residue(o).lastTick)).not.toEqual(before);
  });

  it('transfers an existing ember into the prepared bed, moving its mass and heat once, and lets it decay; the bed is not lit', () => {
    let w = ok(
      step(v7Clone(READY), {
        edda: act('rub', { ...EDDA, effort: 0.5 }),
      }),
      'edda',
    );
    const bed = bedOf(w);
    refused(
      w,
      act('transfer', {
        residue: residues(w)[0]?.id ?? '',
        target: bed,
        effort: 0.1,
      }),
      /an ember in/,
      'edda',
    );
    // Fixture: no material represents sustained oxidation, so no trial makes an ember; one is
    // placed in the dust to check that transfer moves it rather than copies or resets it.
    const src = residues(w)[0] as V7Object,
      r = residue(src);
    const solids = Number(r.solidsKg),
      cap = 1500 * solids;
    r.temperature = 420;
    r.ember = {
      massKg: solids,
      waterKg: 0,
      temperature: 420,
      capacity: cap,
      conductance: 0.0001,
      energyJ: cap * 400,
      formedAt: w.tick,
    };
    r.capacity = cap;
    w = v7Clone(w);
    const tick = w.tick;
    const g = ok(
      step(w, {
        edda: act('transfer', { residue: src.id, target: bed, effort: 0.1 }),
      }),
      'edda',
    );
    const e = one(g, tick, 'friction-ignition-transferred', 'edda');
    expect(e.data.massKg).toBe(solids);
    // The ember's own record moved: its heat content is not reset, only cooled in the carry.
    expect(e.data.energyBeforeJ).toBe(cap * 400);
    const moved0 = residue(
      g.objects.find((o) => o.id === e.data.moved) as V7Object,
    );
    expect(Number(e.data.lostJ)).toBeCloseTo(
      cap * (420 - Number(moved0.temperature)),
      6,
    );
    expect(Number(e.data.lostJ)).toBeGreaterThan(0);
    const left = residue(g.objects.find((o) => o.id === src.id) as V7Object);
    expect(left.ember).toBeNull();
    expect(left.solidsKg).toBe(0);
    const moved = g.objects.find((o) => o.id === e.data.moved) as V7Object;
    expect(residue(moved).inBed).toBe(bed);
    expect(residue(moved).solidsKg).toBe(solids);
    expect(e.description).toMatch(/not ignition/);
    expect(g.objects.find((o) => o.id === bed)?.visual.state).toBe(
      'prepared-unlit',
    );
    let h = g;
    for (
      let i = 0;
      i < 4 &&
      residue(h.objects.find((o) => o.id === moved.id) as V7Object).ember;
      i++
    )
      h = step(h).world;
    expect(
      residue(h.objects.find((o) => o.id === moved.id) as V7Object).ember,
    ).toBeNull();
    expect(
      h.events.some(
        (x) =>
          x.type === 'friction-ignition-cooled' && x.data.emberEnded === true,
      ),
    ).toBe(true);
  });

  it('measures its own dust for 0.2 energy with body baseline and no external heat, and refuses with none in reach', () => {
    refused(beside(), act('measure'), /none of your friction dust/);
    let g = ok(step(beside(), { wren: act('rub', rubArgs(0.3)) }));
    const tick = g.tick,
      energy = actor(g).vitals.energy;
    g = ok(step(g, { wren: act('measure') }));
    const e = one(g, tick, 'friction-ignition-measured');
    expect((e.data.residues as V7Data[])[0]).toMatchObject({
      label: 'masses from the ledger; temperatures modelled',
      ember: false,
    });
    expect(e.data.body).toMatchObject({ externalHeat: 0 });
    expect(actor(g).vitals.energy).toBeLessThan(energy - 0.19);
  });

  it('emits only declared events with complete metadata, no reward, no qualified flag and no excluded word', () => {
    let w = beside();
    const events: V7Event[] = [];
    for (const action of [
      act('quote', rubArgs(0.3)),
      act('rub', rubArgs(0.3)),
      act('measure'),
      act('cancel'),
    ]) {
      const tick = w.tick;
      w = ok(step(w, { wren: action }));
      events.push(...mine(w, tick));
    }
    w = step(w).world;
    expect(events.map((e) => e.type)).toEqual([
      'friction-ignition-quoted',
      'friction-ignition-rubbed',
      'friction-ignition-measured',
      'friction-ignition-ended',
    ]);
    for (const e of events) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({ operation: id, actor: 'wren' });
      expect(typeof e.data.tick).toBe('number');
      expect(e.data.qualified).toBeUndefined();
      const text = `${e.description} ${JSON.stringify(e.data)}`;
      expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
      expect(text).not.toMatch(EXTRA_EXCLUDED);
      expect(text).not.toMatch(MENTION);
    }
    const rubbed = events[1] as V7Event;
    expect(rubbed.data).toMatchObject({
      participants: [],
      mode: 'rub',
      workPaid: 0.3,
      reward: 'none',
      revision: REVISION,
    });
    expect(rubbed.data.site).toBeDefined();
    expect(rubbed.data.sources).toEqual(['lot-branch-1', 'lot-branch-2']);
    expect(rubbed.data.visual).toMatchObject({
      rubbing: true,
      ember: false,
      flame: false,
    });
    expect((rubbed.data.evidence as V7Data).new).toBe(true);
    // The experience decision: no rule of its own and no practice milestone.
    expect(
      w.events.filter(
        (e) =>
          (e.type === 'practice-confirmed' && e.data.ability === id) ||
          (e.type === 'information-confirmed' &&
            str(e.data.key).startsWith(id)),
      ),
    ).toEqual([]);
    const o = residues(w)[0] as V7Object;
    expect(o.visual.component).toBe(KIND);
    expect(JSON.stringify(o.visual)).not.toMatch(/hardness|flexib|smoulder/);
  });
});
