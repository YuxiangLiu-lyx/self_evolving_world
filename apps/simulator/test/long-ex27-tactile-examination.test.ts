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
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'examine-material-by-touch';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const REPORTS = `long:${id}:reports`;
const PATHS = `long:${id}:paths`;
const DONE = `long:${id}:done`;
const KNOWLEDGE = `${id}:report`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = [
  'tactile-assessment',
  'tactile-trial-started',
  'tactile-contact-observed',
  'tactile-trial-completed',
  'tactile-examination-refused',
  'tactile-examination-interrupted',
  'tactile-examination-cancelled',
];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 156 packages registered before this one. */
const EXISTING_DIGEST =
  '4851377cf244f57ac252244c476539780b5d958c18fa73da69f727643f496bd5';
/** The same map over the first 155 and 154, as asserted by examine-material-by-hand@1 and
 * assess-food-acquisition@1. */
const HAND_EXAMINATION_DIGEST =
  '8607e3aba28b2dd6c66477df039b3856bbb5f2a768e779f556f55c3726167341';
const FOOD_ASSESSMENT_DIGEST =
  'b95fb5c021825f0ebe7c1713b89125acabe0c47a4f2a8008e3a2ea1b8471737e';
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
];
/** Tarn's round-135 place inside cave-1 and the reviewed applicant snapshot. */
const CAVE = { x: 35.3, y: 9 };
const ROUND135 = {
  health: 69.90289506,
  energy: 18.16643314,
  satiety: 0,
  temperature: 1.67542871,
};
/** The round-135 time of year: light inside cave-1 is far below the 0.1 low-light line. */
const DARK = 510;
/** Summer noon: light inside cave-1 is about 0.15, above the line. */
const NOON = 176;
const OUTSIDE = { x: 30.2, y: 12.2 };
const FOOD = [
  'berry',
  'root',
  'apple',
  'plum',
  'hazelnut',
  'walnut',
  'acorn',
  'tuber',
  'fern-root',
  'mushroom',
  'red-fungus',
  'fish',
];
const PURPOSE = 'search for accessible food within reach';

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
const actor = (w: V7World, who = 'tarn'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'tarn' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const ok = (r: Round) => {
  expect(r.outcomes.tarn?.success, r.outcomes.tarn?.reason).toBe(true);
  expect(r.outcomes.tarn?.complete).toBe(true);
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, purpose: PURPOSE, ...args },
});
const vitals = (w: V7World) => actor(w).vitals;
const reports = (w: V7World) =>
  (actor(w).extensionState[REPORTS] as V7Data[] | undefined) ?? [];
const report = (w: V7World, type = 'tactile-trial-completed') =>
  one(w, type).data.report as V7Data;
const codes = (w: V7World) =>
  one(w, 'tactile-examination-refused').data.reasonCodes as string[];
/** Every food unit in the world: plant stock and items. */
const food = (w: V7World) =>
  w.objects
    .filter(
      (o) =>
        typeof o.data.resource === 'string' &&
        FOOD.includes(o.data.resource) &&
        typeof o.data.stock === 'number',
    )
    .reduce((s, o) => s + Number(o.data.stock), 0) +
  w.stacks
    .filter((s) => FOOD.includes(s.resource))
    .reduce((s, x) => s + x.quantity, 0);
/** Every material unit: all object stock and all items. */
const material = (w: V7World) =>
  w.objects.reduce(
    (s, o) => s + (typeof o.data.stock === 'number' ? o.data.stock : 0),
    0,
  ) + w.stacks.reduce((s, x) => s + x.quantity, 0);
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** A refused attempt spends nothing and leaves the world as an idle round would, apart from
 * its own refusal event. */
