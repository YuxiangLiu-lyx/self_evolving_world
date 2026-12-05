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
  V7Stack,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'prepare-insulating-material';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'insulating-material-inspected',
  'insulating-material-contact',
  'insulating-material-separation',
  'insulating-material-progress',
  'insulating-material-failure',
  'insulating-material-completion',
  'insulating-material-cancelled',
  'insulating-material-stopped',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 159 packages registered before development-19. */
const EXISTING_DIGEST =
  'bf48f3f47ac038d9ac7ba7083d94ebff3de080bda372641e3ae045f6b35b23cb';
/** The same map over the first 158, as asserted by mobilize-physiological-reserves@1. */
const RESERVE_DIGEST =
  '384785a6c2130dcf353e1cc65fd64d1207ca09ca6f1fdd894e6703fb39bf2b97';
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
];
/** Wren's reviewed round-138 vitals; the tests place her beside a source. */
const ROUND138 = {
  health: 100,
  energy: 39.4,
  satiety: 53.7,
  temperature: 9.834,
};
const VINE = 'forest-vine-0';
const GRASS = 'forest-dry-grass-2';
const BARK = 'forest-bark-0';
const BRANCHES = [
  'item-62-wren-1063',
  'item-63-wren-1079',
  'item-64-wren-1104',
  'item-66-wren-1145',
  'item-67-wren-1170',
];
const BRANCH = 'item-62-wren-1063';
/** Daylight, as in the examine-material-by-hand@1 tests. */
const NOON = 176;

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
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'wren' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const last = (w: V7World, type: string): V7Event => {
  const e = mine(w)
    .filter((e) => e.type === type)
    .at(-1);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.wren?.success, r.outcomes.wren?.reason).toBe(true);
  expect(r.outcomes.wren?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, extra: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...extra },
});
const energy = (w: V7World) => actor(w).vitals.energy;
const object = (w: V7World, oid: string) => {
  const o = w.objects.find((o) => o.id === oid);
  if (!o) throw new Error(`Missing ${oid}.`);
  return o;
};
const stack = (w: V7World, sid: string): V7Stack => {
  const s = w.stacks.find((s) => s.id === sid);
  if (!s) throw new Error(`Missing ${sid}.`);
  return s;
};
const job = (w: V7World) => actor(w).extensionState[STATE] as V7Data;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const lotOf = (w: V7World) =>
  str((last(w, 'insulating-material-contact').data.extraction as V7Data).to);
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Total tenths of a material from a source: what it still holds plus every lot taken. */
const tenths = (w: V7World, source: string) =>
  Math.round(Number(object(w, source).data.stock) * 10) +
  w.stacks
    .filter((s) => s.origin === source)
    .reduce((n, s) => n + Math.round(s.quantity * 10), 0);

/** Wren studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { wren: LEARN });
  expect(r.outcomes.wren?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Wren with her reviewed vitals and five owned branches, placed beside a source. */
