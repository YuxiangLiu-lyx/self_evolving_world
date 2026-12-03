import {
  forestClimate,
  showcaseClearPoint,
  showcaseSight,
  v7Clone,
  v7Distance,
  v7Remember,
} from '@self-evolving-world/world-core';
import type {
  V7Object,
  V7Point,
  V7ShowcasePolicy,
  V7World,
} from '@self-evolving-world/world-core';
import { clearSpot, round2 } from './long-culture.js';
import type { CultureLayout } from './long-culture.js';

/**
 * The showcase run (`long-culture-v2-showcase`): the culture v2 prompt and rules on the ex13
 * map, with ten people in four settlements that differ only in place, food and local cold, and
 * two people who arrive during the run. Nothing in any input names a settlement, a group or a
 * role. See docs/presentation/showcase-design.md.
 */

/** People in actor order. Tendencies, leanings, starting food knowledge and authored mastery
 * follow the culture v2 lists by index, so every leaning appears twice and every group of two
 * or more holds different leanings. The last two arrive during the run. */
export const SHOWCASE_PEOPLE = [
  { id: 'lin', name: 'Lin' },
  { id: 'moss', name: 'Moss' },
  { id: 'sol', name: 'Sol' },
  { id: 'kai', name: 'Kai' },
  { id: 'wren', name: 'Wren' },
  { id: 'ivo', name: 'Ivo' },
  { id: 'juno', name: 'Juno' },
  { id: 'tarn', name: 'Tarn' },
  { id: 'edda', name: 'Edda' },
  { id: 'rook', name: 'Rook' },
  { id: 'pell', name: 'Pell' },
  { id: 'nia', name: 'Nia' },
];
export interface ShowcaseFood {
  resource: 'berry' | 'root';
  /** Sources per person of the settlement, or one shared source when `shared`. */
  count: number;
  shared?: true;
  stock: number;
  interval: number;
  radius: number;
}
export interface ShowcaseSettlement {
  id: 'meadow' | 'pair' | 'solitary' | 'harsh';
  people: string[];
  center: V7Point;
  food: ShowcaseFood[];
}
/** Settlements: places only. The meadow is the culture v2 clearing with its commons at a
 * lower capacity; the pair and the solitary person have moderate food; the harsh group has
 * little food in a cold rocky area. */
export const SHOWCASE_SETTLEMENTS: ShowcaseSettlement[] = [
  {
    id: 'meadow',
    people: ['lin', 'moss', 'sol', 'kai'],
    center: { x: 14, y: 15 },
    food: [
      { resource: 'berry', count: 2, stock: 12, interval: 5, radius: 3.8 },
      { resource: 'root', count: 2, stock: 12, interval: 8, radius: 5.4 },
    ],
  },
  {
    id: 'pair',
    people: ['wren', 'ivo'],
    center: { x: 31, y: 32 },
    food: [
      { resource: 'berry', count: 1, stock: 8, interval: 20, radius: 3.8 },
      { resource: 'root', count: 1, stock: 8, interval: 32, radius: 3.8 },
    ],
  },
  {
    id: 'solitary',
    people: ['juno'],
    center: { x: 6, y: 32 },
    food: [
      { resource: 'berry', count: 1, stock: 8, interval: 20, radius: 3.2 },
      { resource: 'root', count: 1, stock: 8, interval: 32, radius: 3.2 },
    ],
  },
  {
    id: 'harsh',
    people: ['tarn', 'edda', 'rook'],
    center: { x: 40, y: 5 },
    food: [
      {
        resource: 'berry',
        count: 1,
        shared: true,
        stock: 3,
        interval: 40,
        radius: 3.8,
      },
      {
        resource: 'root',
        count: 1,
        shared: true,
        stock: 3,
        interval: 64,
        radius: 3.8,
      },
    ],
  },
];
/** Small berry bushes along the walkable routes from the outer settlements toward the meadow,
 * so that a person who follows food is led toward the others. Each holds 3 berries. */
export const SHOWCASE_TRAILS: { from: V7Point; to: V7Point; points: number }[] =
  [
    // Harsh area to the north ford.
    { from: { x: 40, y: 5 }, to: { x: 27.5, y: 12.5 }, points: 3 },
    // Pair to the south ford.
    { from: { x: 31, y: 32 }, to: { x: 24, y: 24.5 }, points: 2 },
    // Solitary person to the meadow.
    { from: { x: 6, y: 32 }, to: { x: 14, y: 15 }, points: 3 },
  ];
