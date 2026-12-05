import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type {
  CinemaCapability,
  CinemaCost,
  CinemaStats,
} from '../apps/viewer/src/continuous-cinema-data.js';
import type { GrowthEntry } from '../apps/viewer/src/observatory-presentation.js';

/*
 * Run statistics for the closing cinema card. The functions below are pure: they take the
 * facts read from an archive and compute every number on the card. `archiveFacts` is the
 * only reader. The cost measure is the showcase design's (docs/presentation/showcase-design.md,
 * "Size and cost model"): an actor-round is one living person in one round, and tokens are
 * measured usage, or the reservation where usage is unknown.
 */

/** One recorded round: its tick and the number of living people who acted in it. */
export interface RoundRecord {
  tick: number;
  acting: number;
}
/** One model call: the round it was made in, its measured usage (null when unknown) and
 * its reservation. */
export interface CallRecord {
  tick: number;
  usage: number | null;
  reserved: number;
}
/** What the card needs of one archive. */
export interface RunFacts {
  run: string;
  rounds: RoundRecord[];
  calls: CallRecord[];
  /** People at round 0. */
  genesis: number;
  /** Scheduled arrivals of the configuration. */
  arrivals: { actor: string; name: string; round: number }[];
  /** The world at the last recorded round. */
  final: {
    tick: number;
    people: { id: string; alive: boolean; deaths: number }[];
  };
}

/**
 * Tokens per actor-round over the recorded rounds up to `through` (all of them by default).
 * Every call made up to and including that round counts, so a whole record counts every
 * call it holds, including decisions taken in its last round.
 */
export function actorRoundCost(
  facts: Pick<RunFacts, 'run' | 'rounds' | 'calls'>,
  through = Math.max(...facts.rounds.map((r) => r.tick)),
): CinemaCost {
  const rounds = facts.rounds.filter((r) => r.tick <= through);
  if (!rounds.length)
    throw new Error(
      `${facts.run} has no recorded round to ${String(through)}.`,
    );
  const from = Math.min(...rounds.map((r) => r.tick)) - 1;
  const calls = facts.calls.filter((c) => c.tick >= from && c.tick <= through);
  const actorRounds = rounds.reduce((a, r) => a + r.acting, 0);
  const tokens = calls.reduce((a, c) => a + (c.usage ?? c.reserved), 0);
  if (!actorRounds) throw new Error(`${facts.run} has no actor-rounds.`);
  return {
    run: facts.run,
    from,
    through,
    actorRounds,
    calls: calls.length,
    reserved: calls.filter((c) => c.usage === null).length,
    tokens,
    perActorRound: tokens / actorRounds,
  };
}

/** Accepted development packages with their names and successful uses, in round order. */
export function grownCapabilities(
  growth: readonly GrowthEntry[],
): CinemaCapability[] {
  return growth.flatMap((entry) =>
    entry.handoffs
      .filter((h) => h.status === 'accepted')
      .flatMap((h) =>
        h.packages.map((pkg): CinemaCapability => {
          const abilities = entry.abilities.filter((a) => a.package === pkg);
          const people = new Set(
            abilities.flatMap((a) =>
              a.uses.filter((u) => u.rounds > 0).map((u) => u.actor),
            ),
          );
          return {
            package: pkg,
            name: abilities.map((a) => a.name).join(' / ') || pkg,
            development: h.id,
            round: entry.tick,
            askedBy: entry.requests
              .filter((r) => r.decision === 'develop')
              .map((r) => r.actor),
            uses: abilities.reduce(
              (a, x) => a + x.uses.reduce((b, u) => b + u.rounds, 0),
              0,
            ),
            people: people.size,
          };
        }),
      ),
  );
}

/** The closing card of one run, with the same cost measure for its baselines. */
export function runStatistics(
  facts: RunFacts,
  growth: readonly GrowthEntry[],
  baselines: readonly CinemaCost[],
): CinemaStats {
  const cost = actorRoundCost(facts);
  if (facts.final.tick !== cost.through)
    throw new Error(
      `${facts.run}: the final world is at round ${String(facts.final.tick)}, the record ends at ${String(cost.through)}.`,
    );
  const alive = facts.final.people.filter((p) => p.alive).length;
  return {
    run: facts.run,
    through: cost.through,
    rounds: facts.rounds.length,
    genesis: facts.genesis,
    arrivals: facts.arrivals.map((a) => ({
      ...a,
      arrived: a.round <= cost.through,
    })),
    alive,
    dead: facts.final.people.length - alive,
    deaths: facts.final.people.reduce((a, p) => a + p.deaths, 0),
    capabilities: grownCapabilities(growth),
    cost,
    baselines: [...baselines],
  };
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const array = (value: unknown): unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : [];
const read = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8')) as unknown;

/**
 * Reads the card's facts from an archive: the replay's rounds (a round's recorded actions
 * are those of the people alive at its start), the configured arrivals, the calls of
 * `execution.json` and its final world.
 */
export function archiveFacts(directory: string, run: string): RunFacts {
  const index = object(read(resolve(directory, 'replay.json')));
  const rounds: RoundRecord[] = [];
  let initial: Record<string, unknown> | null = null;
  for (const part of array(index.segments)) {
    const segment = object(read(resolve(directory, String(object(part).path))));
    initial ??= object(segment.initial);
    for (const value of array(segment.rounds)) {
      const r = object(value);
      if (typeof r.tick === 'number')
        rounds.push({
          tick: r.tick,
          acting: Object.keys(object(r.actions)).length,
        });
    }
  }
  const showcase = object(
    object(object(object(initial).config).longDevelopment).showcase,
  );
  const execution = object(read(resolve(directory, 'execution.json')));
  const world = object(execution.world);
  return {
    run,
    rounds,
    calls: array(execution.attempts).map((value) => {
      const a = object(value);
      const usage = object(a.usage);
      const measured =
        typeof usage.inputTokens === 'number' &&
        typeof usage.outputTokens === 'number'
          ? usage.inputTokens + usage.outputTokens
          : null;
      return {
        tick: Number(a.tick),
        usage: measured,
        reserved: Number(a.reservedTokens) || 0,
      };
    }),
    genesis: array(object(initial).actors).length,
    arrivals: array(showcase.arrivals).map((value) => {
      const a = object(value);
      const actor = object(a.actor);
      return {
        actor: String(actor.id),
        name: String(actor.name),
        round: Number(a.tick),
      };
    }),
    final: {
      tick: Number(world.tick),
      people: array(world.actors).map((value) => {
        const a = object(value);
        const health = Number(object(a.vitals).health);
        const life = object(a.life);
        return {
          id: String(a.id),
          alive: health > 0,
          // Without a lives record, a person at zero health died once.
          deaths:
            typeof life.deaths === 'number' ? life.deaths : health > 0 ? 0 : 1,
        };
      }),
    },
  };
}
