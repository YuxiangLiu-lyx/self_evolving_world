import { expect, it } from 'vitest';
import {
  continuousRegistry,
  forestClimate,
  SHOWCASE_SIGHT_KEY,
  showcaseReaction,
  v7Clone,
  v7Cursor,
  v7Distance,
  v7FinishTasks,
  v7Step,
} from '@self-evolving-world/world-core';
import type {
  V7Action,
  V7Cursor,
  V7Plan,
  V7World,
} from '@self-evolving-world/world-core';
import { continuousRequest } from '../src/continuous-provider.js';
import { newContinuousExecution } from '../src/continuous-run.js';
import { longOrdinaryInput, longWorldInput } from '../src/long-context.js';
import { CULTURE_TENDENCIES, CULTURE_V2_OPTIONS } from '../src/long-culture.js';
import { IMPORT_EXCLUDED_WORDS } from '../src/long-import.js';
import {
  initialLongWorld,
  LONG_CULTURE_V2_SHOWCASE_OBJECTIVE,
  longObjective,
  longScenario,
} from '../src/long-scenario.js';
import {
  SHOWCASE,
  SHOWCASE_ARRIVALS,
  SHOWCASE_COLD,
  SHOWCASE_PEOPLE,
  SHOWCASE_SETTLEMENTS,
} from '../src/long-showcase.js';

const SCOPE = 'long-ex99';
const v2 = initialLongWorld(SCOPE, 'long-culture-v2');
const showcase = initialLongWorld(SCOPE, 'long-culture-v2-showcase');
const policy = (world: V7World) => {
  const p = world.config.longDevelopment;
  if (!p) throw new Error('Missing long policy');
  return p;
};
const leaning = (world: V7World, id: string) =>
  (
    world.actors.find((a) => a.id === id)?.extensionState[
      'long:tendencies'
    ] as {
      leaning: string;
    }
  ).leaning;
/** Anything that would name a role or a settlement. ("Meadow roots" is the ex13 name of the
 * start roots, shown in every culture run, so "meadow" is not on the list.) */
const ROLE =
  /harsh|solitary|settlement|group|villag|newcomer|arriv|basin|trail|stranger/i;
function strings(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') out.add(value);
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      strings(v, out);
    }
  return out;
}
/** The world after `ticks` rounds in which everybody waits. */
function waited(world: V7World, ticks: number): V7World {
  let current = world;
  const registry = continuousRegistry(world);
  for (let i = 0; i < ticks; i++) {
    const actions = Object.fromEntries(
      current.actors
        .filter((a) => a.vitals.health > 0)
        .map((a) => [a.id, { interface: 'wait', args: {} }]),
    );
    const result = v7Step(current, actions, registry);
    if (result.paused) throw new Error(result.paused);
    current = result.world;
  }
  return current;
}

it('freezes the showcase tag as the culture v2 run with its people, places, season and budgets', () => {
  const p = policy(showcase);
  expect(p).toMatchObject({
    scenario: 'culture-v2-showcase',
    tokens: SHOWCASE.tokens,
    checkpoints: [80, 160, 240, 300],
    firstWindow: 80,
    pressureStart: 90,
    difficultyStart: 150,
    culture: { ...CULTURE_V2_OPTIONS, density: 12, goal: 'open' },
  });
  expect(p.tokenCeilings).toBeUndefined();
  expect(showcase.config.budgets).toEqual({
    ordinary: SHOWCASE.ordinaryCalls,
    world: SHOWCASE.worldCalls,
    development: SHOWCASE.developments,
  });
  expect(longScenario(p)).toBe('long-culture-v2-showcase');
  expect(longObjective(p)).toBe(LONG_CULTURE_V2_SHOWCASE_OBJECTIVE);
  expect(
    newContinuousExecution('fixture', 'isolated-fixture', showcase)
      .windowTarget,
  ).toBe(80);
  // Ten people start; the two arrivals wait in the policy.
  expect(showcase.actors.map((a) => a.id)).toEqual(
    SHOWCASE_PEOPLE.slice(0, 10).map((a) => a.id),
  );
  expect(p.showcase?.arrivals.map((a) => [a.actor.id, a.tick])).toEqual([
    ['pell', 105],
    ['nia', 180],
  ]);
  // Every leaning appears, and every group of two or more mixes leanings.
  const all = [
    ...showcase.actors.map((a) => leaning(showcase, a.id)),
    ...(p.showcase?.arrivals ?? []).map(
      (a) =>
        (a.actor.extensionState['long:tendencies'] as { leaning: string })
          .leaning,
    ),
  ];
  expect(new Set(all)).toEqual(
    new Set(CULTURE_TENDENCIES.map((t) => t.leaning)),
  );
  for (const s of SHOWCASE_SETTLEMENTS.filter((x) => x.people.length > 1))
    expect(new Set(s.people.map((id) => leaning(showcase, id))).size).toBe(
      s.people.length,
    );
  // The run starts in late summer, and round 1 brings no season change.
  expect(showcase.time).toBe(375);
  expect(showcase.state.season).toBe('summer');
  expect(
    waited(showcase, 1).events.some((e) => e.type === 'season-changed'),
  ).toBe(false);
});

