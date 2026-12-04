import {
  continuousRegistry,
  v7AssertWorld,
  v7Clone,
  v7Distance,
  v7Freeze,
} from '@self-evolving-world/world-core';
import type {
  V7Object,
  V7Point,
  V7World,
} from '@self-evolving-world/world-core';
import {
  applyCulture,
  clearSpot,
  CULTURE_CLEARING,
  CULTURE_PEOPLE,
  CULTURE_TENDENCIES,
  CULTURE_V2_OPTIONS,
  round2,
} from './long-culture.js';
import type { CultureLayout } from './long-culture.js';
import { OPEN_GOAL_REPLACEMENTS } from './long-request.js';
import { initialLongWorld } from './long-scenario.js';
import { SHOWCASE_LAYOUT } from './long-showcase.js';

/**
 * The world of a local launcher run: the culture v2 genesis (`long-culture-v2`) with the
 * page's people, leanings and spawn layout. With the six culture v2 people and the ring layout
 * it is exactly the culture v2 world. Rules, prompts, interfaces and limits are culture v2's;
 * only the goal text (`launcherGoalEdit`), people, layout, rounds and call budgets come from the
 * page.
 */
export const LAUNCHER_LIMITS = { minPeople: 2, maxPeople: 12, maxRounds: 2000 };
/** The culture v2 open goal, the page's default goal text. */
export const OPEN_GOAL_TEXT = OPEN_GOAL_REPLACEMENTS[0]?.[1] ?? '';
export const DEFAULT_LEANINGS = CULTURE_TENDENCIES.map((t) => t.leaning);
export const DEFAULT_PEOPLE = CULTURE_PEOPLE.map((p, i) => ({
  name: p.name,
  leaning: DEFAULT_LEANINGS[i % DEFAULT_LEANINGS.length] ?? 'calm',
}));
export type LauncherLayout =
  { kind: 'ring' } | { kind: 'showcase' } | { kind: 'random'; seed: number };
export interface LauncherPerson {
  name: string;
  leaning: string;
}
export interface LauncherWorldOptions {
  scope: string;
  people: LauncherPerson[];
  layout: LauncherLayout;
  rounds: number;
}

/** Ids from names: lower-case letters and digits, unique; the culture v2 names keep their ids. */
export function launcherIds(
  people: readonly LauncherPerson[],
): { id: string; name: string }[] {
  const used = new Set<string>();
  return people.map((p) => {
    const stem =
      p.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24) || 'person';
    let id = /^[a-z]/.test(stem) ? stem : `p-${stem}`;
    for (let k = 2; used.has(id); k++) id = `${stem}-${String(k)}`;
    used.add(id);
    return { id, name: p.name.trim() };
  });
}

/** A small deterministic generator (xorshift32) for the random layout. */
function generator(seed: number): () => number {
  let x = seed >>> 0 || 0x9e3779b9;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x100000000;
  };
}
const WATER = new Set(['water', '~', 'W']);
const dry = (world: V7World, p: V7Point) =>
  !WATER.has(world.terrain[Math.floor(p.y)]?.[Math.floor(p.x)] ?? 'water');
function foodNear(
  world: V7World,
  id: string,
  resource: 'berry' | 'root',
  at: V7Point,
): void {
  const template = world.objects.find(
    (o) =>
      o.id === (resource === 'berry' ? 'start-0-berries' : 'start-0-roots'),
  );
  if (!template) throw new Error('Missing authored food template.');
  const spot = clearSpot(world, at, 0.65, 1);
  if (!spot) return;
  const object: V7Object = v7Clone(template);
  object.id = id;
  object.spatial.x = spot.x;
  object.spatial.y = spot.y;
  object.data = {
    ...object.data,
    stock: 20,
    capacity: 20,
    interval: resource === 'berry' ? 5 : 8,
    growth: 0,
    produced: 0,
  };
  world.objects.push(object);
}
/** Random starts at least 4 units apart on dry ground, each with a berry bush and a root patch. */
function randomLayout(seed: number): Omit<CultureLayout, 'people'> {
  const next = generator(seed);
  const angles: number[] = [];
  return {
    start: (world) => {
      for (let tries = 0; tries < 500; tries++) {
        const p = {
          x: round2(2 + next() * (world.config.width - 4)),
          y: round2(2 + next() * (world.config.height - 4)),
        };
        if (
          dry(world, p) &&
          world.actors.every((a) => v7Distance(a.position, p) >= 4)
        ) {
          angles.push(next() * 2 * Math.PI);
          return p;
        }
      }
      throw new Error('No random start found; try another seed.');
    },
    food: (world) => {
      world.actors.forEach((actor, i) => {
        const a = angles[i] ?? 0;
        for (const [resource, offset] of [
          ['berry', 0],
          ['root', Math.PI],
        ] as const)
          foodNear(world, `commons-${resource}-${String(i)}-0`, resource, {
            x: round2(actor.position.x + Math.cos(a + offset) * 3.8),
            y: round2(actor.position.y + Math.sin(a + offset) * 3.8),
          });
      });
    },
  };
}
export function launcherLayout(
  layout: LauncherLayout,
  people: readonly { id: string; name: string }[],
): CultureLayout {
  if (layout.kind === 'ring') return { ...CULTURE_CLEARING, people };
  // The showcase run's settlement starts and food, as starting positions only: person i
  // starts where the showcase run's person i starts. Local cold, arrivals and reactions are
  // not part of a spawn layout.
  if (layout.kind === 'showcase') return { ...SHOWCASE_LAYOUT, people };
  return { ...randomLayout(layout.seed), people };
}