export const TRAIL_FOOD = { stock: 3, interval: 40 };
/** People who arrive during the run, at about 35% and 60% of the planned rounds, at points
 * between settlements. */
export const SHOWCASE_ARRIVALS: { id: string; tick: number; at: V7Point }[] = [
  { id: 'pell', tick: 105, at: { x: 19, y: 22 } },
  { id: 'nia', tick: 180, at: { x: 31, y: 15 } },
];
/** The cold rocky basin of the harsh group: full cold within 7 units of its centre, fading to
 * none at 13. Wild food inside it holds at most `wildStock` units. */
export const SHOWCASE_COLD = {
  id: 'north-basin',
  x: 40,
  y: 5,
  radius: 7,
  fade: 6,
  cold: 10,
  wildStock: 2,
};
/** Frozen limits and schedule. The arithmetic is in docs/presentation/showcase-design.md. */
export const SHOWCASE = {
  rounds: 300,
  firstWindow: 80,
  checkpoints: [80, 160, 240, 300],
  /** Hard model budget: the cost model plus 20%. */
  ordinaryCalls: 1_260,
  worldCalls: 115,
  tokens: 12_600_000,
  /** Generous, so that the deadline, not this count, ends development. */
  developments: 60,
  /** As the villages run: long navigations of twelve people. */
  workPerRound: 6_000_000,
  /** The run starts in late summer of the 800-round year (phase 0.47). */
  time: 375,
  /** The global cold season: it starts at round 90 (30%), reaches full strength at round 150
   * (50%) and lasts past the end. */
  pressure: {
    pressureStart: 90,
    difficultyStart: 150,
    recoveryStart: 700,
    recoveryEnd: 790,
    cold: 5,
  },
  reactions: {
    minPlanAge: 3,
    sightGap: 20,
    satiety: 25,
    heard: ['heard', 'message'],
  },
};

const settlementOf = (id: string) =>
  SHOWCASE_SETTLEMENTS.find((s) => s.people.includes(id));
/** People start on a small ring around their settlement's centre. */
function start(index: number): V7Point {
  const person = SHOWCASE_PEOPLE[index];
  if (!person) throw new Error('Unknown showcase person.');
  const arrival = SHOWCASE_ARRIVALS.find((a) => a.id === person.id);
  if (arrival) return arrival.at;
  const settlement = settlementOf(person.id);
  if (!settlement) throw new Error(`No settlement for ${person.id}.`);
  const i = settlement.people.indexOf(person.id),
    n = settlement.people.length;
  if (n === 1) return { ...settlement.center };
  const angle = (i * 2 * Math.PI) / n;
  return {
    x: round2(settlement.center.x + Math.cos(angle) * 2.2),
    y: round2(settlement.center.y + Math.sin(angle) * 2.2),
  };
}
function food(
  world: V7World,
  id: string,
  resource: 'berry' | 'root',
  at: V7Point,
  stock: number,
  interval: number,
): V7Object {
  const template = world.objects.find(
    (o) =>
      o.id === (resource === 'berry' ? 'start-0-berries' : 'start-0-roots'),
  );
  if (!template) throw new Error('Missing authored food template.');
  const spot = clearSpot(world, at, 0.65, 1);
  if (!spot) throw new Error(`No clear food site for ${id}.`);
  const object: V7Object = v7Clone(template);
  object.id = id;
  object.spatial.x = spot.x;
  object.spatial.y = spot.y;
  object.visual.state = 'ready';
  object.data = {
    ...object.data,
    stock,
    capacity: stock,
    interval,
    growth: 0,
    produced: 0,
  };
  return object;
}
function plant(world: V7World): void {
  for (const settlement of SHOWCASE_SETTLEMENTS) {
    const n = settlement.people.length;
    for (const [k, source] of settlement.food.entries()) {
      const units = source.shared ? source.count : source.count * n;
      for (let j = 0; j < units; j++) {
        // Spread around the ring, offset by kind so that bushes and patches alternate; a
        // shared source sits on its own side of the centre.
        const angle = source.shared
          ? -0.3 + k * 1.4
          : ((j + (k % 2) * 0.5) * 2 * Math.PI) / units +
            0.3 * (k % 2 ? 1 : -1);
        // Ids follow the culture v2 scheme (commons-KIND-PERSON-N) and name no settlement:
        // a shared source takes its first person's index.
        const person = settlement.people[source.shared ? 0 : j % n] ?? '',
          index = SHOWCASE_PEOPLE.findIndex((p) => p.id === person),
          number = source.shared ? 0 : Math.floor(j / n);
        world.objects.push(
          food(
            world,
            `commons-${source.resource}-${String(index)}-${String(number)}`,
            source.resource,
            {
              x: round2(settlement.center.x + Math.cos(angle) * source.radius),
              y: round2(settlement.center.y + Math.sin(angle) * source.radius),
            },
            source.stock,
            source.interval,
          ),
        );
      }
    }
  }
  let wild = 0;
  for (const trail of SHOWCASE_TRAILS)
    for (let j = 1; j <= trail.points; j++) {
      const f = j / (trail.points + 1);
      world.objects.push(
        food(
          world,
          `wild-berry-${String(wild++)}`,
          'berry',
          {
            x: round2(trail.from.x + (trail.to.x - trail.from.x) * f),
            y: round2(trail.from.y + (trail.to.y - trail.from.y) * f),
          },
          TRAIL_FOOD.stock,
          TRAIL_FOOD.interval,
        ),
      );
    }
}
/** The showcase layout: settlement starts and food. */
export const SHOWCASE_LAYOUT: CultureLayout = {
  people: SHOWCASE_PEOPLE,
  start: (_world, index) => start(index),
  food: plant,
};