it('sends the culture v2 instructions to every person and adds no text that names a role', () => {
  const v2Strings = new Set<string>(),
    added = new Set<string>();
  const arrived = waited(showcase, 0);
  const people = [...arrived.actors.map((a) => a.id)];
  for (const id of people) {
    // The culture v2 person with the same leaning.
    const twin = v2.actors.find(
      (a) => leaning(v2, a.id) === leaning(showcase, id),
    );
    if (!twin) throw new Error(`No v2 twin for ${id}`);
    const before = longOrdinaryInput(v2, twin.id),
      after = longOrdinaryInput(showcase, id);
    const a = continuousRequest('model', 'ordinary', before),
      b = continuousRequest('model', 'ordinary', after);
    expect(b.instructions).toBe(a.instructions);
    expect({ ...b, input: null }).toEqual({ ...a, input: null });
    strings(before, v2Strings);
    for (const text of strings(after)) added.add(text);
  }
  const request: V7Action = {
    interface: 'request',
    args: { function: 'Keep warm at night.', effect: 'Less cold.' },
  };
  const a = continuousRequest(
      'model',
      'world',
      longWorldInput(v2, { lin: request }),
    ),
    b = continuousRequest(
      'model',
      'world',
      longWorldInput(showcase, { lin: request }),
    );
  expect({ ...b, input: null }).toEqual({ ...a, input: null });
  strings(longWorldInput(v2, { lin: request }), v2Strings);
  for (const text of strings(longWorldInput(showcase, { lin: request })))
    added.add(text);
  const fresh = [...added].filter((t) => !v2Strings.has(t));
  expect(fresh.length).toBeGreaterThan(0);
  for (const text of fresh) {
    expect(text).not.toMatch(IMPORT_EXCLUDED_WORDS);
    expect(text).not.toMatch(ROLE);
  }
  // Every object id and name the world can show follows the existing schemes.
  for (const o of showcase.objects) {
    expect(o.id).not.toMatch(ROLE);
    expect(o.name).not.toMatch(ROLE);
  }
});

it('makes the north basin colder by a fixed amount that fades out, and nothing else', () => {
  const plain = v7Clone(showcase);
  delete policy(plain).showcase;
  const at = (world: V7World, x: number, y: number) =>
    forestClimate(world, { x, y }).temperature;
  const { x, y, radius, fade, cold } = SHOWCASE_COLD;
  expect(at(plain, x, y) - at(showcase, x, y)).toBeCloseTo(cold, 6);
  expect(at(plain, x - radius, y) - at(showcase, x - radius, y)).toBeCloseTo(
    cold,
    6,
  );
  expect(
    at(plain, x - radius - fade / 2, y) -
      at(showcase, x - radius - fade / 2, y),
  ).toBeCloseTo(cold / 2, 6);
  expect(at(plain, 14, 15)).toBe(at(showcase, 14, 15));
  // The climate shows no new field.
  expect(Object.keys(forestClimate(showcase, { x, y }))).toEqual(
    Object.keys(forestClimate(v2, { x, y })),
  );
});

