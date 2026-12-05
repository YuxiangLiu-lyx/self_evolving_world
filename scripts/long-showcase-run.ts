import { existsSync, renameSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  continuousRegistry,
  v7Clone,
  v7Observe,
  v7Signature,
} from '@self-evolving-world/world-core';
import type { V7Registry, V7World } from '@self-evolving-world/world-core';
import { LONG_CALL_PAUSE } from '../apps/simulator/src/long-context.js';
import {
  continueContinuousExecution,
  issueContinuousDevelopment,
} from '../apps/simulator/src/continuous-run.js';
import type {
  V7Execution,
  V7Sink,
} from '../apps/simulator/src/continuous-run.js';
import type {
  V7Provider,
  V7ProviderResult,
} from '../apps/simulator/src/continuous-provider.js';
import { V7TransportError } from '../apps/simulator/src/continuous-provider.js';
import {
  SHOWCASE,
  SHOWCASE_ARRIVALS,
  SHOWCASE_SETTLEMENTS,
} from '../apps/simulator/src/long-showcase.js';
import {
  consecutiveRejectedOutputs,
  transportErrorCode,
  transportRetryAfterMs,
  TRANSPORT_RECOVERY_LIMIT,
  TRANSPORT_RETRY_MARGIN_SECONDS,
} from './continuous-repair.js';
import {
  continuousAtomic,
  continuousHash,
  continuousRead,
  continuousSink,
  reconstructContinuousSegment,
} from './continuous-store.js';
import type { V7StoredRound } from './continuous-store.js';
import {
  appendLedger,
  controlPath,
  durableJson,
  latestCheckpoint,
  ledgerTotals,
  readJson,
  readLedger,
  writeCheckpoint,
} from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';

/** Exit codes of a showcase worker, read by the supervisor. */
export const SHOWCASE_EXIT = {
  /** The run finished or froze; the archive is sealed. */
  done: 0,
  /** A development handoff waits for its declaration. */
  development: 10,
  /** An observation window is sealed; extend it to continue. */
  stage: 11,
  /** A stop that the supervisor must not restart: login, usage limit, budget or rejections. */
  stop: 20,
  /** A stop the supervisor may restart later: the stop file was set. */
  halted: 21,
} as const;
export type ShowcaseStopKind =
  | 'login'
  | 'usage-limit'
  | 'budget'
  | 'deadline'
  | 'rejections'
  | 'stopped'
  | 'paused';

/** Everything a worker needs from its process: real in production, injected in tests. */
export interface ShowcaseEnvironment {
  paths: ShowcasePaths;
  provider: V7Provider;
  registry?: (world: V7World) => V7Registry;
  /** The sink of the archive; the default writes experiment/exN and its round journal. */
  sink?: V7Sink;
  /** Freeze no later than this time (ms since the epoch), or never. */
  deadline: number | null;
  /** The planned last round (the showcase's 300; smaller in tests). */
  finalRound?: number;
  hard: { calls: number; tokens: number };
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
  /** Ends the worker process; never returns. */
  exit: (code: number, reason: string) => never;
  /** Throws when the runtime source differs from the run's recorded revision. */
  checkRuntime: (state: V7Execution) => void;
  /** Seals a window (stage) or the whole run (final); production captures the browser. */
  seal: (state: V7Execution, kind: 'stage' | 'final') => Promise<void>;
  /** Extends a sealed window to the next target and returns the extended state. */
  extend: (state: V7Execution, target: number) => Promise<V7Execution>;
  /** Accepts the pending development from a declaration and returns the resolved state. */
  develop: (state: V7Execution, declaration: unknown) => Promise<V7Execution>;
  /** Writes the status file. */
  status: (state: V7Execution, note: string) => void;
  /** Called once a development handoff waits: production writes its brief and baseline. */
  handoff: (state: V7Execution) => void;
  /** Called with every saved state (the stub policy reads it). */
  observe?: (state: V7Execution) => void;
  /** Reviewed rejection stops (production reads `reviewed-rejections.json`; none by default). */
  reviews?: () => RejectionReview[];
}

/** Rebuild the run: the newest valid checkpoint, then every journal round after it, each
 * verified by its content hash and replayed through the world rules. Responses recorded after
 * that point are reused by the controller (the call cache), so they are never requested again. */