export function launcherWorld(options: LauncherWorldOptions): V7World {
  const count = options.people.length;
  if (count < LAUNCHER_LIMITS.minPeople || count > LAUNCHER_LIMITS.maxPeople)
    throw new Error(
      `A run has ${String(LAUNCHER_LIMITS.minPeople)} to ${String(LAUNCHER_LIMITS.maxPeople)} people.`,
    );
  if (
    !Number.isSafeInteger(options.rounds) ||
    options.rounds < 1 ||
    options.rounds > LAUNCHER_LIMITS.maxRounds
  )
    throw new Error(
      `Rounds must be 1 to ${String(LAUNCHER_LIMITS.maxRounds)}.`,
    );
  // The culture v2 genesis supplies every policy value; the plain long world is what
  // culture v2 applies its switches to.
  const reference = initialLongWorld(options.scope, 'long-culture-v2');
  const world = v7Clone(initialLongWorld(options.scope, 'long'));
  const policy = v7Clone(reference.config.longDevelopment);
  if (!policy || !world.config.experience || !reference.config.experience)
    throw new Error('Missing culture v2 policy.');
  world.config.longDevelopment = policy;
  world.config.budgets = { ...reference.config.budgets };
  world.config.computation = { ...reference.config.computation };
  world.config.experience.targetRounds =
    reference.config.experience.targetRounds;
  // applyCulture places people only when the count differs from the template's.
  if (count === world.actors.length) world.actors = world.actors.slice(0, 1);
  const people = launcherIds(options.people);
  const cultured = applyCulture(
    world,
    { ...CULTURE_V2_OPTIONS, density: count },
    launcherLayout(options.layout, people),
  );
  cultured.actors.forEach((actor, i) => {
    const leaning = options.people[i]?.leaning.trim();
    const tendencies = actor.extensionState['long:tendencies'];
    if (
      leaning &&
      tendencies &&
      typeof tendencies === 'object' &&
      !Array.isArray(tendencies)
    )
      actor.extensionState['long:tendencies'] = { ...tendencies, leaning };
  });
  v7AssertWorld(cultured, continuousRegistry(cultured));
  return v7Freeze(cultured);
}

/** The run's limits on top of culture v2: one window of the chosen rounds, no token ceiling and
 * no binding attempt budget (the launcher stops on its call budgets per role). */
export function launcherRunWorld(
  options: LauncherWorldOptions,
  budgets: { decision: number; world: number },
): V7World {
  const world = v7Clone(launcherWorld(options));
  const policy = world.config.longDevelopment;
  if (!policy) throw new Error('Missing long policy.');
  policy.checkpoints = [options.rounds];
  policy.firstWindow = options.rounds;
  delete policy.tokenCeilings;
  policy.tokens = 1_000_000_000_000;
  // The launcher stops on its own call budgets per role, which count every request including
  // repairs; the world's attempt budgets stay only as a far backstop.
  world.config.budgets = {
    ordinary: Math.max(1_000_000, budgets.decision),
    world: Math.max(1_000_000, budgets.world),
    development: 1000,
  };
  return v7Freeze(world);
}

/** Replace the culture v2 open goal by the page's goal text wherever an ordinary request states
 * it: the start of the instructions and `packet.goal`. Unchanged text leaves the request as is. */
export function launcherGoalEdit<
  T extends {
    instructions: string;
    input: { role: string; content: string }[];
  },
>(request: T, goal: string): T {
  const text = goal.trim();
  if (
    !text ||
    text === OPEN_GOAL_TEXT ||
    !request.instructions.startsWith(OPEN_GOAL_TEXT)
  )
    return request;
  const content = request.input[0]?.content ?? '';
  let input = request.input;
  try {
    const parsed = JSON.parse(content) as { packet?: { goal?: unknown } };
    if (parsed.packet && parsed.packet.goal === OPEN_GOAL_TEXT) {
      parsed.packet.goal = text;
      input = [
        { ...request.input[0], role: 'user', content: JSON.stringify(parsed) },
        ...request.input.slice(1),
      ];
    }
  } catch {
    // Not a JSON packet: only the instructions change.
  }
  return {
    ...request,
    instructions: text + request.instructions.slice(OPEN_GOAL_TEXT.length),
    input,
  };
}