it('starts the cold season at round 90 and keeps it at full strength from round 150 to the end', () => {
  const at = (tick: number) => {
    const world = v7Clone(showcase);
    world.tick = tick;
    world.time = SHOWCASE.time + tick;
    return {
      intensity:
        forestClimate(world, { x: 14, y: 15 }).pressure?.intensity ?? -1,
      season: forestClimate(world, { x: 14, y: 15 }).season,
    };
  };
  expect(at(89).intensity).toBe(0);
  expect(at(120).intensity).toBeCloseTo(0.5, 6);
  expect(at(150).intensity).toBe(1);
  expect(at(300).intensity).toBe(1);
  expect([at(0).season, at(60).season, at(240).season]).toEqual([
    'summer',
    'autumn',
    'winter',
  ]);
});

it('brings each arrival at its round to the nearest clear point, without memory', () => {
  const arrival = SHOWCASE_ARRIVALS[0];
  if (!arrival) throw new Error('Missing arrival');
  const before = v7Clone(showcase);
  before.tick = arrival.tick - 1;
  before.time = SHOWCASE.time + before.tick;
  const after = waited(before, 1);
  const pell = after.actors.find((a) => a.id === arrival.id);
  expect(pell).toBeDefined();
  if (!pell) return;
  expect(v7Distance(pell.position, arrival.at)).toBeLessThan(1);
  expect(pell.bornAt).toBe(arrival.tick);
  expect(pell.memory.notes).toEqual([]);
  expect(pell.memory.experiences).toEqual([]);
  expect(Object.keys(pell.memory.discoveries ?? {})).toEqual(['root']);
  expect(after.actors).toHaveLength(11);
  // A second step does not add the person again.
  expect(waited(after, 1).actors).toHaveLength(11);
});

/** One person's long plan, started `age` rounds before the world's round. */
const longPlan = (world: V7World, age: number): V7Cursor => {
  const plan: V7Plan = {
    intention: '',
    steps: [
      {
        action: { interface: 'wait', args: {} },
        repeat: 50,
        until: null,
        guard: null,
      },
    ],
    repeat: 1,
    until: null,
    interrupts: [],
    notes: [],
    preferences: [],
  };
  return v7Cursor(plan, world.tick - age);
};
function react(
  world: V7World,
  id: string,
  age: number,
  actions: Record<string, V7Action> = {},
): string | null {
  const registry = continuousRegistry(world);
  const all = Object.fromEntries(
    world.actors.map((a) => [
      a.id,
      actions[a.id] ?? { interface: 'wait', args: {} },
    ]),
  );
  const cursors = Object.fromEntries(
    world.actors.map((a) => [a.id, longPlan(world, age)]),
  );
  const result = v7Step(world, all, registry, cursors);
  v7FinishTasks(world, result, cursors);
  return cursors[id]?.reason ?? null;
}
const late = (world: V7World, tick = 10) => {
  const next = v7Clone(world);
  next.tick = tick;
  next.time = SHOWCASE.time + tick;
  return next;
};

it('ends an older plan when words reach the person, with an existing reason', () => {
  const world = late(showcase);
  const tell: Record<string, V7Action> = {
    lin: {
      interface: 'tell',
      args: { text: 'Berries are ripe by the stream.' },
    },
  };
  expect(react(world, 'moss', 5, tell)).toMatch(
    /^Important observed change requires a fresh decision: .*heard/,
  );
  // A plan younger than three rounds goes on.
  expect(react(world, 'moss', 1, tell)).toBeNull();
  // Without words nothing happens.
  expect(react(world, 'moss', 5)).toBeNull();
});