function wrenAt(source: string) {
  const w = v7Clone(STUDIED),
    a = actor(w),
    o = object(w, source),
    edge = o.spatial.shape.kind === 'circle' ? o.spatial.shape.radius : 0;
  w.time = NOON;
  // Just outside the source's body, well within arm's reach of its edge.
  a.position = { x: o.spatial.x - edge - a.radius - 0.1, y: o.spatial.y };
  Object.assign(a.vitals, ROUND138);
  w.stacks = w.stacks.filter((s) => s.owner !== 'wren');
  for (const sid of BRANCHES)
    w.stacks.push({
      id: sid,
      resource: 'branch',
      quantity: 1,
      quantityTenths: 10,
      owner: 'wren',
      position: { ...a.position },
      origin: 'forest-branch-1',
    });
  return w;
}
/** A refused attempt spends nothing and leaves the world as an idle round would. */
function free(w: V7World, action: V7Action, why: RegExp) {
  const r = step(w, { wren: action }),
    idle = step(w).world;
  expect(r.outcomes.wren?.success).toBe(false);
  expect(r.outcomes.wren?.reason).toMatch(why);
  expect(r.outcomes.wren?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual(types(idle));
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  expect(actor(r.world).extensionState[STATE]).toEqual(
    actor(idle).extensionState[STATE],
  );
  return r.world;
}

describe('inspecting and preparing loose insulating material in ex27', () => {
  it('is registered after mobilize-physiological-reserves@1 for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[17]).toBe(pkg);
    expect(scoped.slice(0, 18)).toEqual([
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
      'gather',
      'place-thermal-insulation@1',
      'separate-accessible-bark@1',
      'examine-material-by-hand@1',
      'controlled-exertion@1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'layerUnsuitable',
      'layerBand',
      'LAYER',
      'handExaminationPreview',
      'v7Spend',
      'openRemember',
      'forestEvent',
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
      references: { target: 'optional-exact-visible' },
      dependencies: { abilities: [], resources: [], knowledge: [] },
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual([
      'inspect',
      'sample',
      'separate',
      'resume',
      'cancel',
    ]);
    expect(props.quantity).toEqual({ type: 'number', minimum: 0, maximum: 1 });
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
    // Every package registered before development-19, by id@version, is byte-identical.
    const digest = (list: V7Package[]) =>
      sha(
        Object.fromEntries(
          list
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    expect(existing).toHaveLength(159);
    expect(existing.at(-1)?.id).toBe('mobilize-physiological-reserves');
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 158))).toBe(RESERVE_DIGEST);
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

  it('takes one study round at no energy and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { wren: act('inspect', { target: VINE }) });
    expect(early.outcomes.wren?.success).toBe(false);
    expect(early.outcomes.wren?.reason).toMatch(/master/i);
    expect(energy(early.world)).toBe(energy(step(g).world));
    const learned = step(g, { wren: LEARN });
    expect(learned.outcomes.wren?.success).toBe(true);
    expect(learned.world.tick).toBe(g.tick + 1);
    expect(actor(learned.world).mastered).toContain(id);
    expect(energy(learned.world)).toBe(energy(step(g).world));
  });

  it('inspects a reachable vine for 0.2 energy in one round: represented facts, unknowns unresolved, nothing touched, taken or reserved', () => {
    const w = wrenAt(VINE),
      idle = step(w).world,
      r = ok(step(w, { wren: act('inspect', { target: VINE }) }));
    expect(r.tick).toBe(w.tick + 1);
    expect(energy(r)).toBeCloseTo(energy(idle) - 0.2, 8);
    expect(r.stacks).toEqual(idle.stacks);
    expect(r.objects).toEqual(idle.objects);
    expect(types(r)).toEqual(['insulating-material-inspected']);
    const e = last(r, 'insulating-material-inspected');
    expect(e.target).toBe(VINE);
    expect(e.data).toMatchObject({
      actor: 'wren',
      mode: 'inspect',
      paidEnergy: 0.2,
      sampledKg: 0,
      processedKg: 0,
      reserved: [],
      reward: 'none',
      measured: {
        target: VINE,
        targetKind: 'object',
        targetRevision: 'foundation-forest@1',
        stock: 12,
        material: 'vine',
        unitMassKg: 0.5,
        tenthKg: 0.05,
        stepTenths: 2,
        waterShare: 0.7,
        moistureBand: 'damp',
        handSeparation: 'pliable',
        insulatingEffect: 'unresolved: not tested',
      },
      visual: { fibreShown: false, coverShown: false, warmthShown: false },
    });
    const measured = e.data.measured as V7Data;
    expect(str(measured.placeThermalInsulation)).toMatch(
      /not loose plant fibre/,
    );
    expect(measured.hardness).toBeUndefined();
    expect(str(measured.moistureEvidence)).toMatch(/not represented/);
    expect((e.data.unknown as string[]).join(' ')).toMatch(/fibre content/);
    expect(actor(r).memory.knowledge?.[`${VINE}:${id}:look`]).toBeDefined();
    // Inspect needs 10.2 energy.
    const low = v7Clone(w);
    actor(low).vitals.energy = 10.1;
    free(low, act('inspect', { target: VINE }), /below 10.2/);
  });

  it("treats Wren's own place as a remote sighting: the vine 4.7 m away is refused before any cost", () => {
    const w = v7Clone(STUDIED),
      a = actor(w);
    w.time = NOON;
    a.position = { x: 33.5, y: 28.5 };
    Object.assign(a.vitals, ROUND138);
    free(
      w,
      act('inspect', { target: VINE }),
      /beyond arm's reach: a sighting from afar is only a dated lead/,
    );
    free(
      w,
      act('sample', { target: VINE, quantity: 0.1 }),
      /beyond arm's reach/,
    );
    expect(actor(w).position).toEqual({ x: 33.5, y: 28.5 });
  });

  it('samples at most 0.1 kg a round from a live source, conserving source, mass and water, pausing between steps and resuming without recharging', () => {
    const w = wrenAt(VINE),
      idle = step(w).world;
    expect(tenths(w, VINE)).toBe(120);
    const s1 = ok(
      step(w, { wren: act('sample', { target: VINE, quantity: 0.3 }) }),
    );
    expect(energy(s1)).toBeCloseTo(energy(idle) - 0.5, 8);
    expect(actor(s1).position).toEqual(actor(w).position);
    expect(object(s1, VINE).data.stock).toBe(11.8);
    expect(tenths(s1, VINE)).toBe(120);
    expect(types(s1)).toEqual([
      'insulating-material-contact',
      'insulating-material-progress',
    ]);
    const c1 = last(s1, 'insulating-material-contact');
    expect(c1.target).toBe(VINE);
    expect(c1.data).toMatchObject({
      actor: 'wren',
      mode: 'sample',
      status: 'paused',
      target: VINE,
      targetRevision: 'foundation-forest@1',
      sampledKg: 0.1,
      processedKg: 0,
      requestedKg: 0.3,
      remainingKg: 0.2,
      paidEnergy: 0.5,
      steps: 1,
      outcome: 'sampled',
      reward: 'none',
      measured: { hardness: 1, flexibility: 9, waterShare: 0.7 },
      extraction: {
        from: VINE,
        origin: VINE,
        tenths: 2,
        massKg: 0.1,
        waterKg: 0.07,
        drySolidsKg: 0.03,
        sourceBefore: 12,
        sourceAfter: 11.8,
        lotQuantity: 0.2,
      },
    });
    const extraction = c1.data.extraction as V7Data;
    expect(Number(extraction.massKg)).toBeLessThanOrEqual(0.1);
    expect(str(extraction.placeThermalInsulation)).toMatch(
      /not loose plant fibre/,
    );
    const lotId = lotOf(s1);
    expect(stack(s1, lotId)).toMatchObject({
      resource: 'vine',
      quantity: 0.2,
      owner: 'wren',
      origin: VINE,
    });
    expect(stack(s1, lotId).processing).toBeUndefined();
    expect(job(s1)).toMatchObject({ status: 'paused', doneTenths: 2 });
    // Out of reach: resume is refused at no cost and the job stays paused.
    const away = v7Clone(s1);
    actor(away).position = { x: 33.5, y: 28.5 };
    free(away, act('resume'), /beyond arm's reach/);
    // A new job cannot open over a paused one.
    free(s1, act('sample', { target: VINE, quantity: 0.1 }), /is paused/);
    const idle2 = step(s1).world,
      s2 = ok(step(s1, { wren: act('resume') }));
    expect(energy(s2)).toBeCloseTo(energy(idle2) - 0.5, 8);
    expect(stack(s2, lotId).quantity).toBe(0.4);
    expect(object(s2, VINE).data.stock).toBe(11.6);
    expect(tenths(s2, VINE)).toBe(120);
    expect(job(s2)).toMatchObject({ paidEnergy: 1, steps: 2 });
    const s3 = ok(step(s2, { wren: act('resume') }));
    expect(stack(s3, lotId).quantity).toBe(0.6);
    expect(tenths(s3, VINE)).toBe(120);
    expect(job(s3)).toMatchObject({
      status: 'completed',
      paidEnergy: 1.5,
      steps: 3,
    });
    expect(last(s3, 'insulating-material-completion').data).toMatchObject({
      sampledKg: 0.3,
      remainingKg: 0,
      output: lotId,
    });
    // Nothing continues after the work stops.
    const later = step(step(s3).world).world;
    expect(stack(later, lotId).quantity).toBe(0.6);
    expect(types(later)).toEqual([]);
    free(s3, act('resume'), /No paused job/);
  });

  it('bounds every step to 0.1 kg in whole represented tenths per material, and contact-tests owned branches without extraction', () => {
    const grass = ok(
      step(wrenAt(GRASS), {
        wren: act('sample', { target: GRASS, quantity: 1 }),
      }),
    );
    const g = last(grass, 'insulating-material-contact').data
      .extraction as V7Data;
    expect(g).toMatchObject({ tenths: 10, massKg: 0.1, sourceAfter: 7 });
    // Dry grass is already loose fibre: its lot passes the unchanged layer checks.
    expect(g.placeThermalInsulation).toBe('its existing checks pass');
    const bark = ok(
      step(wrenAt(BARK), {
        wren: act('sample', { target: BARK, quantity: 1 }),
      }),
    );
    const b = last(bark, 'insulating-material-contact').data
      .extraction as V7Data;
    expect(b).toMatchObject({ tenths: 3, massKg: 0.09 });
    // A branch's smallest represented portion is 0.11 kg: unresolved before extraction.
    const w = wrenAt(VINE);
    const before = free(
      w,
      act('sample', { target: BRANCH, quantity: 0.1 }),
      /Unresolved before extraction: one represented tenth of branch is 0.11 kg/,
    );
    expect(stack(before, BRANCH).quantity).toBe(1);
    const idle = step(w).world,
      touched = ok(
        step(w, { wren: act('sample', { target: BRANCH, quantity: 0 }) }),
      );
    expect(energy(touched)).toBeCloseTo(energy(idle) - 0.5, 8);
    expect(touched.stacks).toEqual(idle.stacks);
    expect(last(touched, 'insulating-material-contact').data).toMatchObject({
      outcome: 'contact only',
      extraction: null,
      sampledKg: 0,
      measured: {
        hardness: 3,
        flexibility: 2,
        handSeparation: 'rigid',
        feel: 'rigid under the hands; it does not bend or come apart',
      },
    });
  });

  it('refuses physical steps before any cost below body 7, energy 11.5, health 20, for unknown conversion, ground items, ceilings or out of reach', () => {
    const base = wrenAt(VINE),
      at = (f: (a: V7Actor) => void) => {
        const w = v7Clone(base);
        f(actor(w));
        return w;
      };
    const sample = act('sample', { target: VINE, quantity: 0.1 });
    free(
      at((a) => (a.vitals.temperature = 6.99)),
      sample,
      /below 7, where cold damage has begun/,
    );
    free(
      at((a) => (a.vitals.energy = 11.4)),
      sample,
      /below 11.5/,
    );
    free(
      at((a) => (a.vitals.health = 19)),
      sample,
      /below 20/,
    );
    free(
      at((a) => (a.vitals.temperature = 6.99)),
      act('separate', { target: BRANCH }),
      /No bare-hand separation|below 7/,
    );
    // A material whose properties the world does not represent has no conversion to kg.
    const unknown = v7Clone(base),
      reed = unknown.resources.find((r) => r.id === 'reed');
    if (reed) delete reed.properties;
    unknown.stacks.push({
      id: 'item-wren-reed',
      resource: 'reed',
      quantity: 1,
      quantityTenths: 10,
      owner: 'wren',
      position: { ...actor(unknown).position },
      origin: 'forest-reed-0',
    });
    free(
      unknown,
      act('sample', { target: 'item-wren-reed', quantity: 0.1 }),
      /Unresolved before extraction: no represented mass/,
    );
    free(
      unknown,
      act('separate', { target: 'item-wren-reed' }),
      /Unresolved before any work/,
    );
    // Inspect needs light; hand work needs reach, not light.
    const dark = v7Clone(base);
    dark.time = STUDIED.time;
    free(dark, act('inspect', { target: VINE }), /low-light line/);
    const ground = v7Clone(base);
    ground.stacks.push({
      id: 'item-ground-vine',
      resource: 'vine',
      quantity: 1,
      owner: null,
      position: { ...actor(ground).position },
      origin: VINE,
    });
    free(
      ground,
      act('sample', { target: 'item-ground-vine', quantity: 0.1 }),
      /pickup takes it first/,
    );
    free(
      base,
      act('sample', { target: VINE, quantity: 0.1, maxEnergy: 0.4 }),
      /energy ceiling/,
    );
  });

  it('separates only by bare hands within represented resistance: a vine lot fails with a balanced ledger and stays vine; rigid and already-loose material are refused at no cost', () => {
    const w = wrenAt(VINE);
    const sampled = ok(
      step(w, { wren: act('sample', { target: VINE, quantity: 0.1 }) }),
    );
    const lotId = lotOf(sampled);
    const before = v7Clone(stack(sampled, lotId)),
      idle = step(sampled).world,
      r = ok(
        step(sampled, {
          wren: act('separate', { target: lotId, quantity: 0.1 }),
        }),
      );
    expect(energy(r)).toBeCloseTo(energy(idle) - 0.5, 8);
    expect(stack(r, lotId)).toEqual(before);
    expect(r.stacks).toEqual(idle.stacks);
    expect(types(r).slice(-2)).toEqual([
      'insulating-material-separation',
      'insulating-material-failure',
    ]);
    const e = last(r, 'insulating-material-separation');
    expect(e.target).toBe(lotId);
    expect(e.data).toMatchObject({
      mode: 'separate',
      status: 'failed',
      outcome: 'failed',
      processedKg: 0.1,
      paidEnergy: 0.5,
      reserved: [],
      balance: {
        input: { massKg: 0.1, waterKg: 0.07, drySolidsKg: 0.03 },
        usable: { massKg: 0, waterKg: 0, drySolidsKg: 0 },
        intactRemainder: { massKg: 0.1, waterKg: 0.07, item: lotId },
        fragments: { massKg: 0 },
        siteLoss: { massKg: 0 },
        waterReleasedKg: 0,
      },
    });
    // No relabelling anywhere: every lot from the vine is still vine.
    for (const s of r.stacks.filter((s) => s.origin === VINE))
      expect(s.resource).toBe('vine');
    expect(
      r.stacks.some((s) => s.owner === 'wren' && s.resource === 'dry-grass'),
    ).toBe(false);
    free(
      sampled,
      act('separate', { target: BRANCHES[1] ?? '' }),
      /No bare-hand separation: represented hardness 3/,
    );
    const grass = ok(
      step(wrenAt(GRASS), {
        wren: act('sample', { target: GRASS, quantity: 0.1 }),
      }),
    );
    free(
      grass,
      act('separate', { target: lotOf(grass) }),
      /Nothing to separate: dry-grass is already loose/,
    );
    free(sampled, act('separate', { target: VINE }), /not your own item/);
  });

  it('reserves an owned source only for its paused job: cancel releases it at no cost, death stops the job once, nothing is refunded', () => {
    const w = wrenAt(VINE);
    w.stacks.push({
      id: 'item-wren-vine',
      resource: 'vine',
      quantity: 1,
      quantityTenths: 10,
      owner: 'wren',
      position: { ...actor(w).position },
      origin: VINE,
    });
    const r = ok(
      step(w, {
        wren: act('sample', { target: 'item-wren-vine', quantity: 0.2 }),
      }),
    );
    const source = stack(r, 'item-wren-vine');
    expect(source.quantity).toBe(0.8);
    expect(source.reservedFor).toBe(job(r).actionId);
    const lotId = str(job(r).output);
    expect(stack(r, lotId)).toMatchObject({ quantity: 0.2, origin: VINE });
    expect(source.quantity + stack(r, lotId).quantity).toBe(1);
    const idle = step(r).world,
      cancelled = ok(step(r, { wren: act('cancel') }));
    expect(energy(cancelled)).toBe(energy(idle));
    expect(stack(cancelled, 'item-wren-vine').reservedFor).toBeUndefined();
    expect(stack(cancelled, lotId).quantity).toBe(0.2);
    expect(job(cancelled)).toMatchObject({
      status: 'cancelled',
      paidEnergy: 0.5,
    });
    expect(last(cancelled, 'insulating-material-cancelled').data).toMatchObject(
      { status: 'cancelled', reserved: [] },
    );
    free(cancelled, act('cancel'), /No paused job/);
    // Death: the open job stops once and releases its reservation.
    const dying = v7Clone(r),
      a = actor(dying);
    pkgOf().onDeath?.(dying, a);
    expect(stack(dying, 'item-wren-vine').reservedFor).toBeUndefined();
    expect(job(dying)).toMatchObject({
      status: 'stopped',
      stopReason: 'ended by death',
    });
    pkgOf().onDeath?.(dying, a);
    expect(
      dying.events.filter((e) => e.type === 'insulating-material-stopped'),
    ).toHaveLength(1);
  });

  it('awards nothing and keeps every agent-visible text free of excluded words', () => {
    const w = wrenAt(VINE);
    let r = ok(step(w, { wren: act('inspect', { target: VINE }) }));
    r = ok(step(r, { wren: act('sample', { target: VINE, quantity: 0.1 }) }));
    r = ok(step(r, { wren: act('separate', { target: lotOf(r) }) }));
    const events = r.events.filter(
      (e) => e.actor === 'wren' && e.tick > w.tick,
    );
    expect(events.some((e) => e.type === 'information-confirmed')).toBe(false);
    expect(events.some((e) => /satisf|reward|experience/i.test(e.type))).toBe(
      false,
    );
    for (const e of mine(r)) expect(e.data.reward).toBe('none');
    const text = JSON.stringify(
      mine(r).map((e) => ({ d: e.description, x: e.data })),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
