import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  v7Clone,
  v7Install,
  v7Observe,
  v7Step,
  v7Work,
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

const id = 'audible-vocal-signal';
const REVISION = `${id}@1`;
const STATE = `long:work:${id}`;
const RECEIVED = `long:${id}:received`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
const EVENTS = ['speech-attempt', 'speech-emitted', 'speech-interrupted'];
const MINE = new Set(EVENTS);
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 164 packages registered before development-22 (up to and
 * including inspect-plant-tissue@1). */
const EXISTING_DIGEST =
  'f668f3c125022e165c8ac7d61cb12f326f3887912ec136d95260e3ba4ff8137c';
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
];
/** Edda's reviewed place and condition at round 143, and the requested words. */
const EDDA = { x: 43.18035351, y: 10.03892431 };
const ROUND143 = {
  health: 46.2542601,
  energy: 13.43238012,
  satiety: 0,
  temperature: -1.40473233,
};
const TEXT =
  'Help! Edda here, by the eastern plum plant near forty-three, ten. I am starving and dangerously cold, with no food. If you can safely help, please bring edible food or guide me to immediate shelter.';
/** World times whose next round (the call's round) is still with rain 0 and wind about 0, and
 * with rain about 1 and wind about 0 (forest-climate.ts at seed 20261123, before the cold season). */
const QUIET = 529;
const RAIN = 179;

const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const pkgOf = (): V7Package => {
  const p = V7_PACKAGES.find((p) => p.id === id);
  if (!p) throw new Error('Missing package.');
  return p;
};
const raw = (w: V7World, actions: Record<string, V7Action> = {}) =>
  v7Step(
    w,
    Object.fromEntries(
      w.actors
        .filter((a) => a.vitals.health > 0)
        .map((a) => [a.id, actions[a.id] ?? WAIT]),
    ),
    continuousRegistry(w),
  );
function step(w: V7World, actions: Record<string, V7Action> = {}) {
  const result = raw(w, actions);
  if (result.paused) throw new Error(result.paused);
  return { outcomes: result.outcomes, world: v7Clone(result.world) };
}
const actor = (w: V7World, who = 'edda'): V7Actor => {
  const a = w.actors.find((a) => a.id === who);
  if (!a) throw new Error(`Missing ${who}.`);
  return a;
};
const mine = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.actor === 'edda' && MINE.has(e.type));
const types = (w: V7World) => mine(w).map((e) => e.type);
const one = (w: V7World, type: string): V7Event => {
  const e = mine(w).find((e) => e.type === type);
  if (!e) throw new Error(`Missing ${type}.`);
  return e;
};
const heard = (w: V7World, who: string): V7Event[] =>
  w.events.filter(
    (e) => e.type === 'heard' && e.actor === who && e.data.operation === id,
  );
const allHeard = (w: V7World): V7Event[] =>
  w.events.filter((e) => e.type === 'heard' && e.data.operation === id);
const call = (extra: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode: 'call', text: TEXT, intent: 'urgent', ...extra },
});
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
const STUDIED = (() => {
  const r = step(installed(), { edda: LEARN });
  expect(r.outcomes.edda?.success).toBe(true);
  expect(actor(r.world).mastered).toContain(id);
  return r.world;
})();
/** Edda at her reviewed place and condition; Tarn and Rook placed as given, everyone else where
 * they started (at least 27 m away); the world time chosen for the weather. */
function scene(
  time: number,
  places: Record<string, { x: number; y: number }> = {},
  vitals: Partial<V7Actor['vitals']> = {},
) {
  const w = v7Clone(STUDIED);
  w.time = time;
  const a = actor(w);
  a.position = { ...EDDA };
  Object.assign(a.vitals, ROUND143, vitals);
  for (const [who, at] of Object.entries(places)) actor(w, who).position = at;
  return w;
}
/** Quiet weather: Tarn in sight 3 m east, Rook out of sight 8 m south, nobody else near. */
const quiet = () =>
  scene(QUIET, {
    tarn: { x: EDDA.x + 3, y: EDDA.y },
    rook: { x: EDDA.x, y: EDDA.y + 8 },
  });