export function rebuildShowcase(
  paths: ShowcasePaths,
  log: (message: string) => void,
  registryOf: (world: V7World) => V7Registry = continuousRegistry,
): { state: V7Execution; checkpoint: number; replayed: number } {
  const checkpoint = latestCheckpoint(paths, log);
  let state = v7Clone(checkpoint.state),
    replayed = 0;
  for (;;) {
    const path = resolve(
      paths.journal,
      'rounds',
      `${String(state.world.tick + 1).padStart(6, '0')}.json`,
    );
    if (!existsSync(path)) break;
    let commit: { record: V7StoredRound; state: V7Execution; hash?: string };
    try {
      commit = continuousRead(path);
    } catch {
      log(`Journal round ${String(state.world.tick + 1)} is unreadable.`);
      break;
    }
    if (
      commit.hash !== undefined &&
      commit.hash !==
        continuousHash({ record: commit.record, state: commit.state })
    )
      throw new Error(
        `Journal round ${String(state.world.tick + 1)} fails its content hash.`,
      );
    // Packages installed by an accepted development are already in the checkpoint's world.
    const pending =
      v7Signature(commit.record.registrations) ===
      v7Signature(state.registrations);
    const round = {
      ...commit.record,
      registrations: pending ? [] : commit.record.registrations,
    };
    const frames = reconstructContinuousSegment(
      {
        version: 7,
        start: state.world.tick,
        initial: state.world,
        rounds: [round],
        ...(state.world.config.experience
          ? { initialCursors: v7Clone(state.cursors) }
          : {}),
      },
      registryOf(state.world),
    );
    if (continuousHash(frames.at(-1)) !== continuousHash(commit.state.world))
      throw new Error(
        `Journal round ${String(commit.record.tick)} does not replay to its recorded world.`,
      );
    state = commit.state;
    replayed += 1;
  }
  return { state, checkpoint: checkpoint.sequence, replayed };
}

/** Transport failures without a response: login, a subscription usage limit, or anything
 * else, which is treated as overload and retried. */
export function classifyTransport(
  error: unknown,
): 'login' | 'usage-limit' | 'overload' {
  const message = error instanceof Error ? error.message : String(error);
  const evidence = error instanceof V7TransportError ? error.evidence : '';
  const code = transportErrorCode(evidence) ?? '';
  if (
    /experiment:login|Session renewal failed|cannot renew|chatgpt-session|ENOENT|plan grant|HTTP 40[13]\b/i.test(
      message,
    ) ||
    /invalid_api_key|token_expired|unauthorized/i.test(code)
  )
    return 'login';
  if (
    /usage_limit|usage_not_included|insufficient_quota/i.test(code) ||
    /usage limit/i.test(`${message} ${evidence}`)
  )
    return 'usage-limit';
  return 'overload';
}

/** The provider every showcase request goes through. It records each dispatch in the call
 * ledger before it is sent and its outcome when known, refuses to send beyond the hard budget
 * or the deadline, stops for good on a login or usage-limit failure, and retries any other
 * failure without a response after retry-after + 60 s (or a backoff), at most six recoveries
 * in any 60 minutes; beyond that it waits for the window to allow another. */