function refused(w: V7World, action: V7Action, code: string) {
  const r = step(w, { tarn: action }),
    idle = step(w).world;
  expect(r.outcomes.tarn?.reason).toMatch(/Nothing was spent/);
  expect(types(r.world)).toEqual([
    ...types(idle),
    'tactile-examination-refused',
  ]);
  expect(codes(r.world)).toContain(code);
  expect(vitals(r.world)).toEqual(vitals(idle));
  expect(actor(r.world).position).toEqual(actor(idle).position);
  expect(actor(r.world).memory.knowledge).toEqual(actor(idle).memory.knowledge);
  for (const key of [REPORTS, STATE, PATHS, DONE])
    expect(actor(r.world).extensionState[key]).toEqual(
      actor(idle).extensionState[key],
    );
  expect(r.world.stacks).toEqual(idle.stacks);
  expect(r.world.objects).toEqual(idle.objects);
  const data = one(r.world, 'tactile-examination-refused').data;
  expect(data).toMatchObject({
    status: 'refused',
    paidEnergy: 0,
    effortPaid: { energy: 0, rounds: 0 },
    visual: { patchHighlight: false, handMotion: false, edibleIcon: false },
  });
  return r.world;
}
/** A loose item lying at a place, as a drop would leave it; its id names no material. */
function lay(w: V7World, resource: string, at = CAVE, quantity = 1, tag = 'a') {
  w.stacks.push({
    id: `test-loose-${tag}`,
    resource,
    quantity,
    position: { ...at },
    owner: null,
    origin: 'test',
  });
  return w;
}