const seen = (w: V7World, who: string, by = 'edda') =>
  v7Observe(w, by).actors.some((a) => a.id === who);
/** A refused call spends nothing, makes no sound and delivers nothing. */
function free(w: V7World, action: V7Action) {
  const r = step(w, { edda: action }),
    idle = step(w).world;
  expect(r.outcomes.edda?.success, r.outcomes.edda?.reason).toBe(true);
  expect(types(r.world)).toEqual(['speech-attempt']);
  expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
  expect(actor(r.world).extensionState[STATE]).toBeUndefined();
  expect(allHeard(r.world)).toEqual([]);
  const e = one(r.world, 'speech-attempt');
  expect(e.data).toMatchObject({
    status: 'refused',
    paidEnergy: 0,
    emittedText: '',
    reward: 'none',
    visual: { state: 'refused', speechBubble: false, animate: false },
  });
  return e.data.failedChecks as string[];
}

describe('an audible vocal signal in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = pkgOf();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    const scoped = V7_PACKAGES.filter((p) => p.scope === 'long-ex27');
    expect(scoped[22]).toBe(pkg);
    expect(scoped[21]?.id).toBe('inspect-plant-tissue');
    expect(scoped.slice(0, 22)).toEqual(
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
    expect(typeof pkg.afterEnvironment).toBe('function');
    for (const name of [
      'message@foundation-forest@1',
      'forest.message',
      'base:message:1',
      'visible-recipient gate never used',
      'foundation-expression@1 heard delivery',
    ])
      expect(pkg.reuse?.experiment).toContain(name);
    for (const name of [
      'v7String',
      'expressionHear',
      'v7Spend',
      'v7Observe',
      'v7SegmentClear',
      'forestClimate',
      'forestEvent',
      'openRemember is not called',
    ])
      expect(pkg.reuse?.source).toContain(name);
    expect(pkg.events).toEqual(EVENTS);
    expect(pkg.abilities).toHaveLength(1);
    expect(Object.keys(pkg.handlers)).toEqual([`long.${id}`]);
    expect(ability).toMatchObject({
      id,
      name: 'Audible vocal signal',
      learning: 1,
      revision: REVISION,
      handler: `long.${id}`,
      authored: false,
      prerequisites: [],
      references: {},
      dependencies: { abilities: [], resources: [], knowledge: [] },
      practiceEvidence: 'speech-attempt',
      execution: { duration: 1, interruption: 'cancel' },
    });
    const props = ability.parameters.properties ?? {};
    expect(ability.parameters.required).toEqual(['mode']);
    expect(props.mode?.enum).toEqual(['call', 'cancel']);
    expect(props.intent?.enum).toEqual(['ordinary', 'urgent']);
    expect(props.intensity?.enum).toEqual(['conversational', 'raised', 'loud']);
    expect(props.text).toEqual({ type: 'string', maxLength: 240 });
    expect(props.target).toBeUndefined();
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
    // Every package registered before development-22, by id@version, is byte-identical.
    const existing = V7_PACKAGES.slice(0, 164);
    expect(existing.at(-1)?.id).toBe('inspect-plant-tissue');
    expect(
      sha(
        Object.fromEntries(
          existing
            .map((p) => [`${p.id}@${String(p.version)}`, sha(p)] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        ),
      ),
    ).toBe(EXISTING_DIGEST);
  });

  it('is learned in one round and cannot be used before it', () => {
    const w = installed();
    const r = step(w, { edda: call() });
    expect(r.outcomes.edda?.success).toBe(false);
    expect(types(r.world)).toEqual([]);
    expect(actor(STUDIED).mastered).toContain(id);
    expect(actor(STUDIED, 'tarn').mastered).not.toContain(id);
  });

  it('gives Edda as at round 143 a completed call in this rain: words established nowhere, a voice within about 2 m, nothing beyond about 19 m, and nobody near enough to be reached', () => {
    // The archived round: tick 143, time 518, rain about 0.71 from the cold season.
    const w = scene(518, {
      tarn: { x: 42.2, y: 5 },
      rook: { x: 40.31975438, y: 3.82776522 },
    });
    w.tick = 143;
    const r = step(w, { edda: call() }),
      idle = step(w).world;
    expect(r.outcomes.edda?.success, r.outcomes.edda?.reason).toBe(true);
    expect(types(r.world)).toEqual(['speech-attempt', 'speech-emitted']);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.1,
      8,
    );
    expect(actor(r.world).position).toEqual(EDDA);
    const done = one(r.world, 'speech-emitted');
    const range = done.data.range as V7Data;
    expect(range.wordsWithin).toBe(0);
    expect(Number(range.voiceWithin)).toBeGreaterThan(1.5);
    expect(Number(range.voiceWithin)).toBeLessThan(2.5);
    expect(Number(range.nothingBeyond)).toBeGreaterThan(17);
    expect(Number(range.nothingBeyond)).toBeLessThan(21);
    expect((range.noise as V7Data).rain).toBeGreaterThan(0.6);
    expect(done.data).toMatchObject({
      status: 'completed',
      emittedText: TEXT,
      elapsedSeconds: 17.5,
      paidEnergy: 0.1,
      intent: 'urgent',
      intensityBand: 'conversational',
      responsesObserved: [],
    });
    expect(done.data.reception).toMatch(/^unconfirmed: no response/);
    // Privately: Tarn (5.1 m) and Rook (6.8 m) are in the unresolved band, so nobody gets anything.
    expect(seen(w, 'tarn')).toBe(false);
    expect(allHeard(r.world)).toEqual([]);
    expect(r.world.stacks).toEqual(idle.stacks);
    expect(r.world.objects).toEqual(idle.objects);
  });

  it('charges 0.1 energy once and keeps 10: 10.1 calls, 10.09 is refused for free', () => {
    const w = quiet();
    actor(w).vitals.energy = 10.1;
    const r = step(w, { edda: call() }),
      idle = step(w).world;
    expect(r.outcomes.edda?.success, r.outcomes.edda?.reason).toBe(true);
    expect(actor(r.world).vitals.energy).toBeCloseTo(
      actor(idle).vitals.energy - 0.1,
      8,
    );
    expect(one(r.world, 'speech-attempt').data.paidEnergy).toBe(0.1);
    expect((actor(r.world).extensionState[STATE] as V7Data).energyCharged).toBe(
      0.1,
    );
    const low = quiet();
    actor(low).vitals.energy = 10.09;
    expect(free(low, call()).join(' ')).toMatch(/needs 0\.1 while keeping 10/);
  });

  it('checks capacity before any cost: raised and loud voices are unresolved, a dead person is a known inability, and body temperature and satiety do not gate the call', () => {
    expect(free(quiet(), call({ intensity: 'raised' })).join(' ')).toMatch(
      /raised voice unresolved: no represented breath or voice reserve/,
    );
    expect(free(quiet(), call({ intensity: 'loud' })).join(' ')).toMatch(
      /loud voice unresolved/,
    );
    // Cold far below the hand-work line and an empty stomach still allow a conversational call.
    const cold = scene(QUIET, {}, { temperature: -5, satiety: 0 });
    const ok = step(cold, { edda: call() });
    expect(types(ok.world)).toEqual(['speech-attempt', 'speech-emitted']);
    const checks = one(ok.world, 'speech-attempt').data.capacity as V7Data;
    expect(checks.alive).toBe(true);
    expect(checks.voice).toMatch(/^conversational speech: supported/);
    expect(checks.notUsed).toMatch(/body temperature, satiety/);
    // The world never runs a dead person's action; the handler itself refuses one for free.
    const w = quiet();
    const dead = actor(w);
    dead.vitals.health = 0;
    const handler = continuousRegistry(w).handlers[`long.${id}`];
    if (!handler) throw new Error('Missing handler.');
    const before = dead.vitals.energy;
    handler({
      world: w,
      actor: dead,
      action: call(),
      work: v7Work(1_000_000),
      emit: () => undefined,
    });
    expect(dead.vitals.energy).toBe(before);
    const e = w.events.at(-1);
    expect(e?.type).toBe('speech-attempt');
    expect(e?.data.status).toBe('refused');
    expect(e?.data.failedChecks).toEqual(['alive (known inability)']);
  });

  it('rejects invalid text before any cost and never cuts a message: blank text fails, over-long text is stopped before the round, 41 words are refused, 40 words fit 20 s', () => {
    const w = quiet();
    const r = step(w, { edda: call({ text: '   ' }) }),
      idle = step(w).world;
    expect(r.outcomes.edda?.success).toBe(false);
    expect(r.outcomes.edda?.reason).toBe('Missing message.');
    expect(actor(r.world).vitals).toEqual(actor(idle).vitals);
    expect(allHeard(r.world)).toEqual([]);
    const long = quiet();
    const stopped = raw(long, { edda: call({ text: 'x'.repeat(241) }) });
    expect(stopped.paused).toMatch(/text exceeds/);
    expect(actor(stopped.world).vitals).toEqual(actor(long).vitals);
    const words = (n: number) =>
      Array.from({ length: n }, () => 'go').join(' ');
    expect(free(quiet(), call({ text: words(41) })).join(' ')).toMatch(
      /at most 240 characters and 40 words \(20 s\); this text has 122 characters and 41 words, and nothing is cut/,
    );
    const fit = step(quiet(), { edda: call({ text: words(40) }) });
    expect(one(fit.world, 'speech-emitted').data).toMatchObject({
      emittedText: words(40),
      elapsedSeconds: 20,
    });
  });

  it('resolves sound by distance and noise, not sight: words to a person 3 m away, a voice only to one out of sight 8 m away, nothing farther; in heavy rain a person in sight 4 m away gets nothing', () => {
    const w = quiet();
    expect(seen(w, 'tarn')).toBe(true);
    expect(seen(w, 'rook')).toBe(false);
    const r = step(w, { edda: call() });
    const range = one(r.world, 'speech-emitted').data.range as V7Data;
    expect(Number(range.wordsWithin)).toBeGreaterThan(3.5);
    expect(Number(range.wordsWithin)).toBeLessThan(4.5);
    expect(Number(range.voiceWithin)).toBeGreaterThan(18);
    expect(Number(range.voiceWithin)).toBeLessThan(23);
    expect(range.nothingBeyond).toBeNull();
    expect(range.source).toEqual([54, 60]);
    const [words] = heard(r.world, 'tarn'),
      [voice] = heard(r.world, 'rook');
    expect(words?.data).toMatchObject({
      kind: 'intelligible-reception',
      from: 'edda',
      text: TEXT,
      intent: 'urgent',
    });
    expect(words?.description).toBe(`Edda called out urgently: "${TEXT}"`);
    expect(voice?.data).toMatchObject({
      kind: 'acoustic-detection',
      from: null,
      text: '',
      contentRef: null,
    });
    expect(JSON.stringify(voice)).not.toMatch(/edda|help/i);
    expect(
      allHeard(r.world)
        .map((e) => e.actor)
        .sort(),
    ).toEqual(['rook', 'tarn']);
    // Each listener's own observation and heard list carry it.
    expect(
      v7Observe(r.world, 'tarn').events.some((e) => e.id === words?.id),
    ).toBe(true);
    const list = actor(r.world, 'rook').extensionState['expression:heard'];
    expect(JSON.stringify(list)).toContain('acoustic-detection');
    // Heavy rain: Tarn in sight at 4 m gets nothing, and nothing at all is delivered.
    const wet = scene(RAIN, { tarn: { x: EDDA.x - 4, y: EDDA.y } });
    expect(seen(wet, 'tarn')).toBe(true);
    const rain = step(wet, { edda: call() });
    expect(
      (one(rain.world, 'speech-emitted').data.range as V7Data).wordsWithin,
    ).toBe(0);
    expect(allHeard(rain.world)).toEqual([]);
  });

  it('does not pass through walls: a person 1.8 m away inside the cave behind its back wall gets nothing in quiet weather, while one 4.4 m away in the open hears a voice', () => {
    // Rook stays where he started, 4.4 m away over open ground: a voice, not words.
    const w = scene(QUIET, { tarn: { x: 35, y: 7 } });
    actor(w).position = { x: 35, y: 5.2 };
    expect(seen(w, 'tarn')).toBe(false);
    const r = step(w, { edda: call() });
    expect(types(r.world)).toEqual(['speech-attempt', 'speech-emitted']);
    expect(heard(r.world, 'tarn')).toEqual([]);
    expect(heard(r.world, 'rook').map((e) => e.data.kind)).toEqual([
      'acoustic-detection',
    ]);
  });

  it("keeps the caller's record private: no listener is named, counted or placed, and no response is claimed", () => {
    const r = step(quiet(), { edda: call() });
    const own = JSON.stringify([
      mine(r.world),
      actor(r.world).extensionState[STATE],
    ]);
    expect(own).not.toMatch(/tarn|rook/i);
    for (const who of ['tarn', 'rook']) {
      const p = actor(r.world, who).position;
      expect(own).not.toContain(JSON.stringify(p));
      expect(own).not.toContain(String(who === 'tarn' ? p.x : p.y));
    }
    expect(own).not.toMatch(/delivered to|heard by|listeners?":/i);
    for (const e of mine(r.world)) expect(e.position).toBeNull();
    for (const e of allHeard(r.world)) expect(e.position).toBeNull();
    const view = v7Observe(r.world, 'edda');
    expect(view.events.filter((e) => e.type === 'heard')).toEqual([]);
    expect(JSON.stringify(view.self.extensionState)).not.toMatch(/tarn|rook/i);
    expect((actor(r.world).extensionState[STATE] as V7Data).reception).toMatch(
      /^unconfirmed: no response observed/,
    );
  });

  it('delivers each call once: a second barrier adds nothing and another call is a new paid action with its own ID', () => {
    const r = step(quiet(), { edda: call() });
    const first = actor(r.world).extensionState[STATE] as V7Data;
    expect(heard(r.world, 'tarn')).toHaveLength(1);
    expect(heard(r.world, 'rook')).toHaveLength(1);
    const again = v7Clone(r.world);
    const count = again.events.length;
    pkgOf().afterEnvironment?.(again);
    expect(again.events).toHaveLength(count);
    expect(actor(again, 'tarn').extensionState[RECEIVED]).toEqual([
      first.executionId,
    ]);
    const next = step(r.world, { edda: call({ intent: 'ordinary' }) });
    const second = actor(next.world).extensionState[STATE] as V7Data;
    expect(second.executionId).not.toBe(first.executionId);
    expect(heard(next.world, 'tarn')).toHaveLength(1);
    expect(actor(next.world, 'tarn').extensionState[RECEIVED]).toEqual([
      first.executionId,
      second.executionId,
    ]);
    // cancel is free: nothing is ever pending.
    const c = step(next.world, {
        edda: { interface: id, args: { mode: 'cancel' } },
      }),
      idle = step(next.world).world;
    expect(actor(c.world).vitals).toEqual(actor(idle).vitals);
    expect(one(c.world, 'speech-attempt').data).toMatchObject({
      status: 'nothing-pending',
      paidEnergy: 0,
    });
    expect(allHeard(c.world)).toEqual([]);
  });

  it('is interrupted by an injury during its round: incomplete, nothing delivered, the 0.1 kept spent and nothing resumes', () => {
    const w = quiet();
    const boar = w.objects.find((o) => o.id === 'boar-32-23');
    if (!boar) throw new Error('Missing boar.');
    boar.spatial.x = EDDA.x + 0.5;
    boar.spatial.y = EDDA.y;
    boar.data.nextAttack = 0;
    const r = step(w, { edda: call() });
    expect(
      r.world.events.some((e) => e.type === 'injured' && e.actor === 'edda'),
    ).toBe(true);
    expect(types(r.world)).toEqual(['speech-attempt', 'speech-interrupted']);
    expect(one(r.world, 'speech-interrupted').data).toMatchObject({
      status: 'interrupted',
      cause: 'injury',
      emittedText: '',
      elapsedSeconds: null,
      paidEnergy: 0.1,
      visual: { state: 'interrupted', speechBubble: false },
    });
    expect(actor(r.world).extensionState[STATE]).toMatchObject({
      phase: 'interrupted',
      emittedText: '',
      energyCharged: 0.1,
    });
    expect(allHeard(r.world)).toEqual([]);
    const later = step(r.world);
    expect(types(later.world)).toEqual([]);
    expect(allHeard(later.world)).toEqual([]);
  });

  it('writes versioned event metadata, shows speech only while it is produced, and awards nothing', () => {
    const w = quiet();
    const r = step(w, { edda: call() }),
      idle = step(w).world;
    const attempt = one(r.world, 'speech-attempt'),
      done = one(r.world, 'speech-emitted'),
      execution = attempt.data.executionId;
    if (typeof execution !== 'string') throw new Error('Missing ID.');
    expect(execution).toMatch(/^vocal-call-\d+-[0-9a-f]+$/);
    expect(execution).not.toMatch(/edda/);
    for (const e of [attempt, done]) {
      expect(e.interface).toBe(id);
      expect(e.data).toMatchObject({
        schema: 'vocal-signal-events@1',
        kind: e.type,
        operation: id,
        revision: REVISION,
        model: 'vocal-acoustics@1',
        executionId: execution,
        intensityBand: 'conversational',
        interval: { tick: r.world.tick, fromSecond: 0 },
        reward: 'none',
        visual: {
          component: id,
          deliveryBadge: false,
          listenerMarkers: false,
          rangeOverlay: false,
        },
      });
    }
    expect(attempt.data.visual).toMatchObject({
      state: 'speaking',
      speechBubble: false,
    });
    expect(done.data).toMatchObject({
      contentRef: execution,
      visual: { state: 'spoken', speechBubble: true },
    });
    for (const e of allHeard(r.world))
      expect(e.data).toMatchObject({
        schema: 'vocal-signal-events@1',
        executionId: execution,
        source: { executionId: execution },
        status: 'completed',
        intensityBand: 'conversational',
        model: 'vocal-acoustics@1',
        revision: REVISION,
        reward: 'none',
        visual: { private: true, marker: false, animate: false },
      });
    expect(
      r.world.events.filter((e) =>
        [
          'satisfaction',
          'information-confirmed',
          'practice-confirmed',
          'trial-result',
        ].includes(e.type),
      ),
    ).toEqual([]);
    // Only the 0.1 energy differs for the caller; no mental or listener account changes.
    expect(actor(r.world).wellbeing.mental).toBe(actor(idle).wellbeing.mental);
    expect(actor(r.world).wellbeing.physical).toBeLessThanOrEqual(
      actor(idle).wellbeing.physical,
    );
    for (const who of ['edda', 'tarn', 'rook'])
      expect(actor(r.world, who).experience?.mental).toBe(
        actor(idle, who).experience?.mental,
      );
    for (const who of ['tarn', 'rook'])
      expect(actor(r.world, who).wellbeing).toEqual(actor(idle, who).wellbeing);
    expect(actor(r.world).memory.knowledge).toEqual(
      actor(idle).memory.knowledge,
    );
    expect(r.world.stacks).toEqual(idle.stacks);
  });
});