export function showcaseProvider(
  env: ShowcaseEnvironment,
  current: () => V7Execution,
): V7Provider {
  return async (role, input) => {
    const state = current(),
      pending = state.pendingCall;
    const attempt = state.attempts.find((a) => a.id === pending?.id);
    if (!pending || !attempt)
      throw new Error(
        'A showcase request needs its persisted pending attempt.',
      );
    // Earlier dispatches of this attempt (a worker that died with a request in flight) stay
    // charged; this worker numbers its dispatches after them.
    const earlier = readLedger(env.paths).filter(
      (e) => e.attempt === attempt.id && e.event === 'sent',
    ).length;
    for (let dispatch = earlier + 1; ; dispatch++) {
      if (env.deadline !== null && env.now() >= env.deadline)
        env.exit(SHOWCASE_EXIT.halted, 'deadline');
      if (existsSync(controlPath(env.paths, 'stop')))
        env.exit(SHOWCASE_EXIT.halted, 'stopped');
      const totals = ledgerTotals(readLedger(env.paths)),
        reservation = attempt.reservedTokens ?? 0;
      if (
        totals.calls + 1 > env.hard.calls ||
        totals.tokens + reservation > env.hard.tokens
      )
        env.exit(SHOWCASE_EXIT.stop, 'budget');
      const key = {
        run: env.paths.id,
        tick: attempt.tick,
        actor: attempt.actor,
        attempt: attempt.id,
        role,
        dispatch,
        reservation,
      };
      appendLedger(env.paths, {
        ...key,
        event: 'sent',
        at: new Date(env.now()).toISOString(),
      });
      let result: V7ProviderResult;
      try {
        result = await env.provider(role, input);
      } catch (error) {
        const kind = classifyTransport(error);
        const evidence =
          error instanceof V7TransportError ? error.evidence : '';
        appendLedger(env.paths, {
          ...key,
          event: 'failed',
          at: new Date(env.now()).toISOString(),
          usage: error instanceof V7TransportError ? error.usage : null,
          error: error instanceof Error ? error.message : String(error),
          kind,
          evidence: evidence.slice(0, 4000),
        });
        if (kind === 'login') env.exit(SHOWCASE_EXIT.stop, 'login');
        if (kind === 'usage-limit') env.exit(SHOWCASE_EXIT.stop, 'usage-limit');
        await waitForRecovery(env, evidence, dispatch - earlier);
        continue;
      }
      appendLedger(env.paths, {
        ...key,
        event: 'answered',
        at: new Date(env.now()).toISOString(),
        usage: result.usage,
      });
      return result;
    }
  };
}
/** Wait after an overload: the server's retry-after plus 60 s, or 30 s doubling per failed
 * dispatch up to 15 minutes; never more than six recoveries in any 60 minutes. */
async function waitForRecovery(
  env: ShowcaseEnvironment,
  evidence: string,
  dispatch: number,
): Promise<void> {
  const retry = transportRetryAfterMs(evidence);
  let wait =
    retry === null
      ? Math.min(15 * 60_000, 30_000 * 2 ** (dispatch - 1))
      : retry + TRANSPORT_RETRY_MARGIN_SECONDS * 1000;
  const failures = readLedger(env.paths)
    .filter((e) => e.event === 'failed' && e.kind === 'overload')
    .map((e) => Date.parse(e.at))
    .sort((a, b) => a - b);
  const window = TRANSPORT_RECOVERY_LIMIT.windowMs,
    limit = TRANSPORT_RECOVERY_LIMIT.recoveries;
  const recent = failures.filter((t) => t > env.now() - window);
  // The recovery after this failure would be one too many: wait until the oldest leaves.
  if (recent.length > limit) {
    const oldest = recent[recent.length - limit - 1] ?? env.now();
    wait = Math.max(wait, oldest + window - env.now() + 1000);
  }
  env.log(
    `Transport failure without a response; waiting ${String(Math.ceil(wait / 1000))} s before resending (${String(recent.length)} failures in the last 60 minutes).`,
  );
  if (env.deadline !== null && env.now() + wait >= env.deadline)
    env.exit(SHOWCASE_EXIT.halted, 'deadline');
  await env.sleep(wait);
}

/** Who belongs to which settlement; arrivals form their own group. */
export function showcaseGroup(id: string): string {
  return (
    SHOWCASE_SETTLEMENTS.find((s) => s.people.includes(id))?.id ??
    (SHOWCASE_ARRIVALS.some((a) => a.id === id) ? `arrival-${id}` : 'other')
  );
}
/** A small durable summary of one round: positions, interface uses and who saw whom across
 * groups. Status, trails and first contacts are built from these files. */