/** Tarn studies this operation (1 round). */
const STUDIED = (() => {
  const r = step(installed(), { tarn: LEARN });
  expect(r.outcomes.tarn?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Tarn inside cave-1 with nothing owned, in the dark, warm enough for hand work. */
const WARM = (() => {
  const w = v7Clone(STUDIED);
  w.time = DARK;
  const a = actor(w);
  a.position = { ...CAVE };
  Object.assign(a.vitals, { ...ROUND135, satiety: 40, temperature: 20 });
  a.memory.discoveries = {
    ...a.memory.discoveries,
    root: { nutrition: 14, toxicity: 0, observedAt: 7 },
    berry: { nutrition: 8, toxicity: 0, observedAt: 67 },
  };
  w.stacks = w.stacks.filter((s) => s.owner !== 'tarn');
  return w;
})();
const warm = () => v7Clone(WARM);
/** Tarn as at round 135: body 1.68, starving, in the dark. */
const tarn135 = () => {
  const w = warm();
  Object.assign(actor(w).vitals, ROUND135);
  return w;
};
/** The warm, dark default patch after one tactile-assess has established its hand path. */
const ASSESSED = ok(step(warm(), { tarn: act('tactile-assess') }));
const assessed = () => v7Clone(ASSESSED);
const TRIED = ok(step(assessed(), { tarn: act('tactile-trial') }));
/** A step opened in an earlier round that never completed. */
function opened(w: V7World, mode: string, committed: boolean) {
  const prior = actor(w).extensionState[STATE] as V7Data | undefined;
  actor(w).extensionState[STATE] = {
    operation: id,
    actionId: 'touch-test-open',
    actor: 'tarn',
    mode,
    status: mode === 'tactile-assess' ? 'assessing' : 'testing',
    purpose: PURPOSE,
    target: null,
    patch: { ...CAVE, side: 0.1, area: 0.01, depth: 0 },
    signature: typeof prior?.signature === 'string' ? prior.signature : '',
    key: typeof prior?.key === 'string' ? prior.key : '',
    startTick: w.tick - 1,
    endTick: null,
    paidEnergy: committed ? (mode === 'tactile-assess' ? 0.2 : 0.5) : 0,
    committed,
    report: null,
    stopReason: null,
  };
  return w;
}

describe('examining material by touch in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[14]).toBe(pkg);
    expect(scoped.slice(0, 15)).toEqual([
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
      'examine-material-by-hand@1',
      'assess-food-acquisition@1',
      'controlled-exertion@1',
      'scan-local-surroundings@1',
      'open.probe',
      'base:pickup:1',
      'base:gather:1',
      'base:eat:1',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'handExaminationSurvey',
      'handExaminationPreview',
      'handExaminationSheltered',
      'handExaminationEntity',
      'handExaminationSquare',
      'foodAssessmentExposure',
      'foodAssessmentRehearse',
      'forestPhysiology',
      'v7Spend',
      'openRemember',
      'forestEvent',
      'v7SegmentClear',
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
      dependencies: { abilities: [], resources: [], knowledge: [] },
      references: { target: 'optional-exact-visible' },
      practiceEvidence: 'tactile-trial-completed',
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'tactile-assess',
      'tactile-trial',
      'resume',
      'cancel',
    ]);
    expect(ability.parameters.properties?.side).toMatchObject({
      minimum: 0.01,
      maximum: 0.1,
    });
    // Depth is always zero: there is no depth parameter.
    expect(ability.parameters.properties?.depth).toBeUndefined();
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
    // Every package registered before this one, by id@version, is byte-identical.
    const digest = (list: V7Package[]) =>
      sha(
        Object.fromEntries(
          list
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      );
    const existing = V7_PACKAGES.slice(0, V7_PACKAGES.indexOf(pkg));
    expect(existing).toHaveLength(156);
    expect(digest(existing)).toBe(EXISTING_DIGEST);
    expect(digest(existing.slice(0, 155))).toBe(HAND_EXAMINATION_DIGEST);
    expect(digest(existing.slice(0, 154))).toBe(FOOD_ASSESSMENT_DIGEST);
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

  it('takes one study round and refuses before mastery at no cost', () => {
    const g = installed();
    const early = step(g, { tarn: act('tactile-assess') });
    expect(early.outcomes.tarn?.success).toBe(false);
    expect(early.outcomes.tarn?.reason).toMatch(/master/i);
    expect(vitals(early.world).energy).toBe(vitals(step(g).world).energy);
    const learned = step(g, { tarn: LEARN });
    expect(learned.outcomes.tarn?.success).toBe(true);
    expect(actor(learned.world).mastered).toContain(id);
    expect(vitals(learned.world).energy).toBe(vitals(step(g).world).energy);
  });

  it('assesses a patch in the dark and below body 7 for one round and 0.2 energy, without contact, contents or stock', () => {
    for (const temperature of [20, ROUND135.temperature]) {
      // A loose item lies in the patch: an assessment never reads it.
      const w0 = lay(warm(), 'berry');
      vitals(w0).temperature = temperature;
      const idle = step(w0).world,
        w = ok(step(w0, { tarn: act('tactile-assess') }));
      expect(w.tick).toBe(w0.tick + 1);
      expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
      expect(vitals(w).temperature).toBe(vitals(idle).temperature);
      expect(vitals(w).health).toBe(vitals(idle).health);
      expect(actor(w).position).toEqual(CAVE);
      expect(types(w)).toEqual(['tactile-assessment']);
      const r = report(w, 'tactile-assessment');
      expect(r).toMatchObject({
        mode: 'tactile-assess',
        observedAt: w.tick,
        subject: 'surface patch',
        patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0 },
        inside: { id: 'cave-1', revision: 'foundation-forest@1' },
        reach: { handDistance: 0, limit: 0.65, withinReach: true },
        obstruction: [],
        exposure: { sheltered: 'cave-1' },
        proposedCoverage: { kind: 'surface-patch', area: 0.01, depth: 0 },
        coldRisk: { coldLine: 7 },
        costs: {
          paid: { energy: 0.2, rounds: 1 },
          trial: { energy: 0.5, rounds: 1 },
        },
        hazards: [],
        contents: 'not examined',
      });
      expect(r.handPath).toMatch(/^established/);
      expect(r.unresolved).toEqual(
        expect.arrayContaining([
          'sharpness, irritation and pain are not represented: unknown, never presumed safe',
        ]),
      );
      const risk = r.coldRisk as V7Data;
      expect(typeof (risk.nextUpdateAfterTrial as V7Data).temperature).toBe(
        'number',
      );
      if (temperature < 7) {
        expect(risk.damagePerRound).toBeCloseTo((7 - temperature) * 0.18, 6);
        expect(r.trialRefusals).toEqual(['body-below-7']);
      } else {
        expect(risk.damagePerRound).toBe(0);
        expect(r.trialRefusals).toEqual([]);
      }
      // Nothing about the item or any stock reaches the report or the event.
      const data = JSON.stringify(one(w, 'tactile-assessment'));
      expect(data).not.toContain('test-loose-a');
      expect(data).not.toMatch(/berry|"stock"/);
      expect(one(w, 'tactile-assessment').data).toMatchObject({
        evidenceModality: 'own readings and known geometry; no contact',
        identityConfidence: 'none',
        visual: { handMotion: false, edibleIcon: false, stockShown: false },
      });
      expect(actor(w).memory.knowledge?.[KNOWLEDGE]?.verified).toBe(false);
      expect(actor(w).extensionState[PATHS]).toHaveLength(1);
      expect(w.stacks).toEqual(idle.stacks);
      expect(w.objects).toEqual(idle.objects);
    }
  });

  it('refuses an assessment without cost below health 20 or energy 10.2, without a purpose, behind a wall, beyond perception or out of bounds', () => {
    const low = warm();
    vitals(low).energy = 10.1;
    refused(low, act('tactile-assess'), 'energy-below-10.2');
    const weak = warm();
    vitals(weak).health = 19.5;
    refused(weak, act('tactile-assess'), 'health-below-20');
    refused(warm(), act('tactile-assess', { purpose: '' }), 'no-purpose');
    // Just inside the south wall; the patch lies just outside it.
    const wall = warm();
    actor(wall).position = { x: 33.5, y: 9.3 };
    refused(wall, act('tactile-assess', { x: 33.5, y: 10.05 }), 'behind-wall');
    refused(
      warm(),
      act('tactile-assess', { x: CAVE.x, y: CAVE.y - 5.5 }),
      'beyond-perception',
    );
    // Beyond 0.1 m a side the request is rejected by its schema, at no cost.
    const r = step(warm(), { tarn: act('tactile-assess', { side: 0.2 }) });
    expect(r.outcomes.tarn?.success).toBe(false);
    expect(r.outcomes.tarn?.reason).toMatch(/side/);
    expect(vitals(r.world)).toEqual(vitals(step(warm()).world));
    expect(types(r.world)).toEqual([]);
    // An assessment out of reach is a paid report, not a hand path.
    const far = ok(step(warm(), { tarn: act('tactile-assess', { x: 34.4 }) }));
    const f = report(far, 'tactile-assessment');
    expect(f.reach).toMatchObject({ withinReach: false });
    expect(f.trialRefusals).toEqual(['out-of-reach']);
    expect(f.handPath).toMatch(/^not established/);
    expect(actor(far).extensionState[PATHS]).toBeUndefined();
  });

  it('touches an assessed dark patch once for one round and 0.5 energy: depth 0, bounds kept, displacement 0, nothing created or taken', () => {
    const idle = step(assessed()).world,
      w = TRIED;
    expect(w.tick).toBe(ASSESSED.tick + 1);
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(vitals(w).temperature).toBe(vitals(idle).temperature);
    expect(actor(w).position).toEqual(CAVE);
    expect(types(w)).toEqual([
      'tactile-trial-started',
      'tactile-trial-completed',
    ]);
    const r = report(w);
    expect(r).toMatchObject({
      mode: 'tactile-trial',
      result: 'completed-negative',
      patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0 },
      contacts: [],
      exposed: [],
      changedGeometry: null,
      displacement: { measured: 0 },
      stopReason: 'resistance at the surface: rocky ground; no digging',
      measured: {
        coverage: 'surface-patch',
        areaCovered: 0.01,
        depthReached: 0,
        displacement: 0,
        looseObjectContacts: 0,
        surfaceFeel: 'hard, rough rock surface',
      },
      negativeScope:
        'only this bounded patch was examined; it says nothing beyond it',
      paid: { energy: 0.5, rounds: 1 },
    });
    expect((r.measured as V7Data).light).toBeLessThan(0.1);
    expect(r.unknown).toEqual(
      expect.arrayContaining([
        'low light: no visual identity evidence; contacts stay unidentified',
        'composition, full identity, toxicity and edibility are not revealed by touch',
      ]),
    );
    expect(one(w, 'tactile-trial-completed').data.bounds).toEqual({
      minX: 35.25,
      maxX: 35.35,
      minY: 8.95,
      maxY: 9.05,
      depth: 0,
      coverage: 'surface-patch',
    });
    expect(w.stacks).toEqual(idle.stacks);
    expect(w.objects).toEqual(idle.objects);
    expect(food(w)).toBe(food(idle));
    expect(material(w)).toBe(material(idle));
    // Repeating the unchanged covered contact yields no new finding, at no cost.
    expect(actor(w).extensionState[DONE]).toEqual([r.signature]);
    refused(w, act('tactile-trial'), 'already-covered');
    // A smaller patch is a fresh patch; it needs its own established hand path.
    refused(w, act('tactile-trial', { side: 0.05 }), 'hand-path-unknown');
  });

  it('detects a loose object in the dark without identifying, moving, taking or labelling it food', () => {
    for (const target of [undefined, 'test-loose-a']) {
      const w0 = lay(assessed(), 'berry', CAVE, 2),
        idle = step(w0).world;
      if (target) {
        const a = ok(step(w0, { tarn: act('tactile-assess', { target }) }));
        const r = ok(step(a, { tarn: act('tactile-trial', { target }) }));
        expect(report(r).measured).toMatchObject({
          coverage: 'item-surface',
          areaCovered: null,
        });
        expect(report(r).stopReason).toBe(
          'its reachable surface was touched in place; nothing behind or under it was probed',
        );
        expect(r.stacks).toEqual(step(a).world.stacks);
        continue;
      }
      const w = ok(step(w0, { tarn: act('tactile-trial') }));
      expect(types(w)).toEqual([
        'tactile-trial-started',
        'tactile-contact-observed',
        'tactile-trial-completed',
      ]);
      const r = report(w);
      expect(r.result).toBe('contact-observed');
      expect(r.contacts).toEqual([
        {
          id: 'test-loose-a',
          kind: 'loose object contact',
          revision: null,
          appearance:
            'not seen in this light; a loose object resting on the surface',
          contact:
            'touched on its reachable surface in place; not lifted, opened or moved',
          identity:
            'not established: touch alone does not identify material and the light is too low to see it',
          identityConfidence: 'none',
          safeEdibility: 'not established: unknown material is not food',
          accessibility: 'within reach',
          acquisition:
            'not acquired: this trial transfers nothing; a separate pickup request would run its own checks',
        },
      ]);
      const contact = one(w, 'tactile-contact-observed');
      expect(contact.data).toMatchObject({
        evidenceModality: 'touch only',
        identityConfidence: 'none',
        evidenceRefs: [{ id: 'test-loose-a', kind: 'item' }],
        visual: {
          handMotion: true,
          edibleIcon: false,
          concealedSilhouette: false,
          stockShown: false,
        },
      });
      // Touch never names the material in the dark.
      expect(
        JSON.stringify(
          mine(w)
            .filter((e) => e.tick === w.tick)
            .map((e) => [e.description, e.data]),
        ),
      ).not.toMatch(/berry|"stock"/);
      expect((r.measured as V7Data).displacement).toBe(0);
      expect(w.stacks).toEqual(idle.stacks);
      expect(food(w)).toBe(food(idle));
      expect(material(w)).toBe(material(idle));
      // A changed patch allowed this new trial; the same patch now yields nothing new.
      refused(w, act('tactile-trial'), 'already-covered');
    }
  });

  it('in adequate light needs no assessment and reports identity only as ordinary sight shows it', () => {
    const w0 = lay(warm(), 'berry', CAVE, 2);
    w0.time = NOON;
    const w = ok(step(w0, { tarn: act('tactile-trial') }));
    const seen = (report(w).contacts as V7Data[])[0];
    expect(seen).toMatchObject({
      id: 'test-loose-a',
      kind: 'loose item',
      identityConfidence: 'kind as ordinary sight labels it; nothing beyond it',
    });
    expect(seen?.identity).toMatch(/as ordinary sight labels it/);
    expect(seen?.safeEdibility).toMatch(/^not certified/);
    expect(seen?.acquisition).toMatch(
      /^not acquired; a separate pickup request would decide it/,
    );
    expect(one(w, 'tactile-trial-completed').data).toMatchObject({
      evidenceModality: 'touch, with ordinary sight in adequate light',
      visual: { edibleIcon: false },
    });
    expect(w.stacks).toEqual(step(w0).world.stacks);
  });

  it('refuses a trial without cost below body 7, with a projected round below 7 or health 20, below energy 10.5, beyond 0.65 m, with unknown hand-path safety or other known hazards', () => {
    const cold = assessed();
    vitals(cold).temperature = 6.9;
    refused(cold, act('tactile-trial'), 'body-below-7');
    // The same body at 7.0 in colder air: the ordinary update would take it below 7.
    const chill = assessed();
    vitals(chill).temperature = 7;
    if (!chill.config.development)
      throw new Error('Missing development configuration.');
    chill.config.development.climateOffset = -30;
    refused(chill, act('tactile-trial'), 'predicted-below-7');
    // Starving at health 20.5: the ordinary update would take health below 20.
    const thin = assessed();
    Object.assign(vitals(thin), { health: 20.5, satiety: 0 });
    refused(thin, act('tactile-trial'), 'predicted-health-below-20');
    const weak = assessed();
    vitals(weak).health = 19.9;
    refused(weak, act('tactile-trial'), 'health-below-20');
    const low = assessed();
    vitals(low).energy = 10.4;
    refused(low, act('tactile-trial'), 'energy-below-10.5');
    // Assessment at 10.4 is still allowed: it needs 10.2.
    ok(step(low, { tarn: act('tactile-assess', { side: 0.05 }) }));
    // Beyond 0.65 m from the body; just inside it the reach check passes.
    refused(assessed(), act('tactile-trial', { x: 34.4 }), 'out-of-reach');
    refused(
      assessed(),
      act('tactile-trial', { x: 34.75 }),
      'hand-path-unknown',
    );
    // Unknown hand-path safety: no assessment, no light.
    const unknown = refused(warm(), act('tactile-trial'), 'hand-path-unknown');
    expect(codes(unknown)).toEqual(['hand-path-unknown']);
    // Known hazards: another person on the patch, water, a fixed object, outdoors.
    const occupied = assessed();
    actor(occupied, 'rook').position = { x: 35.95, y: 9 };
    refused(occupied, act('tactile-trial', { x: 35.7 }), 'occupied');
    const wet = assessed();
    const row = wet.terrain[9] ?? '';
    wet.terrain[9] = `${row.slice(0, 36)}~${row.slice(37)}`;
    refused(wet, act('tactile-trial', { x: 36.05 }), 'submerged');
    refused(
      assessed(),
      act('tactile-trial', { target: 'wild-berry-1' }),
      'not-loose',
    );
    const out = assessed();
    actor(out).position = { ...OUTSIDE };
    refused(out, act('tactile-trial'), 'not-sheltered');
  });

  it('gives Tarn at round 135 a paid assessment and a free trial refusal naming the missing body conditions and safe patch', () => {
    const w = tarn135();
    const t = refused(w, act('tactile-trial'), 'body-below-7');
    expect(codes(t)).toEqual(['body-below-7', 'hand-path-unknown']);
    const data = one(t, 'tactile-examination-refused');
    expect(data.data.missing).toEqual([
      'safer body conditions: body 7+ with the next ordinary update staying 7+ and health 20+',
      'a reachable safe patch: within 0.65 m, clear, with its hand path established',
    ]);
    expect(data.description).toMatch(
      /This says nothing about what lies around you\./,
    );
    expect(data.description).not.toMatch(/no food|empty/);
    // The assessment runs in the dark below body 7, costs 0.2 and establishes the hand path.
    const idle = step(w).world;
    const a = ok(step(w, { tarn: act('tactile-assess') }));
    expect(vitals(a).energy).toBeCloseTo(vitals(idle).energy - 0.2, 8);
    const r = report(a, 'tactile-assessment');
    expect(r.trialMissing).toEqual([
      'safer body conditions: body 7+ with the next ordinary update staying 7+ and health 20+',
    ]);
    expect((r.coldRisk as V7Data).damagePerRound).toBeCloseTo(
      (7 - ROUND135.temperature) * 0.18,
      6,
    );
    const again = refused(a, act('tactile-trial'), 'body-below-7');
    expect(codes(again)).toEqual(['body-below-7']);
    expect(food(again)).toBe(food(idle));
  });

  it('resumes only an open unpaid step after fresh checks, never repeats paid work, cancels free, supersedes and ends at death', () => {
    refused(warm(), act('resume'), 'nothing-open');
    refused(TRIED, act('resume'), 'nothing-open');
    // An unpaid open trial on the unchanged, assessed patch: resume checks and performs it once.
    const w0 = opened(assessed(), 'tactile-trial', false);
    const t = actor(w0).extensionState[STATE] as V7Data;
    t.signature = report(TRIED).signature as string;
    t.key = (actor(ASSESSED).extensionState[PATHS] as string[])[0] ?? '';
    const idle = step(w0).world;
    const w = ok(step(w0, { tarn: act('resume') }));
    expect(vitals(w).energy).toBeCloseTo(vitals(idle).energy - 0.5, 8);
    expect(report(w).report).toBe('touch-test-open');
    refused(w, act('resume'), 'nothing-open');
    refused(w, act('tactile-trial'), 'already-covered');
    // Resume revalidates the body and the patch.
    const cold = v7Clone(w0);
    vitals(cold).temperature = 5;
    refused(cold, act('resume'), 'body-below-7');
    const moved = v7Clone(w0);
    (actor(moved).extensionState[STATE] as V7Data).key = 'other';
    refused(moved, act('resume'), 'changed');
    // A step already paid is closed without a new charge, a repeat or a report.
    const paid = opened(assessed(), 'tactile-trial', true);
    const closed = ok(step(paid, { tarn: act('resume') }));
    expect(vitals(closed)).toEqual(vitals(step(paid).world));
    expect(types(closed)).toEqual(['tactile-examination-interrupted']);
    expect(one(closed, 'tactile-examination-interrupted').data).toMatchObject({
      status: 'interrupted',
      paidEnergy: 0.5,
    });
    expect(one(closed, 'tactile-examination-interrupted').data.cause).toMatch(
      /already committed; nothing is repeated or charged/,
    );
    expect(reports(closed)).toEqual(reports(ASSESSED));
    // Cancel is immediate and free and refunds nothing.
    const c = ok(
      step(opened(assessed(), 'tactile-trial', true), {
        tarn: act('cancel'),
      }),
    );
    expect(vitals(c)).toEqual(
      vitals(step(opened(assessed(), 'tactile-trial', true)).world),
    );
    expect(one(c, 'tactile-examination-cancelled').data).toMatchObject({
      actionId: 'touch-test-open',
      status: 'cancelled',
      paidEnergy: 0.5,
    });
    const none = ok(step(warm(), { tarn: act('cancel') }));
    expect(vitals(none)).toEqual(vitals(step(warm()).world));
    expect(one(none, 'tactile-examination-cancelled').data.paidEnergy).toBe(0);
    // A new request supersedes an open step: it is interrupted, not refunded.
    const s = ok(
      step(opened(assessed(), 'tactile-assess', false), {
        tarn: act('tactile-trial'),
      }),
    );
    expect(types(s)).toEqual([
      'tactile-examination-interrupted',
      'tactile-trial-started',
      'tactile-trial-completed',
    ]);
    // An unexecuted step interrupted before commitment is unpaid.
    const late = opened(assessed(), 'tactile-trial', false);
    vitals(late).energy = 10.4;
    refused(late, act('resume'), 'energy-below-10.5');
    // Death ends an open step; completed reports stay.
    const dying = opened(v7Clone(TRIED), 'tactile-assess', false);
    Object.assign(vitals(dying), { health: 0.01, temperature: 0.5 });
    const deaths = actor(dying).life?.deaths ?? 0;
    const d = step(dying).world;
    expect(actor(d).life?.deaths).toBe(deaths + 1);
    const ended = mine(d).filter(
      (e) => e.type === 'tactile-examination-interrupted',
    );
    expect(ended).toHaveLength(1);
    expect(ended[0]?.data).toMatchObject({ cause: 'ended by death' });
    expect(reports(d)).toEqual(reports(TRIED));
  });

  it('emits its events with their metadata, no reward event, no edible icon or concealed visuals and no excluded word', () => {
    const w = TRIED,
      actionId = report(w).report;
    const trialEvents = mine(w).filter((e) => e.tick === w.tick);
    expect(trialEvents.map((e) => e.type)).toEqual([
      'tactile-trial-started',
      'tactile-trial-completed',
    ]);
    for (const e of trialEvents) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        operation: id,
        actor: 'tarn',
        round: w.tick,
        actionId,
        mode: 'tactile-trial',
        targetReference: 'cave-1',
        targetRevision: 'foundation-forest@1',
        patch: { x: CAVE.x, y: CAVE.y, side: 0.1, area: 0.01, depth: 0 },
        bounds: { depth: 0, coverage: 'surface-patch' },
        startTick: w.tick,
        effortPaid: { energy: 0.5, rounds: 1 },
        evidenceModality: 'touch only',
        identityConfidence: 'none',
        displacement: { measured: 0, unit: 'm' },
        safetyStatus: 'not established',
        transferStatus: 'none: nothing transferred',
        reward: 'none',
        visual: {
          component: 'tactile-examination',
          patchHighlight: true,
          handMotion: true,
          disturbedGeometry: false,
          edibleIcon: false,
          concealedSilhouette: false,
          stockShown: false,
          animate: false,
        },
      });
      expect(Array.isArray(e.data.evidenceRefs)).toBe(true);
      expect(Array.isArray(e.data.reasonCodes)).toBe(true);
      expect(e.data.qualified).toBeUndefined();
    }
    expect(one(w, 'tactile-trial-started').data).toMatchObject({
      status: 'testing',
      progress: { completedSteps: 0, steps: 1 },
    });
    const done = mine(w).filter((e) => e.type === 'tactile-trial-completed');
    expect(done).toHaveLength(1);
    expect(done[0]?.data).toMatchObject({
      status: 'completed-negative',
      endTick: w.tick,
      progress: { completedSteps: 1, steps: 1 },
      visual: {
        state: 'completed-negative',
        negativeScope: 'this bounded patch only',
      },
    });
    // No reward, satisfaction, confirmation, trial or milestone event this round.
    const idle = step(assessed()).world;
    const extra = w.events
      .filter((e) => e.actor === 'tarn' && e.tick === w.tick)
      .map((e) => e.type)
      .filter((t) => !MINE.has(t));
    expect(extra).toEqual(
      idle.events
        .filter((e) => e.actor === 'tarn' && e.tick === idle.tick)
        .map((e) => e.type)
        .filter((t) => t !== 'waited'),
    );
    for (const t of [
      'satisfaction',
      'information-confirmed',
      'trial-result',
      'ate',
      'gathered',
      'picked-up',
      'moved',
    ])
      expect(extra).not.toContain(t);
    expect(actor(w).wellbeing.total).toBeLessThanOrEqual(
      actor(idle).wellbeing.total,
    );
    const no = step(tarn135(), { tarn: act('tactile-trial') }).world;
    const text = JSON.stringify(
      [ASSESSED, w, no].flatMap((x) =>
        mine(x).map((e) => [e.type, e.description, e.data]),
      ),
    );
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(EXTRA_EXCLUDED);
    expect(text).not.toMatch(MENTION);
  });
});