/** Finish the showcase genesis (in place, before it is frozen): the late-summer start, scarce
 * wild food in the cold basin, the arrivals moved out of the world into the policy, and the
 * sight record that reactions compare against. */
export function showcaseWorld(world: V7World): V7World {
  const policy = world.config.longDevelopment;
  if (!policy) throw new Error('Missing long policy.');
  // After the culture slack values, which applyCulture sets.
  Object.assign(policy, SHOWCASE.pressure);
  world.time = SHOWCASE.time;
  // The season label of the start, so that round 1 brings no season change.
  world.state.season = forestClimate(world, { x: 5, y: 5 }).season;
  for (const object of world.objects)
    if (
      Number(object.data.stock) > SHOWCASE_COLD.wildStock &&
      world.resources.some(
        (r) => r.id === object.data.resource && r.nutrition > 0,
      ) &&
      !object.id.startsWith('commons-') &&
      v7Distance(object.spatial, SHOWCASE_COLD) <=
        SHOWCASE_COLD.radius + SHOWCASE_COLD.fade
    ) {
      object.data.stock = SHOWCASE_COLD.wildStock;
      object.data.capacity = SHOWCASE_COLD.wildStock;
    }
  const arrivals: V7ShowcasePolicy['arrivals'] = SHOWCASE_ARRIVALS.map(
    (arrival) => {
      const actor = world.actors.find((a) => a.id === arrival.id);
      if (!actor) throw new Error(`Missing arrival ${arrival.id}.`);
      const person = v7Clone(actor);
      person.memory = {
        ...person.memory,
        cells: [],
        objects: [],
        stacks: [],
        experiences: [],
        important: [],
      };
      return { tick: arrival.tick, at: { ...arrival.at }, actor: person };
    },
  );
  world.actors = world.actors.filter(
    (a) => !SHOWCASE_ARRIVALS.some((arrival) => arrival.id === a.id),
  );
  for (const arrival of arrivals)
    if (!showcaseClearPoint(world, arrival.at, arrival.actor.radius))
      throw new Error(`No clear arrival point for ${arrival.actor.id}.`);
  policy.showcase = {
    version: 1,
    cold: [
      {
        id: SHOWCASE_COLD.id,
        x: SHOWCASE_COLD.x,
        y: SHOWCASE_COLD.y,
        radius: SHOWCASE_COLD.radius,
        fade: SHOWCASE_COLD.fade,
        cold: SHOWCASE_COLD.cold,
      },
    ],
    arrivals,
    reactions: {
      ...SHOWCASE.reactions,
      heard: [...SHOWCASE.reactions.heard],
    },
  };
  showcaseSight(world);
  // Memories record the reduced wild stock that people can actually see.
  v7Remember(world);
  return world;
}
