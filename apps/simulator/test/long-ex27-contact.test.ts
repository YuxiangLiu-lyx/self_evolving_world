import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  V7_PACKAGES,
  continuousRegistry,
  forestClimate,
  forestPhysiology,
  shelterTemperature,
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
  V7Object,
  V7Package,
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import { initialLongWorld } from '../src/long-scenario.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';

// Whole-world steps run slower on CI than locally; keep every test well inside this limit.
vi.setConfig({ testTimeout: 180_000 });

const id = 'passive-thermal-contact';
const REVISION = `${id}@1`;
const PREFIX = `${id}-`;
const STATE = `long:work:${id}`;
const WAIT: V7Action = { interface: 'wait', args: {} };
const LEARN: V7Action = { interface: 'learn', args: { ability: id } };
/** The brief's agent-visible exclusions beyond the import list, and no mention of places,
 * groups or roles. */
const EXTRA_EXCLUDED = /histor|spiritual/i;
const MENTION =
  /settlement|villag|neighbo|newcomer|\bgroups?\b|\broles?\b|basin|stranger/i;
/** sha256 of JSON.stringify of the key-sorted map from id@version to the sha256 of
 * JSON.stringify of each of the 148 packages registered before this change (the scratch hash
 * file validation-results/scratch/ex27-7/hashes-before.json, taken before this change). */
const EXISTING_DIGEST =
  '55ba8a31542694c19638c77359c62538470ef9e129492dc36f766cc5b0cf6b9a';
const EARLIER = [
  'prepare-food-portions@1',
  'assemble-weather-shelter@1',
  'controlled-exertion@1',
  'separate-accessible-bark@1',
  'place-thermal-insulation@1',
  'tend-small-warming-fire@1',
];
/** Open ground east of cave-1 (the ex27 fire test's STAND), in the local cold: three body spots
 * whose discs (radius 0.22) are 0.04 m apart in a triangle, a spot west of R in line with E, and
 * two touching spots inside cave-1 (insulation 2). */
const R = { x: 40.6, y: 3.1 };
const E = { x: 41.08, y: 3.1 };
const T = { x: 40.84, y: 3.52 };
const W = { x: 40.12, y: 3.1 };
const CR = { x: 36.3, y: 8 };
const CE = { x: 35.82, y: 8 };
const VITALS = { health: 100, satiety: 80, energy: 40, temperature: 22 };
/** The ex27 fire test's open-air bed site A within 2 m of R and E, and real dry grass and
 * branches; a calm dry night (offset from the start time). */
const FIRE = 'tend-small-warming-fire';
const A = { x: 40, y: 2.5 };
const GRASS = 'forest-dry-grass-2';
const AT_GRASS = { x: 36.2, y: 13.6 };
const BRANCH = 'forest-branch-2';
const AT_BRANCH = { x: 39.2, y: 10.6 };
const CALM = 100;

type Round = ReturnType<typeof step>;
const sha = (x: unknown) =>
  createHash('sha256').update(JSON.stringify(x)).digest('hex');
