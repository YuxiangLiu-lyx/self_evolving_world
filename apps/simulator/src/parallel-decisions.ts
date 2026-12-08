import { createHash } from 'node:crypto';
import {
  v7Clone,
  v7Signature,
  v7TaskAction,
} from '@self-evolving-world/world-core';
import type { V7Cursor, V7World } from '@self-evolving-world/world-core';
import type {
  ContinuousModelInput,
  V7Provider,
  V7ProviderResult,
} from './continuous-provider.js';
import type { V7Execution } from './continuous-run-types.js';
import {
  longOrdinaryInput,
  longRetrieve,
  parseLongDecision,
} from './long-context.js';
import type { LongRetrieval } from './long-context.js';

/** A short digest of one pipeline request. The provider ledger records it, so that a ledger
 * entry can be joined to the archived call record whose input it answered. */
export function requestDigest(
  role: 'ordinary' | 'world',
  input: ContinuousModelInput,
): string {
  // The JSON form, as the archive keeps it: a field that is undefined in memory is absent there.
  const stored = JSON.parse(JSON.stringify({ role, input })) as unknown;
  return createHash('sha256')
    .update(v7Signature(stored))
    .digest('hex')
    .slice(0, 16);
}

/** One request that is on its way to the model. */
export interface CallInFlight {
  digest: string;
  role: 'ordinary' | 'world';
  actor: string;
  /** The round the request decides (the world's tick plus one). */
  round: number;
  since: string;
  /** Sent ahead of the controller, for a person it has not reached yet. */
  ahead: boolean;
}
export interface ParallelDecisions {
  provider: V7Provider;
  inFlight(): CallInFlight[];
  /** Replies the controller took from requests sent ahead. */
  answeredAhead(): number;
  /** Requests sent ahead that the controller never asked for (none when the inputs match). */
  unused(): number;
}
interface Snapshot {
  world: V7World;
  cursor: V7Cursor | undefined;
  retrieval: LongRetrieval | undefined;
}

/**
 * The decision calls of one round in parallel, without changing what the controller does.
 *
 * The continuous controller asks for one person's decision at a time, in actor order, each from
 * the round-start world and that person's own task and query results. When it asks for the
 * first of them, this provider also sends the requests of the other people that need a decision
 * this round, built with the controller's own input builder, and, when such a reply is a query
 * batch, the follow-up the controller will build from it. The controller then gets each reply
 * from the request with the same digest; a request it builds differently is simply sent then.
 * So the controller's order, its inputs, the archive and resume stay as they are: for the same
 * replies a run is the same with and without this provider. Only long-context worlds (every
 * launcher world) are sent ahead; others go through unchanged.
 */