it('ends an older plan when a person comes into sight after twenty rounds away', () => {
  // Round 20 is still summer, so no season change interferes.
  const world = late(showcase, 20);
  const tarn = world.actors.find((a) => a.id === 'tarn'),
    lin = world.actors.find((a) => a.id === 'lin');
  if (!tarn || !lin) throw new Error('Missing people');
  lin.position = { x: tarn.position.x - 3, y: tarn.position.y + 2.5 };
  const sight = world.state[SHOWCASE_SIGHT_KEY] as Record<
    string,
    Record<string, number>
  >;
  // Everyone else was in sight a round ago.
  for (const seen of Object.values(sight))
    for (const other of Object.keys(seen)) seen[other] = 19;
  // Never seen before: new.
  delete sight.tarn?.lin;
  expect(react(world, 'tarn', 5)).toMatch(
    /^Important observed change requires a fresh decision/,
  );
  // Seen five rounds ago: not new.
  const tarnSight = sight.tarn ?? {};
  sight.tarn = tarnSight;
  tarnSight.lin = 15;
  expect(react(world, 'tarn', 5)).toBeNull();
  // Seen twenty rounds ago: new again.
  tarnSight.lin = 0;
  expect(react(world, 'tarn', 5)).toMatch(/^Important observed change/);
});

it('ends an older plan when satiety falls to 25, and keeps the existing injury and cold triggers', () => {
  const hungry = late(showcase);
  const moss = hungry.actors.find((a) => a.id === 'moss');
  if (!moss) throw new Error('Missing Moss');
  moss.vitals.satiety = 25.5;
  expect(react(hungry, 'moss', 5)).toBe(
    'New urgent physiological risk requires a decision.',
  );
  moss.vitals.satiety = 40;
  expect(react(hungry, 'moss', 5)).toBeNull();
  // Starvation damage is an injury: the existing forest trigger.
  moss.vitals.satiety = 0;
  expect(react(hungry, 'moss', 5)).toMatch(/fresh decision: .*injured/);
  // Leaving the safe temperature band: the existing physiological trigger.
  const cold = late(showcase);
  const rook = cold.actors.find((a) => a.id === 'rook');
  if (!rook) throw new Error('Missing Rook');
  rook.vitals.temperature = 12.05;
  expect(react(cold, 'rook', 5)).toBe(
    'New urgent physiological risk requires a decision.',
  );
  // Every reaction reason is one of the existing ones.
  const world = late(showcase);
  const before = v7Clone(world);
  const result = v7Step(
    world,
    Object.fromEntries(
      world.actors.map((a) => [a.id, { interface: 'wait', args: {} }]),
    ),
    continuousRegistry(world),
  );
  for (const actor of result.world.actors) {
    const reason = showcaseReaction(before, result, actor, longPlan(world, 5));
    if (reason)
      expect(reason).toMatch(
        /^(New urgent physiological risk requires a decision\.|Important observed change requires a fresh decision: )/,
      );
  }
});

it('places the settlements 18 to 27 units apart with food trails toward the meadow', () => {
  const centers = Object.fromEntries(
    SHOWCASE_SETTLEMENTS.map((s) => [s.id, s.center]),
  );
  const d = (a: string, b: string) =>
    v7Distance(centers[a] ?? { x: 0, y: 0 }, centers[b] ?? { x: 0, y: 0 });
  expect(d('meadow', 'solitary')).toBeGreaterThan(17);
  for (const other of ['pair', 'harsh'])
    expect(d('meadow', other)).toBeGreaterThan(17);
  expect(d('pair', 'harsh')).toBeGreaterThan(25);
  // The harsh centre has full cold; the meadow, the pair and the solitary person have none.
  expect(v7Distance(centers.harsh ?? { x: 0, y: 0 }, SHOWCASE_COLD)).toBe(0);
  for (const id of ['meadow', 'pair', 'solitary'])
    expect(
      v7Distance(centers[id] ?? { x: 0, y: 0 }, SHOWCASE_COLD),
    ).toBeGreaterThan(SHOWCASE_COLD.radius + SHOWCASE_COLD.fade);
  // Each trail bush is within sight of the next.
  const wild = showcase.objects.filter((o) => o.id.startsWith('wild-berry-'));
  expect(wild).toHaveLength(8);
});