const contactPackage = (): V7Package => {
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
const mine = (w: V7World, who = 'rook'): V7Event[] =>
  w.events.filter((e) => e.actor === who && e.type.startsWith(PREFIX));
const types = (w: V7World, who = 'rook') => mine(w, who).map((e) => e.type);
const one = (w: V7World, type: string, who = 'rook'): V7Event => {
  const e = mine(w, who).find((e) => e.type === `${PREFIX}${type}`);
  if (!e) throw new Error(`Missing ${type} of ${who}.`);
  return e;
};
const ok = (r: Round, ...who: string[]) => {
  for (const x of who.length ? who : ['rook']) {
    expect(r.outcomes[x]?.success, r.outcomes[x]?.reason).toBe(true);
    expect(r.outcomes[x]?.complete).toBe(true);
  }
  return r.world;
};
const act = (mode: string, args: V7Data = {}): V7Action => ({
  interface: id,
  args: { mode, ...args },
});
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const person = (w: V7World, who = 'rook') =>
  actor(w, who).extensionState[STATE] as V7Data | undefined;
const contacts = (w: V7World) =>
  Object.entries(w.state)
    .filter(([k]) => k.startsWith(`long:${id}:`))
    .map(([, v]) => v as V7Data);
const contact = (w: V7World): V7Data => {
  const c = contacts(w).at(-1);
  if (!c) throw new Error('Missing contact.');
  return c;
};
const stop = (w: V7World) => contact(w).stop as V7Data | null;
const measurement = (w: V7World, who = 'rook'): V7Data =>
  one(w, 'measured', who).data.measurement as V7Data;
const temperature = (w: V7World, who = 'rook') =>
  actor(w, who).vitals.temperature;
const energy = (w: V7World, who = 'rook') => actor(w, who).vitals.energy;
const all = (ids: string[], action: V7Action) =>
  Object.fromEntries(ids.map((x) => [x, action]));
const installed = (revisions = [...EARLIER, REVISION]) => {
  let g = initialLongWorld('long-ex27', 'long-culture-v2-showcase');
  for (const r of revisions)
    g = v7Clone(v7Install(g, continuousRegistry(g), r));
  return g;
};
/** Rook, Edda and Tarn each study one round. */
const LEARNED = (() => {
  const w = ok(
    step(installed(), { rook: LEARN, edda: LEARN, tarn: LEARN }),
    'rook',
    'edda',
    'tarn',
  );
  for (const x of ['rook', 'edda', 'tarn'])
    expect(actor(w, x).mastered).toContain(id);
  return w;
})();
/** The people at their spots with the given vitals; each assesses, Rook offers to the others and
 * each of them joins. Ready for a trial round. */
function form(
  w0: V7World,
  spots: Record<string, V7Point>,
  vitals: Partial<typeof VITALS> = {},
): V7World {
  let w = v7Clone(w0);
  const ids = Object.keys(spots),
    others = ids.filter((x) => x !== 'rook');
  for (const x of ids) {
    place(w, spots[x] ?? R, x);
    Object.assign(actor(w, x).vitals, { ...VITALS, ...vitals });
  }
  w = ok(step(w, all(ids, act('assess'))), ...ids);
  w = ok(step(w, { rook: act('offer', { partners: others }) }));
  const c = text(contact(w).contact);
  w = ok(step(w, all(others, act('join', { contact: c }))), ...others);
  // Joins of one round are listed in the world's order of people.
  expect(contact(w).status).toBe('joined');
  expect([...(contact(w).participants as string[])].sort()).toEqual(
    [...ids].sort(),
  );
  return w;
}
const OPEN2 = form(LEARNED, { rook: R, edda: E });
const OPEN3 = form(LEARNED, { rook: R, edda: E, tarn: T });
/** Body 9 in cave-1, below its air: the exchange warms and no damage occurs. */
const CAVE2 = form(LEARNED, { rook: CR, edda: CE }, { temperature: 9 });
const open2 = () => v7Clone(OPEN2);
const cave2 = () => v7Clone(CAVE2);
/** A rejected attempt leaves the world exactly as an idle round would. */
function refused(w: V7World, action: V7Action, reason: RegExp, who = 'rook') {
  const r = step(w, { [who]: action }),
    idle = step(w).world;
  expect(r.outcomes[who]?.success).toBe(false);
  expect(r.outcomes[who]?.reason).toMatch(reason);
  expect(types(r.world, who)).toEqual(types(idle, who));
  expect(actor(r.world, who).vitals).toEqual(actor(idle, who).vitals);
  expect(actor(r.world, who).position).toEqual(actor(idle, who).position);
  expect(person(r.world, who)).toEqual(person(idle, who));
  expect(actor(r.world, who).memory.knowledge).toEqual(
    actor(idle, who).memory.knowledge,
  );
  expect(contacts(r.world)).toEqual(contacts(idle));
}
/** The trial round of the given people and the same round with everyone waiting. */
function trialRound(w: V7World, ids: string[], mode = 'trial') {
  const r = step(w, all(ids, act(mode)));
  return { world: ok(r, ...ids), idle: step(w).world };
}
/** The exchange of forestPhysiology for this body in the open (no enclosure or layer). */
const openExchange = (w: V7World, before: number, who = 'rook') =>
  shelterTemperature(
    before,
    forestClimate(w, actor(w, who).position).temperature,
    0,
    false,
  ).temperature;

describe('passive thermal contact in ex27', () => {
  it('is registered last for long-ex27 with new names, learning 1, the size limit, no excluded word and every earlier package byte-identical', () => {
    const pkg = contactPackage();
    const ability = pkg.abilities[0];
    if (!ability) throw new Error('Missing ability.');
    expect(V7_PACKAGES.filter((p) => p.scope === 'long-ex27')[6]).toBe(pkg);
    expect(
      V7_PACKAGES.filter((p) => p.scope === 'long-ex27').slice(0, 7),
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
    expect(pkg.reuse?.source).toContain('shelterTemperature');
    expect(pkg.reuse?.source).toContain('layersOn');
    expect(pkg.reuse?.source).toContain('openRemember');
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
      references: {},
      practiceEvidence: `${PREFIX}measured`,
      execution: { duration: 1, interruption: 'cancel' },
    });
    expect(ability.learningEnergy).toBeUndefined();
    expect(Object.keys(ability.parameters.properties ?? {})).toEqual([
      'mode',
      'partners',
      'contact',
    ]);
    expect(ability.parameters.required).toEqual(['mode']);
    expect(ability.parameters.properties?.mode?.enum).toEqual([
      'assess',
      'offer',
      'join',
      'trial',
      'continue',
      'leave',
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
    expect(Object.keys(map)).toHaveLength(148);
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
    // Without this revision, a world of the earlier packages steps exactly as before.
    const plain = step(before, { rook: { interface: 'rest', args: {} } }).world;
    expect(contacts(plain)).toEqual([]);
    expect(person(plain)).toBeUndefined();
  });

  it('takes one study round without study energy and refuses before mastery at no cost', () => {
    const g = place(installed(), R);
    refused(g, act('assess'), /not mastered/);
    const r = step(g, { rook: LEARN }),
      idle = step(g).world;
    const w = ok(r);
    expect(w.events.find((e) => e.actor === 'rook')?.type).toBe('mastered');
    expect(actor(w).mastered).toContain(id);
    expect(actor(w).learning).toBeNull();
    expect(actor(w).vitals).toEqual(actor(idle).vitals);
  });

  it('assesses the body, the air and people in view for 0.2 energy, keeping the reserve, without a warming claim', () => {
    const w0 = form(LEARNED, { rook: R, edda: E });
    const w = ok(step(w0, { rook: act('assess') })),
      idle = step(w0).world;
    expect(types(w)).toEqual([`${PREFIX}assessed`]);
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    expect(temperature(w)).toBe(temperature(idle));
    expect(actor(w).vitals.satiety).toBe(actor(idle).vitals.satiety);
    const data = one(w, 'assessed').data;
    expect(data).toMatchObject({
      status: 'assessed',
      body: temperature(w0),
      indoor: false,
      enclosure: null,
      insulation: 0,
      layersOnYou: 0,
      inventory:
        'empty: no fuel, ignition material or insulation fibre is carried',
      contact: contact(w0).contact,
    });
    expect(text(data.outwardLoss)).toMatch(/^your body is warmer than the air/);
    expect((data.people as V7Data[])[0]).toMatchObject({
      id: 'edda',
      gap: 0.04,
      touching: true,
    });
    // Another person's private state is not disclosed.
    expect(JSON.stringify(data.people)).not.toMatch(/temperature|health/);
    expect(one(w, 'assessed').description).toContain(
      'Nothing here is a warming result',
    );
    expect(person(w)?.assessedTick).toBe(w.tick);
    const record = actor(w).memory.knowledge?.[`${id}:assessment`];
    expect(record).toMatchObject({ verified: false, subject: id });
    expect(w.events.some((e) => e.type === 'information-confirmed')).toBe(
      false,
    );
    // In cave-1 with a body colder than its air there is no outward loss to shield; below 7
    // the existing exertion refusal is reported.
    const cold = cave2();
    for (const x of ['rook', 'edda']) actor(cold, x).vitals.temperature = 5.4;
    const c = one(ok(step(cold, { rook: act('assess') })), 'assessed').data;
    expect(c).toMatchObject({
      indoor: true,
      enclosure: 'cave-1',
      insulation: 2,
      injury: 'cold damage continues at a body temperature below 7',
      exertion: 'controlled-exertion refuses effort below 7 now',
    });
    expect(text(c.outwardLoss)).toMatch(
      /^your body is not warmer than the air: there is no outward loss to shield/,
    );
    // Below 10.2 energy nothing is spent.
    const tired = open2();
    actor(tired).vitals.energy = 10.1;
    refused(tired, act('assess'), /below 10\.2/);
  });

  it('offers and joins as separate paid steps of separate people; an offer alone does nothing', () => {
    let w0 = v7Clone(LEARNED);
    for (const [x, p] of [
      ['rook', R],
      ['edda', E],
      ['tarn', T],
    ] as const) {
      place(w0, p, x);
      Object.assign(actor(w0, x).vitals, VITALS);
    }
    w0 = ok(step(w0, all(['rook', 'edda'], act('assess'))), 'rook', 'edda');
    // Refused offers cost nothing.
    refused(
      w0,
      act('offer', { partners: ['edda', 'tarn', 'kai'] }),
      /At most 2 partners/,
    );
    refused(
      w0,
      act('offer', { partners: ['juno'] }),
      /not a living person you see/,
    );
    refused(w0, act('offer', { partners: [] }), /1 or 2 people/);
    const r = step(w0, { rook: act('offer', { partners: ['Edda'] }) }),
      idle = step(w0).world;
    const w = ok(r);
    expect(types(w)).toEqual([`${PREFIX}offered`]);
    expect(energy(w)).toBeCloseTo(energy(idle) - 0.2, 8);
    for (const x of ['rook', 'edda', 'tarn'])
      expect(actor(w, x).vitals.temperature).toBe(
        actor(idle, x).vitals.temperature,
      );
    const c = contact(w),
      cid = text(c.contact);
    expect(c).toMatchObject({
      offeredBy: 'rook',
      invited: ['edda'],
      participants: ['rook'],
      status: 'offered',
      rounds: 0,
      stop: null,
    });
    expect(one(w, 'offered').description).toContain(
      'the offer itself does nothing',
    );
    // No automatic agreement: Edda's own record is untouched and nobody moved.
    expect(person(w, 'edda')?.contact).not.toBe(cid);
    expect(actor(w, 'edda').position).toEqual(E);
    // The offer alone runs no trial round and is refused again while it is open.
    refused(w, act('trial'), /Nobody else has joined/);
    refused(
      w,
      act('offer', { partners: ['edda'] }),
      /already in an open contact/,
    );
    // Joining is refused without a matching offer, without touching, or for an unknown contact.
    refused(w, act('join', { contact: cid }), /not offered to you/, 'tarn');
    refused(
      w,
      act('join', { contact: 'contact-0-x-1' }),
      /No open contact/,
      'edda',
    );
    refused(
      place(v7Clone(w), { x: 41.6, y: 3.1 }, 'edda'),
      act('join', { contact: cid }),
      /does not touch a participant/,
      'edda',
    );
    const j = step(w, { edda: act('join', { contact: cid }) }),
      still = step(w).world;
    const joined = ok(j, 'edda');
    expect(types(joined, 'edda')).toEqual([`${PREFIX}joined`]);
    expect(energy(joined, 'edda')).toBeCloseTo(energy(still, 'edda') - 0.2, 8);
    expect(temperature(joined, 'edda')).toBe(temperature(still, 'edda'));
    expect(person(joined, 'edda')).toMatchObject({
      contact: cid,
      status: 'joined',
      at: E,
    });
    expect(contact(joined)).toMatchObject({
      participants: ['rook', 'edda'],
      status: 'joined',
    });
    expect(contact(joined).joins).toEqual([
      { person: 'rook', tick: c.offeredTick, position: R },
      { person: 'edda', tick: joined.tick, position: E },
    ]);
    refused(joined, act('join', { contact: cid }), /already joined/, 'edda');
    // Three participants at most: an offer names at most two others, so nobody else can join.
    const full = v7Clone(OPEN3);
    expect(contact(full).participants).toEqual(['rook', 'tarn', 'edda']);
    place(full, { x: 40.6, y: 2.62 }, 'kai');
    actor(full, 'kai').mastered.push(id);
    refused(
      full,
      act('join', { contact: text(contact(full).contact) }),
      /not offered to you/,
      'kai',
    );
  });

  it('shields 10% of the outward loss for one touching participant, measured against the same round without contact', () => {
    const w0 = open2();
    const { world: w, idle } = trialRound(w0, ['rook', 'edda']);
    for (const x of ['rook', 'edda']) {
      expect(types(w, x)).toEqual([
        `${PREFIX}started`,
        `${PREFIX}measured`,
        `${PREFIX}ended`,
      ]);
      const m = measurement(w, x),
        before = temperature(w0, x),
        exchange = openExchange(w, before, x),
        loss = before - exchange;
      expect(loss).toBeGreaterThan(0.3);
      expect(m).toMatchObject({
        ran: true,
        round: 1,
        blockRound: 1,
        bodyBefore: before,
        exchangeWithoutContact: exchange,
        withoutContactAfter: temperature(idle, x),
        after: temperature(w, x),
        fraction: 0.1,
        touching: [x === 'rook' ? 'edda' : 'rook'],
        laterHeat: 0,
        result: 'reduced loss, still cooling',
      });
      expect(Number(m.outwardLoss)).toBeCloseTo(loss, 7);
      expect(Number(m.avoidedLoss)).toBeCloseTo(0.1 * loss, 7);
      expect(temperature(w, x) - temperature(idle, x)).toBeCloseTo(
        0.1 * loss,
        7,
      );
      expect(Number(m.netChange)).toBeLessThan(0);
      expect((m.visual as V7Data).state).toBe('reduced-loss');
      // 0.2 energy for the round; hunger and everything else as in the same round without it.
      expect(energy(w, x)).toBeCloseTo(energy(idle, x) - 0.2, 8);
      expect(actor(w, x).vitals.satiety).toBe(actor(idle, x).vitals.satiety);
      expect(actor(w, x).vitals.health).toBe(actor(idle, x).vitals.health);
      expect(actor(w, x).position).toEqual(actor(w0, x).position);
    }
    // Both bodies still cooled: the contact ends before any further round.
    expect(contact(w).status).toBe('ended');
    expect(stop(w)).toMatchObject({ causes: ['worsening'] });
    expect(text(stop(w)?.reason)).toMatch(
      /present means are insufficient for safe rewarming/,
    );
    expect(person(w, 'edda')).toMatchObject({ status: 'ended', block: 0 });
    expect((one(w, 'ended').data.visual as V7Data).pairs).toEqual([]);
    refused(w, act('continue'), /not joined an open contact/);
  });

  it('shields 20% with two touching participants and never more', () => {
    const { world: w, idle } = trialRound(v7Clone(OPEN3), [
      'rook',
      'edda',
      'tarn',
    ]);
    for (const x of ['rook', 'edda', 'tarn']) {
      const m = measurement(w, x),
        before = temperature(OPEN3, x),
        loss = before - openExchange(w, before, x);
      expect(m.fraction).toBe(0.2);
      expect((m.touching as string[]).length).toBe(2);
      expect(Number(m.avoidedLoss)).toBeCloseTo(0.2 * loss, 7);
      expect(temperature(w, x) - temperature(idle, x)).toBeCloseTo(
        0.2 * loss,
        7,
      );
    }
    // In a line Rook touches both (20%); each end touches only Rook (10%).
    const line = form(LEARNED, { rook: R, edda: E, tarn: W });
    const l = trialRound(line, ['rook', 'edda', 'tarn']).world;
    expect(measurement(l, 'rook').fraction).toBe(0.2);
    expect(measurement(l, 'edda').fraction).toBe(0.1);
    expect(measurement(l, 'tarn').fraction).toBe(0.1);
    expect(contact(l).measurements).toEqual([
      expect.objectContaining({ round: 1 }),
    ]);
  });

  it('gives no thermal benefit when the body is colder than the air and never reduces inward warming', () => {
    const { world: w, idle } = trialRound(cave2(), ['rook', 'edda']);
    for (const x of ['rook', 'edda']) {
      const m = measurement(w, x);
      expect(temperature(w, x)).toBe(temperature(idle, x));
      expect(temperature(w, x)).toBeGreaterThan(9);
      expect(m).toMatchObject({
        fraction: 0.1,
        outwardLoss: 0,
        avoidedLoss: 0,
        enclosure: 'cave-1',
        result:
          'no thermal benefit: your body was not warmer than the air, so there was no outward loss to shield',
      });
      expect((m.visual as V7Data).state).toBe('no-benefit');
    }
    // Neither cooled nor lost health: the contact pauses.
    expect(contact(w)).toMatchObject({ status: 'paused', rounds: 1 });
    expect(types(w)).toContain(`${PREFIX}paused`);
    // Rook's archived case: body about 5.4 in cave air near 8 to 11. No benefit, and the ongoing
    // cold damage ends the contact.
    const cold = cave2();
    for (const x of ['rook', 'edda']) actor(cold, x).vitals.temperature = 5.4;
    const c = trialRound(cold, ['rook', 'edda']);
    const m = measurement(c.world);
    expect(temperature(c.world)).toBe(temperature(c.idle));
    expect(actor(c.world).vitals.health).toBe(actor(c.idle).vitals.health);
    expect(m).toMatchObject({ avoidedLoss: 0, avoidedInjury: 0 });
    expect(Number(m.healthChange)).toBeLessThan(0);
    expect(stop(c.world)).toMatchObject({ causes: ['worsening'] });
  });

  it('acts on the exchange term alone: heat from a burning fire is added after it, unchanged', () => {
    // Two study rounds; the first does not complete the study.
    const studied = [0, 1].reduce((w) => {
      const r = step(w, {
        rook: { interface: 'learn', args: { ability: FIRE } },
      });
      expect(r.outcomes.rook?.success).toBe(true);
      return r.world;
    }, v7Clone(LEARNED));
    expect(actor(studied).mastered).toContain(FIRE);
    let w = studied;
    for (const [p, target] of [
      [AT_GRASS, GRASS],
      [AT_BRANCH, BRANCH],
    ] as const)
      w = ok(
        step(place(w, p), {
          rook: { interface: 'gather', args: { target, quantity: 1 } },
        }),
      );
    w.time = installed().time + CALM;
    place(w, R);
    const owned = (resource: string) => {
      const s = w.stacks.find(
        (s) => s.owner === 'rook' && s.resource === resource && !s.reservedFor,
      );
      if (!s) throw new Error(`Rook owns no ${resource}.`);
      return s.id;
    };
    const fire = (args: V7Data): V7Action => ({ interface: FIRE, args });
    w = ok(step(w, { rook: fire({ mode: 'inspect', ...A }) }));
    w = ok(
      step(w, {
        rook: fire({
          mode: 'prepare',
          ...A,
          use: 'tinder',
          item: owned('dry-grass'),
          quantity: 1,
        }),
      }),
    );
    w = ok(step(w, { rook: fire({ mode: 'resume' }) }));
    const bed = (g: V7World): V7Object => {
      const o = g.objects.find(
        (o) => o.kind === 'small-warming-fire' && o.spatial.x === A.x,
      );
      if (!o) throw new Error('Missing bed.');
      return o;
    };
    w = ok(
      step(w, {
        rook: fire({
          mode: 'prepare',
          target: bed(w).id,
          use: 'fuel',
          item: owned('branch'),
          quantity: 1,
        }),
      }),
    );
    w = form(w, { rook: R, edda: E });
    // The bed is set burning as if lit earlier (the ex27 fire test's constructed source).
    Object.assign(bed(w).data.fire as V7Data, {
      lit: true,
      embers: 3,
      litAt: w.tick,
      ignitions: 1,
    });
    const { world: lit, idle } = trialRound(w, ['rook', 'edda']);
    for (const x of ['rook', 'edda']) {
      const m = measurement(lit, x),
        before = temperature(w, x),
        exchange = openExchange(lit, before, x),
        heat = temperature(idle, x) - exchange;
      // The fire heated both in the same round without contact.
      expect(heat).toBeGreaterThan(0.001);
      expect(m.exchangeWithoutContact).toBe(exchange);
      expect(Number(m.laterHeat)).toBeCloseTo(heat, 7);
      // The shielding is a tenth of the exchange's loss, not of the loss net of fire heat.
      expect(Number(m.avoidedLoss)).toBeCloseTo(0.1 * (before - exchange), 7);
      expect(temperature(lit, x) - temperature(idle, x)).toBeCloseTo(
        0.1 * (before - exchange),
        7,
      );
      expect(Number(m.avoidedLoss)).not.toBeCloseTo(
        0.1 * (before - temperature(idle, x)),
        4,
      );
    }
  });

  it('adds the shielding before exertion heat, which it never changes', () => {
    // A constructed body update in which Rook paid both a trial round and an effort round of
    // controlled-exertion@1 (impossible through actions, one a round), to check the order.
    const base = open2(),
      tick = base.tick + 1,
      before = temperature(base);
    base.tick = tick;
    const effort = (w: V7World) => {
      w.state['collective:work:manual-test'] = {
        id: 'manual-test',
        owner: 'rook',
        ability: 'controlled-exertion',
        mode: 'limbs',
        status: 'active',
        initialWork: 1,
        completedWork: 1,
        remainingWork: 0,
        paidEnergy: 1,
        escrow: [],
        sources: [],
        x: R.x,
        y: R.y,
        target: null,
        outputs: [],
        lastPaid: tick,
        intensity: 1,
        effortTick: tick,
        effortEnergy: 1,
        bodyBefore: before,
        measurements: [],
        stopReason: null,
      };
      return w;
    };
    const paid = (w: V7World) => {
      for (const x of ['rook', 'edda'])
        Object.assign(person(w, x) ?? {}, { trialTick: tick, block: 1 });
      return w;
    };
    const body = (w: V7World) => {
      forestPhysiology(w, actor(w));
      return temperature(w);
    };
    const neither = body(v7Clone(base)),
      exertion = body(effort(v7Clone(base))),
      shielded = body(paid(v7Clone(base))),
      both = effort(paid(v7Clone(base)));
    const total = body(both),
      heat = 0.35 / 3,
      avoided = 0.1 * (before - neither);
    expect(exertion - neither).toBeCloseTo(heat, 7);
    expect(shielded - neither).toBeCloseTo(avoided, 7);
    expect(total - exertion).toBeCloseTo(avoided, 7);
    expect(total - shielded).toBeCloseTo(heat, 7);
    const m = measurement(both);
    expect(m.exchangeWithoutContact).toBe(neither);
    expect(Number(m.laterHeat)).toBeCloseTo(heat, 7);
    expect(m.withoutContactAfter).toBeCloseTo(exertion, 7);
  });

  it('combines with a loose insulation layer: it shields the loss that remains after the layer', () => {
    const LAYER = 'place-thermal-insulation';
    let w = ok(
      step(v7Clone(LEARNED), {
        rook: { interface: 'learn', args: { ability: LAYER } },
      }),
    );
    w = ok(
      step(place(w, AT_GRASS), {
        rook: { interface: 'gather', args: { target: GRASS, quantity: 1 } },
      }),
    );
    w = form(w, { rook: R, edda: E });
    // A calm dry night: no rain wets the cover.
    w.time = installed().time + CALM;
    const grass = w.stacks.find(
      (s) => s.owner === 'rook' && s.resource === 'dry-grass',
    );
    if (!grass) throw new Error('Rook owns no dry grass.');
    w = ok(
      step(w, {
        rook: {
          interface: LAYER,
          args: {
            mode: 'place',
            placement: 'cover',
            item: grass.id,
            quantity: 1,
          },
        },
      }),
    );
    const cover = w.objects.find(
      (o) => o.kind === 'loose-thermal-layer' && o.data.person === 'rook',
    );
    expect(cover?.data.status).toBe('placed');
    const { world: on, idle } = trialRound(w, ['rook', 'edda']);
    const m = measurement(on),
      before = temperature(w),
      bare = openExchange(on, before),
      layered = temperature(idle);
    // The layer already reduced this round's loss; the contact shields a tenth of the rest.
    expect(before - layered).toBeLessThan(before - bare - 0.001);
    expect(m.exchangeWithoutContact).toBe(layered);
    expect(Number(m.avoidedLoss)).toBeCloseTo(0.1 * (before - layered), 7);
    expect(temperature(on) - layered).toBeCloseTo(0.1 * (before - layered), 7);
    // Edda, without a layer, keeps the bare exchange.
    expect(measurement(on, 'edda').exchangeWithoutContact).toBe(
      openExchange(on, temperature(w, 'edda'), 'edda'),
    );
  });

  it('runs at most two trial rounds per assessment; continue needs the next round after a round that ran', () => {
    const ids = ['rook', 'edda'];
    let w = trialRound(cave2(), ids).world;
    expect(contact(w)).toMatchObject({ status: 'paused', rounds: 1 });
    w = trialRound(w, ids, 'continue').world;
    for (const x of ids) expect(types(w, x)).toContain(`${PREFIX}continued`);
    expect(contact(w)).toMatchObject({ status: 'paused', rounds: 2 });
    expect(measurement(w)).toMatchObject({ round: 2, blockRound: 2 });
    refused(w, act('continue'), /Two trial rounds were used/);
    refused(w, act('trial'), /assessment within the last 5 rounds and after/);
    w = ok(step(w, all(ids, act('assess'))), ...ids);
    w = trialRound(w, ids).world;
    expect(contact(w)).toMatchObject({ status: 'paused', rounds: 3 });
    // If one participant does not continue, the round does not run and continue is gone.
    const half = trialRound(cave2(), ids).world;
    const r = step(half, { rook: act('continue') }),
      idle = step(half).world;
    const solo = ok(r);
    expect(types(solo)).toEqual([
      `${PREFIX}continued`,
      `${PREFIX}interrupted`,
      `${PREFIX}paused`,
    ]);
    expect(temperature(solo)).toBe(temperature(idle));
    expect(energy(solo)).toBeCloseTo(energy(idle) - 0.2, 8);
    expect(contact(solo)).toMatchObject({ status: 'paused', rounds: 1 });
    refused(
      solo,
      act('continue'),
      /only directly after your first trial round/,
      'edda',
    );
    refused(solo, act('continue'), /Two trial rounds were used/);
    // A stale assessment does not start a trial.
    let late = cave2();
    for (let i = 0; i < 3; i++) late = step(late).world;
    refused(late, act('trial'), /within the last 5 rounds/);
  });

  it('ends on leave, death, collapse, movement, lost touch, the reserve or a missing measurement; nothing is refunded', () => {
    const cause = (w: V7World) => stop(w)?.causes;
    // Leave is free and immediate.
    const l = step(open2(), { edda: act('leave') }),
      idle = step(open2()).world;
    const left = ok(l, 'edda');
    expect(energy(left, 'edda')).toBe(energy(idle, 'edda'));
    expect(cause(left)).toEqual(['leave']);
    expect(types(left, 'edda')).toEqual([`${PREFIX}left`, `${PREFIX}ended`]);
    expect(person(left, 'edda')?.status).toBe('left');
    expect(person(left)?.status).toBe('ended');
    refused(left, act('trial'), /not joined an open contact/);
    refused(left, act('leave'), /no open contact/, 'edda');
    // Death.
    const dying = open2();
    // Death in this round's body update (health 20 keeps the body able to act until then).
    Object.assign(actor(dying, 'edda').vitals, {
      health: 20,
      temperature: -150,
    });
    const dead = step(dying).world;
    expect(actor(dead, 'edda').life?.deaths).toBe(1);
    expect(cause(dead)).toEqual(['death']);
    // Health below 20: a collapsed body cannot act.
    const weak = open2();
    actor(weak, 'edda').vitals.health = 15;
    expect(cause(step(weak).world)).toEqual(['inability']);
    // Any movement, even while still touching; moving apart also loses touch.
    const nudge = ok(
      step(open2(), {
        edda: {
          interface: 'navigate',
          args: { target: '', x: 41.08, y: 3.15 },
        },
      }),
      'edda',
    );
    expect(cause(nudge)).toEqual(['movement']);
    const apart = ok(
      step(open2(), {
        edda: { interface: 'navigate', args: { target: '', x: 41.6, y: 3.1 } },
      }),
      'edda',
    );
    expect(cause(apart)).toEqual(['movement', 'lost touch']);
    expect((one(apart, 'ended').data.visual as V7Data).pairs).toEqual([]);
    // Energy below 10.2 after a trial round (no refund), or while waiting.
    const low = cave2();
    actor(low, 'edda').vitals.energy = 10.3;
    const spent = trialRound(low, ['rook', 'edda']).world;
    expect(energy(spent, 'edda')).toBeCloseTo(10.1, 8);
    expect(cause(spent)).toEqual(['reserve']);
    const waiting = open2();
    actor(waiting, 'edda').vitals.energy = 10.1;
    expect(cause(step(waiting).world)).toEqual(['reserve']);
    // A trial round left without a complete measurement.
    const lost = open2();
    contact(lost).pendingTick = lost.tick;
    expect(cause(step(lost).world)).toEqual(['accounting']);
  });

  it('emits no reward or confirmation event and no excluded word in what people see', () => {
    const worlds = [
      trialRound(v7Clone(OPEN3), ['rook', 'edda', 'tarn']),
      trialRound(cave2(), ['rook', 'edda']),
    ];
    const shown: unknown[] = [];
    for (const { world: w, idle } of worlds) {
      expect(
        w.events.filter(
          (e) =>
            e.type === 'satisfaction' || e.type === 'information-confirmed',
        ),
      ).toEqual(
        idle.events.filter(
          (e) =>
            e.type === 'satisfaction' || e.type === 'information-confirmed',
        ),
      );
      for (const x of ['rook', 'edda']) {
        expect(actor(w, x).wellbeing.sources).toEqual(
          actor(idle, x).wellbeing.sources,
        );
        expect(actor(w, x).experience?.pleasure).toBe(
          actor(idle, x).experience?.pleasure,
        );
        shown.push(person(w, x), actor(w, x).memory.knowledge);
      }
      shown.push(
        ...w.events
          .filter((e) => e.interface === id || e.type.startsWith(PREFIX))
          .map((e) => [e.type, e.description, e.data]),
        contacts(w),
      );
    }
    for (const w of [OPEN2, OPEN3, CAVE2])
      shown.push(
        ...w.events
          .filter((e) => e.interface === id)
          .map((e) => [e.type, e.description, e.data]),
      );
    const all = JSON.stringify(shown);
    expect(all).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(all).not.toMatch(EXTRA_EXCLUDED);
    expect(all).not.toMatch(MENTION);
  });
});