export interface ShowcaseRoundSummary {
  tick: number;
  people: Record<
    string,
    {
      x: number;
      y: number;
      health: number;
      satiety: number;
      temperature: number;
      alive: boolean;
    }
  >;
  uses: Record<string, number>;
  sightings: [string, string][];
  words: { actor: string; type: string; text: string }[];
}
export function roundSummary(world: V7World): ShowcaseRoundSummary {
  const uses: Record<string, number> = {};
  for (const event of world.events)
    if (event.actor && event.interface && event.success)
      uses[event.interface] = (uses[event.interface] ?? 0) + 1;
  const sightings: [string, string][] = [];
  for (const actor of world.actors.filter((a) => a.vitals.health > 0))
    for (const other of v7Observe(world, actor.id).actors)
      if (showcaseGroup(actor.id) !== showcaseGroup(other.id))
        sightings.push([actor.id, other.id]);
  return {
    tick: world.tick,
    people: Object.fromEntries(
      world.actors.map((a) => [
        a.id,
        {
          x: a.position.x,
          y: a.position.y,
          health: a.vitals.health,
          satiety: a.vitals.satiety,
          temperature: a.vitals.temperature,
          alive: a.vitals.health > 0,
        },
      ]),
    ),
    uses,
    sightings,
    words: world.events
      .filter(
        (e) =>
          e.actor &&
          e.success &&
          ['told', 'invited', 'named', 'marked', 'message'].includes(e.type),
      )
      .map((e) => ({
        actor: e.actor ?? '',
        type: e.type,
        text:
          typeof e.data.text === 'string'
            ? e.data.text
            : e.description.slice(0, 240),
      })),
  };
}

/** The sink of a showcase worker: the archive's own sink, plus a full checkpoint every 20
 * rounds, the round summary, and a stop at the round boundary once the deadline has passed or
 * the stop file is set. Archive checkpoints that already exist (a round redone after a crash)
 * are kept as first written. */
function showcaseSink(
  env: ShowcaseEnvironment,
  track: (state: V7Execution) => void,
): V7Sink {
  const base = env.sink ?? continuousSink(env.paths.root, env.paths.id);
  return {
    save: async (state) => {
      track(state);
      await base.save(state);
    },
    call: (record) => base.call(record),
    findCall: (id) => base.findCall(id),
    round: async (record, state) => {
      await base.round(record, state);
      durableJson(
        resolve(
          env.paths.run,
          'rounds',
          `${String(record.tick).padStart(6, '0')}.json`,
        ),
        roundSummary(state.world),
      );
      if (record.tick % 20 === 0)
        writeCheckpoint(env.paths, state, `Round ${String(record.tick)}.`);
      if (record.tick % 20 === 0 || record.tick === 1)
        env.status(state, `Round ${String(record.tick)}.`);
      if (env.deadline !== null && env.now() >= env.deadline)
        env.exit(SHOWCASE_EXIT.halted, 'deadline');
      if (existsSync(controlPath(env.paths, 'stop')))
        env.exit(SHOWCASE_EXIT.halted, 'stopped');
    },
    checkpoint: async (state, reason) => {
      const key = reason.startsWith('Scheduled')
        ? `stage-${String(state.world.tick).padStart(6, '0')}`
        : `${state.phase}-${String(state.world.tick).padStart(6, '0')}-${String(state.attempts.length)}-${String(state.developments.length)}`;
      if (existsSync(resolve(env.paths.archive, 'checkpoints', `${key}.json`)))
        return;
      await base.checkpoint(state, reason);
    },
  };
}

const isRunning = (state: V7Execution) => state.phase === 'running';
/** Write a checkpoint unless the newest one already holds exactly this state. */
function settle(
  env: ShowcaseEnvironment,
  state: V7Execution,
  reason: string,
): void {
  const hash = continuousHash(state);
  try {
    if (latestCheckpoint(env.paths, env.log).sha256 === hash) return;
  } catch {
    // No checkpoint yet.
  }
  writeCheckpoint(env.paths, state, reason);
}
/** The reason a finished run gives in its archive. */
export function freezeReason(kind: ShowcaseStopKind, tick: number): string {
  return kind === 'deadline'
    ? `The showcase deadline passed; the run is frozen at round ${String(tick)}.`
    : kind === 'budget'
      ? `The hard model budget of the showcase run is spent; the run is frozen at round ${String(tick)}.`
      : `The showcase run was stopped at round ${String(tick)}.`;
}

/**
 * One worker: rebuild the run and continue it until it finishes, waits for development,
 * seals a window, or stops. Every stop leaves durable files only, so the next worker resumes
 * from them. `develop` is a declaration to accept first; `extend` continues a sealed window.
 */