export function parallelDecisions(options: {
  provider: V7Provider;
  /** The controller's state as last saved (it saves before each request). */
  state: () => V7Execution | null;
  onChange?: (calls: CallInFlight[]) => void;
  log?: (message: string) => void;
  /** At most this many requests sent ahead at once. */
  limit?: number;
  /** Calls left in a role's budget, as its ledger counts them. Calls in flight count too, so
   * that sending ahead never spends more than one call at a time would. */
  remaining?: (role: 'ordinary' | 'world') => number;
  now?: () => number;
}): ParallelDecisions {
  const limit = options.limit ?? 6,
    now = options.now ?? Date.now;
  const flight = new Map<number, CallInFlight>();
  const ready = new Map<
    string,
    { round: number; actor: string; reply: Promise<V7ProviderResult> }
  >();
  const started = new Set<string>();
  const queue: { key: string; run: () => void }[] = [];
  let serial = 0,
    sentAhead = 0,
    answered = 0,
    unused = 0,
    frozen: { tick: number; world: V7World } | null = null;
  const changed = () => options.onChange?.([...flight.values()]);
  const send = (
    role: 'ordinary' | 'world',
    input: ContinuousModelInput,
    actor: string,
    round: number,
    early: boolean,
  ): Promise<V7ProviderResult> => {
    const id = ++serial;
    flight.set(id, {
      digest: requestDigest(role, input),
      role,
      actor,
      round,
      since: new Date(now()).toISOString(),
      ahead: early,
    });
    changed();
    const settle = () => {
      flight.delete(id);
      if (early) {
        sentAhead -= 1;
        queue.shift()?.run();
      }
      changed();
    };
    if (early) sentAhead += 1;
    const reply = options.provider(role, input);
    reply.then(settle, settle);
    return reply;
  };
  const enqueue = (key: string, run: () => void) => {
    if (sentAhead < limit) run();
    else queue.push({ key, run });
  };
  /** One person's requests of this round, ahead of the controller. */
  const chain = (actor: string, round: number, snap: Snapshot) => {
    const flying = [...flight.values()].filter(
      (c) => c.role === 'ordinary',
    ).length;
    // No budget left beyond the calls in flight: the controller asks (and stops) itself.
    if (options.remaining && options.remaining('ordinary') - flying <= 0)
      return;
    const input = longOrdinaryInput(
      snap.world,
      actor,
      snap.cursor,
      snap.retrieval,
    );
    const reply = send('ordinary', input, actor, round, true);
    ready.set(requestDigest('ordinary', input), { round, actor, reply });
    // A failed request ahead is the controller's failure once it asks; never an unhandled one.
    reply.catch(() => undefined);
    void reply.then(
      (result) => {
        let queries;
        try {
          queries = parseLongDecision(result.text).queries;
        } catch {
          return;
        }
        if (!queries.length || input.longContext.remainingQueryBatches <= 0)
          return;
        if (options.state()?.world.tick !== snap.world.tick) return;
        // The query results the controller will add when it accepts this reply.
        let results: unknown[];
        try {
          results = longRetrieve(snap.world, actor, 'ordinary', queries);
        } catch {
          return;
        }
        const retrieval: LongRetrieval = {
          tick: snap.world.tick,
          batches: (snap.retrieval?.batches ?? 0) + 1,
          results: [...(snap.retrieval?.results ?? []), ...results],
        };
        enqueue(`${String(snap.world.tick)}:${actor}`, () => {
          chain(actor, round, { ...snap, retrieval });
        });
      },
      () => undefined,
    );
  };
  const sendAhead = (state: V7Execution, current: string | null) => {
    const world = state.world;
    if (
      !world.config.longDevelopment ||
      world.config.collective ||
      state.barrier ||
      state.phase !== 'running'
    )
      return;
    // The round-start world, kept as it is while the controller goes on.
    const start =
      frozen?.tick === world.tick
        ? frozen.world
        : (frozen = { tick: world.tick, world: v7Clone(world) }).world;
    const round = world.tick + 1;
    if (current) started.add(`${String(world.tick)}:${current}`);
    // The controller's loop: living people not learning, without an executable task.
    for (const actor of world.actors.filter((a) => a.vitals.health > 0)) {
      if (actor.learning) continue;
      const key = `${String(world.tick)}:${actor.id}`;
      if (started.has(key)) continue;
      const cursor = state.cursors[actor.id];
      if (cursor && v7TaskAction(world, actor.id, cursor)) continue;
      started.add(key);
      const retrieval = state.longRetrieval?.[actor.id];
      const snap: Snapshot = {
        world: start,
        cursor: cursor ? v7Clone(cursor) : undefined,
        retrieval: retrieval ? v7Clone(retrieval) : undefined,
      };
      enqueue(key, () => {
        chain(actor.id, round, snap);
      });
    }
  };
  /** Drop what earlier rounds sent ahead and nobody asked for. */
  const sweep = (tick: number) => {
    for (const [digest, entry] of ready)
      if (entry.round <= tick) {
        ready.delete(digest);
        unused += 1;
        options.log?.(
          `A request sent ahead for ${entry.actor} in round ${String(entry.round)} was not used.`,
        );
      }
    for (const key of [...started])
      if (Number(key.split(':')[0]) < tick) started.delete(key);
  };
  const provider: V7Provider = (role, input) => {
    const state = options.state();
    if (state) sweep(state.world.tick);
    const pending = state?.attempts.find((a) => a.id === state.pendingCall?.id);
    const actor =
      pending?.actor ??
      ('longContext' in input ? input.longContext.actor : role);
    const tick = state?.world.tick ?? 0;
    const hit = ready.get(requestDigest(role, input));
    if (hit) {
      ready.delete(requestDigest(role, input));
      answered += 1;
    } else {
      // Nothing for this person is still to be sent ahead in this round.
      for (let i = queue.length - 1; i >= 0; i--)
        if (queue[i]?.key === `${String(tick)}:${actor}`) queue.splice(i, 1);
    }
    // The controller's own request first, so that the budget counts it before any sent ahead.
    const reply = hit?.reply ?? send(role, input, actor, tick + 1, false);
    if (role === 'ordinary' && state) sendAhead(state, actor);
    return reply;
  };
  return {
    provider,
    inFlight: () => [...flight.values()],
    answeredAhead: () => answered,
    unused: () => unused,
  };
}
