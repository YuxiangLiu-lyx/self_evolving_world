import type {
  V7Actor,
  V7Cursor,
  V7Point,
  V7World,
  V7RoundResult,
  V7ShowcasePolicy,
} from './continuous-types.js';
import { v7Clone, v7RoundNumber } from './continuous-data.js';
import {
  v7Distance,
  v7Inside,
  v7Obstacles,
  v7SegmentClear,
} from './continuous-geometry.js';
import { v7Observe } from './continuous-observation.js';

/**
 * Opt-in rules of the showcase run (`longDevelopment.showcase`). Every earlier archive lacks the
 * field, so each function here is a no-op for it and replays unchanged. None of these rules adds
 * text to what agents see: local cold changes only the existing temperature value, an arrival is
 * a person who appears, and a reaction reuses the existing decision reasons.
 */
export { showcaseCold } from './long-showcase-climate.js';
export const SHOWCASE_SIGHT_KEY = 'showcase:sight';

function policy(world: V7World): V7ShowcasePolicy | undefined {
  return world.config.longDevelopment?.showcase;
}

/** Candidate points around a desired start, nearest first, in a fixed order. */
function candidates(at: V7Point): V7Point[] {
  const points: V7Point[] = [{ ...at }];
  for (let radius = 0.5; radius <= 6; radius += 0.5)
    for (let index = 0; index < 24; index++)
      points.push({
        x: v7RoundNumber(at.x + radius * Math.cos((index * Math.PI) / 12)),
        y: v7RoundNumber(at.y + radius * Math.sin((index * Math.PI) / 12)),
      });
  return points;
}
/** The nearest clear dry point for a body of `radius` near `at`, or null. */
export function showcaseClearPoint(
  world: V7World,
  at: V7Point,
  radius: number,
): V7Point | null {
  const obstacles = v7Obstacles(world);
  return (
    candidates(at).find((p) => {
      const ground = world.terrain[Math.floor(p.y)]?.[Math.floor(p.x)];
      return (
        ground !== undefined &&
        ground !== '~' &&
        v7Inside(world, p, radius) &&
        v7SegmentClear(p, p, radius, obstacles) &&
        world.actors.every(
          (a) => v7Distance(a.position, p) > a.radius + radius + 0.2,
        )
      );
    }) ?? null
  );
}

/** Add each person whose arrival round has come, at the nearest clear point. */
export function showcaseArrivals(world: V7World): void {
  for (const arrival of policy(world)?.arrivals ?? []) {
    if (
      arrival.tick !== world.tick ||
      world.actors.some((a) => a.id === arrival.actor.id)
    )
      continue;
    const actor = v7Clone(arrival.actor);
    const spot = showcaseClearPoint(world, arrival.at, actor.radius);
    if (!spot)
      throw new Error(`No clear arrival point for ${arrival.actor.id}.`);
    actor.position = spot;
    actor.bornAt = world.tick;
    actor.life = {
      total: actor.life?.total ?? 3,
      deaths: 0,
      spawn: { ...spot },
      lastDeath: null,
    };
    world.actors.push(actor);
  }
}

type Sight = Record<string, Record<string, number>>;
function sightOf(world: V7World): Sight {
  const value = world.state[SHOWCASE_SIGHT_KEY];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Sight)
    : {};
}
/** Record, for every living person, the last round each other person was in sight. */
export function showcaseSight(world: V7World): void {
  if (!policy(world)) return;
  const sight = v7Clone(sightOf(world));
  for (const actor of world.actors.filter((a) => a.vitals.health > 0)) {
    const seen = (sight[actor.id] ??= {});
    for (const other of v7Observe(world, actor.id).actors)
      seen[other.id] = world.tick;
  }
  world.state[SHOWCASE_SIGHT_KEY] = sight;
}

/** The decision reason a reaction gives, or null. Reasons are the existing ones, so no new text
 * reaches the person; the observation itself shows what changed. */
export function showcaseReaction(
  before: V7World,
  result: V7RoundResult,
  actor: V7Actor,
  cursor: V7Cursor,
): string | null {
  const reactions = policy(result.world)?.reactions;
  const old = before.actors.find((a) => a.id === actor.id);
  if (
    !reactions ||
    !old ||
    cursor.reason ||
    actor.vitals.health <= 0 ||
    result.world.tick - cursor.startedAt < reactions.minPlanAge
  )
    return null;
  if (
    old.vitals.satiety > reactions.satiety &&
    actor.vitals.satiety <= reactions.satiety
  )
    return 'New urgent physiological risk requires a decision.';
  const words = result.world.events.some(
    (e) =>
      reactions.heard.includes(e.type) &&
      (e.type === 'heard' ? e.actor === actor.id : e.target === actor.id) &&
      e.actor !== null,
  );
  const last = sightOf(before)[actor.id] ?? {};
  const newcomer = v7Observe(result.world, actor.id).actors.some((other) => {
    const seen = last[other.id];
    return seen === undefined || before.tick - seen >= reactions.sightGap;
  });
  return words || newcomer
    ? 'Important observed change requires a fresh decision: ' +
        result.world.events
          .filter((e) => e.actor === actor.id || e.target === actor.id)
          .map((e) => e.type)
          .join(', ')
    : null;
}