export async function runShowcase(
  env: ShowcaseEnvironment,
  options: {
    develop?: unknown;
    extend?: boolean;
    freeze?: ShowcaseStopKind;
  } = {},
): Promise<V7Execution> {
  const rebuilt = rebuildShowcase(env.paths, env.log, env.registry);
  let state = rebuilt.state;
  env.log(
    `Rebuilt round ${String(state.world.tick)} (${state.phase}) from checkpoint ${String(rebuilt.checkpoint)} and ${String(rebuilt.replayed)} journal rounds.`,
  );
  env.checkRuntime(state);
  // A run that goes on after a sealed stop (a reviewed rejection stop) captures again.
  if (
    (state.phase === 'running' || state.phase === 'development') &&
    reopenSealedArchive(env.paths, state)
  )
    env.log('Reopened the archive sealed at the stop for the continuing run.');
  let latest = state;
  const sink = showcaseSink(env, (s) => {
    latest = s;
    env.observe?.(s);
  });
  await sink.save(state);
  // A crash between a scheduled round and its stage report leaves the report to write now.
  if (
    state.world.config.longDevelopment?.checkpoints.includes(
      state.world.tick,
    ) &&
    state.stages.includes(state.world.tick)
  )
    await sink.checkpoint(state, 'Scheduled observation stage; no actor hint.');
  const provider = showcaseProvider(env, () => latest);
  const freeze = async (kind: ShowcaseStopKind) => {
    state.phase = 'paused';
    state.reason = freezeReason(kind, state.world.tick);
    state.pendingCall = null;
    await sink.save(state);
    settle(env, state, state.reason);
    env.status(state, state.reason);
    await env.seal(state, 'final');
    env.status(state, `Sealed: ${state.reason}`);
    return env.exit(SHOWCASE_EXIT.done, kind);
  };
  if (options.freeze) return freeze(options.freeze);
  if (env.deadline !== null && env.now() >= env.deadline)
    return freeze('deadline');
  if (options.develop !== undefined) {
    if (state.phase !== 'development')
      throw new Error('No development handoff is waiting.');
    state = await env.develop(state, options.develop);
    await sink.save(state);
    settle(env, state, 'Development accepted.');
  }
  if (options.extend) {
    if (state.phase !== 'window-complete')
      throw new Error('Only a sealed window can be extended.');
    const next =
      SHOWCASE.checkpoints.find((t) => t > state.windowTarget) ??
      SHOWCASE.rounds;
    state = await env.extend(state, next);
    await sink.save(state);
    settle(env, state, `Window extended to ${String(next)}.`);
  }
  for (;;) {
    latest = state;
    if (state.phase === 'development') {
      const current = state.developments.find(
        (a) => a.id === state.barrier?.developmentAttempt,
      );
      // A failed submission stays counted; the barrier gets a fresh attempt, as `continue` does.
      if (current?.status === 'failed') {
        await issueContinuousDevelopment(state, sink);
        continue;
      }
      settle(env, state, 'Development handoff issued.');
      durableJson(resolve(env.paths.run, 'handoff.json'), {
        attempt: state.barrier?.developmentAttempt ?? null,
        tick: state.world.tick,
        requests: state.barrier?.requests ?? {},
        reviews: state.barrier?.reviews ?? [],
      });
      env.handoff(state);
      env.status(state, 'Waiting for a development handoff.');
      return env.exit(SHOWCASE_EXIT.development, 'development');
    }
    if (state.phase === 'window-complete') {
      settle(env, state, `Window complete at ${String(state.world.tick)}.`);
      if (state.world.tick >= (env.finalRound ?? SHOWCASE.rounds)) {
        env.status(state, 'All planned rounds are complete.');
        await env.seal(state, 'final');
        env.status(state, 'Sealed: all planned rounds are complete.');
        return env.exit(SHOWCASE_EXIT.done, 'complete');
      }
      await env.seal(state, 'stage');
      env.status(state, `Stage sealed at round ${String(state.world.tick)}.`);
      return env.exit(SHOWCASE_EXIT.stage, 'stage');
    }
    if (state.phase === 'paused') {
      const rejected = state.attempts
        .filter(
          (a) =>
            a.tick === state.world.tick &&
            a.role === 'ordinary' &&
            ['failed', 'rejected'].includes(a.status),
        )
        .at(-1);
      const stopAfter = rejectionStopAfter(state);
      if (state.reason === LONG_CALL_PAUSE && rejected) {
        const reviews = env.reviews?.() ?? [];
        if (
          unreviewedRejectedOutputs(
            state,
            reviews.map((r) => r.attempt),
          ) >= stopAfter
        ) {
          settle(env, state, 'Rejection stop.');
          env.status(
            state,
            `Stopped after ${String(stopAfter)} consecutive rejected outputs.`,
          );
          await env.seal(state, 'final');
          return env.exit(SHOWCASE_EXIT.stop, 'rejections');
        }
        // As the uncounted rejection recovery of culture v2: the person decides again. A
        // reviewed rejection stop recovers the same way once `resume` has recorded its review.
        const review = reviews.find((r) => r.attempt === rejected.id);
        recoveryRecord(env, state, rejected.status, review);
        state.phase = 'running';
        state.reason = null;
        if (review) reopenSealedArchive(env.paths, state);
        await sink.save(state);
        settle(
          env,
          state,
          review
            ? `Recovered after the reviewed stop at ${review.attempt}.`
            : `Recovered from a ${rejected.status} decision.`,
        );
        continue;
      }
      if (state.reason?.includes('budget') || state.reason?.includes('token'))
        return freeze('budget');
      settle(env, state, state.reason ?? 'Paused.');
      env.status(state, `Paused: ${state.reason ?? 'unknown reason'}`);
      return env.exit(SHOWCASE_EXIT.stop, 'paused');
    }
    if (!isRunning(state)) throw new Error(`Unknown phase ${state.phase}.`);
    state = await continueContinuousExecution(
      state,
      provider,
      sink,
      env.registry?.(state.world),
    );
  }
}
/** The run file of reviewed rejection stops, written by `resume` and read by every worker. */
export const REVIEWED_REJECTIONS = 'reviewed-rejections.json';

/** One reviewed rejection stop: the last rejected attempt it stopped at. */
export interface RejectionReview {
  attempt: string;
  tick: number;
  consecutiveRejectedOutputs: number;
  reviewedAt: string;
}

/** The configured rejection stop rule (`rejectionRecovery.stopAfter`, 3 by default). */
export function rejectionStopAfter(state: V7Execution): number {
  return state.world.config.longDevelopment?.rejectionRecovery?.stopAfter ?? 3;
}

/**
 * Consecutive rejected ordinary outputs since the last accepted ordinary output or the last
 * reviewed rejection stop, whichever is later. Without reviews this equals
 * `consecutiveRejectedOutputs`, so the stop rule is unchanged until a stop is reviewed.
 */
export function unreviewedRejectedOutputs(
  state: V7Execution,
  reviewed: readonly string[],
): number {
  let run = 0;
  for (const attempt of [...state.attempts].reverse()) {
    if (attempt.role !== 'ordinary') continue;
    if (attempt.status === 'accepted' || reviewed.includes(attempt.id)) break;
    if (attempt.status === 'rejected') run += 1;
  }
  return run;
}

/** The rejection stop a state waits in (its last rejected attempt), or null. */
export function pendingRejectionStop(
  state: V7Execution,
  reviewed: readonly string[],
): { attempt: string; count: number } | null {
  if (state.phase !== 'paused' || state.reason !== LONG_CALL_PAUSE) return null;
  const last = state.attempts
    .filter(
      (a) =>
        a.tick === state.world.tick &&
        a.role === 'ordinary' &&
        ['failed', 'rejected'].includes(a.status),
    )
    .at(-1);
  if (last?.status !== 'rejected') return null;
  const count = unreviewedRejectedOutputs(state, reviewed);
  return count >= rejectionStopAfter(state)
    ? { attempt: last.id, count }
    : null;
}

export function readRejectionReviews(paths: ShowcasePaths): RejectionReview[] {
  const path = resolve(paths.run, REVIEWED_REJECTIONS);
  return existsSync(path) ? readJson<RejectionReview[]>(path) : [];
}

/**
 * Record the review of the rejection stop the newest checkpoint waits in, so that the next
 * worker recovers from it as from a rejection below the stop rule: the actor decides again,
 * with no model call for the recovery itself. The stop rule then counts rejected outputs from
 * this review on. Returns null, and writes nothing, when the run is not in a rejection stop.
 */
export function recordRejectionReview(
  paths: ShowcasePaths,
  state: V7Execution,
  reviewedAt: string,
): RejectionReview | null {
  const reviews = readRejectionReviews(paths);
  const stop = pendingRejectionStop(
    state,
    reviews.map((r) => r.attempt),
  );
  if (!stop) return null;
  const review: RejectionReview = {
    attempt: stop.attempt,
    tick: state.world.tick,
    consecutiveRejectedOutputs: stop.count,
    reviewedAt,
  };
  durableJson(resolve(paths.run, REVIEWED_REJECTIONS), [...reviews, review]);
  return review;
}

/**
 * Reopen an archive that a stop sealed while the run goes on (a reviewed rejection stop). As
 * extending a window does, the manifest returns to a running capture without an artifact
 * inventory; the next seal rewrites the sealed files. Returns false, and writes nothing, for
 * a missing or running manifest.
 */
export function reopenSealedArchive(
  paths: ShowcasePaths,
  state: V7Execution,
): boolean {
  const manifestPath = resolve(paths.archive, 'manifest.json');
  if (!existsSync(manifestPath)) return false;
  const manifest = continuousRead<Record<string, unknown>>(manifestPath);
  if (manifest.status !== 'completed') return false;
  const metadata = { ...manifest };
  delete metadata.artifacts;
  continuousAtomic(manifestPath, {
    ...metadata,
    status: 'running',
    targetWindow: state.windowTarget,
    windowPhase: 'running',
    files: [],
  });
  return true;
}

/** The archive record of an uncounted recovery, as `repair` writes for culture v2. */
function recoveryRecord(
  env: ShowcaseEnvironment,
  state: V7Execution,
  status: string,
  review?: RejectionReview,
): void {
  const base = resolve(
    env.paths.archive,
    'technical-pauses',
    `round-${String(state.world.tick)}`,
  );
  let path = base;
  for (let k = 2; existsSync(resolve(path, 'recovery.json')); k++)
    path = `${base}-${String(k)}`;
  mkdirSync(path, { recursive: true });
  durableJson(resolve(path, 'recovery.json'), {
    kind: 'technical-computation-recovery',
    reason: state.reason,
    tick: state.world.tick,
    worldHash: continuousHash(state.world),
    attemptsHash: continuousHash(state.attempts),
    target: state.windowTarget,
    basis: review
      ? 'Resume after a reviewed rejection stop; the rejected outputs never become actions and keep their charge, and the actor decides again with the retained validation errors. The stop rule counts rejected outputs from this review on.'
      : status === 'rejected'
        ? 'Resume after rejected model output; the rejected output never becomes an action and keeps its charge, and the actor decides again with the retained validation error.'
        : 'Resume after a provider transport failure; the failed call is never resent and keeps its charge.',
    actorRequest: false,
    modelCalls: 0,
    ...(status === 'rejected'
      ? {
          rejectionRecovery: true,
          consecutiveRejectedOutputs: consecutiveRejectedOutputs(state),
          stopAfter:
            state.world.config.longDevelopment?.rejectionRecovery?.stopAfter,
          ...(review ? { reviewedStop: review } : {}),
        }
      : { transportRecovery: true }),
    developmentHandoff: false,
    recoveredBy: 'showcase worker',
  });
}

/** Move a partly copied window aside so that extending can be redone. */
export function setAsidePartialWindow(
  paths: ShowcasePaths,
  state: V7Execution,
): void {
  const window = resolve(
    paths.archive,
    'windows',
    `through-${String(state.windowTarget)}`,
  );
  if (!existsSync(window)) return;
  const history = resolve(paths.archive, 'window-history.json');
  const recorded = existsSync(history)
    ? readJson<{ from: number }[]>(history).some(
        (h) => h.from === state.windowTarget,
      )
    : false;
  if (recorded) return;
  const aside = resolve(
    paths.run,
    'partial-windows',
    `through-${String(state.windowTarget)}-${String(Date.now())}`,
  );
  mkdirSync(resolve(aside, '..'), { recursive: true });
  renameSync(window, aside);
}
