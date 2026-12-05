import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LONG_CALL_PAUSE } from '../apps/simulator/src/long-context.js';
import type {
  V7Execution,
  V7Sink,
} from '../apps/simulator/src/continuous-run.js';
import { consecutiveRejectedOutputs } from './continuous-repair.js';
import {
  pendingRejectionStop,
  readRejectionReviews,
  recordRejectionReview,
  reopenSealedArchive,
  runShowcase,
  SHOWCASE_EXIT,
  unreviewedRejectedOutputs,
} from './long-showcase-run.js';
import type { ShowcaseEnvironment } from './long-showcase-run.js';
import {
  readJson,
  showcasePaths,
  writeCheckpoint,
} from './long-showcase-store.js';

const scratch = mkdtempSync(resolve(tmpdir(), 'showcase-review-test-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});
let counter = 0;
const fresh = () => {
  const directory = resolve(scratch, `run-${String(++counter)}`);
  mkdirSync(resolve(directory, 'validation-results/showcase/ex1'), {
    recursive: true,
  });
  return directory;
};

/** A sealed archive manifest, as a stop's final seal leaves it. */
const seal = (directory: string) => {
  const archive = resolve(directory, 'experiment/ex1');
  mkdirSync(archive, { recursive: true });
  writeFileSync(
    resolve(archive, 'manifest.json'),
    JSON.stringify({
      id: 'ex1',
      status: 'completed',
      steps: 86,
      targetWindow: 160,
      windowPhase: 'paused',
      files: ['report.md'],
      artifacts: { 'report.md': 'hash' },
    }),
  );
  return resolve(archive, 'manifest.json');
};

type Status = 'accepted' | 'rejected' | 'failed';
/** A paused execution after the given ordinary outcomes, all in the current round. */
const pausedAfter = (outcomes: Status[], tick = 86): V7Execution =>
  ({
    world: {
      tick,
      config: {
        longDevelopment: {
          checkpoints: [160],
          rejectionRecovery: { mode: 'uncounted', stopAfter: 3 },
        },
      },
    },
    attempts: outcomes.map((status, i) => ({
      id: `ordinary-${String(i + 1)}`,
      role: 'ordinary',
      actor: 'edda',
      tick,
      reservedTokens: 1000,
      status,
    })),
    developments: [],
    stages: [],
    windowTarget: 160,
    phase: 'paused',
    reason: LONG_CALL_PAUSE,
    pendingCall: null,
  }) as unknown as V7Execution;

class Exit extends Error {
  constructor(
    readonly code: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}
class Recovered extends Error {}

/** A worker environment whose sink throws `Recovered` once the run is running again. */
function environment(directory: string): ShowcaseEnvironment {
  const paths = showcasePaths(directory, 'ex1');
  const sink = {
    save: (state: V7Execution) =>
      state.phase === 'running'
        ? Promise.reject(new Recovered())
        : Promise.resolve(),
  } as unknown as V7Sink;
  return {
    paths,
    provider: () => Promise.reject(new Error('No model call is expected.')),
    sink,
    deadline: null,
    hard: { calls: 100, tokens: 1_000_000 },
    now: () => 0,
    sleep: () => Promise.resolve(),
    log: () => undefined,
    exit: (code, reason) => {
      throw new Exit(code, reason);
    },
    checkRuntime: () => undefined,
    seal: () => Promise.resolve(),
    extend: (s) => Promise.resolve(s),
    develop: (s) => Promise.resolve(s),
    status: () => undefined,
    handoff: () => undefined,
    reviews: () => readRejectionReviews(paths),
  };
}

describe('reviewed rejection stops', () => {
  it('counts rejected outputs as before until a stop is reviewed, then from the review on', () => {
    const outcomes: Status[] = [
      'accepted',
      'rejected',
      'failed',
      'rejected',
      'rejected',
    ];
    const state = pausedAfter(outcomes);
    expect(unreviewedRejectedOutputs(state, [])).toBe(3);
    expect(unreviewedRejectedOutputs(state, [])).toBe(
      consecutiveRejectedOutputs(state),
    );
    expect(unreviewedRejectedOutputs(state, ['ordinary-5'])).toBe(0);
    const later = pausedAfter([...outcomes, 'rejected', 'rejected']);
    expect(unreviewedRejectedOutputs(later, ['ordinary-5'])).toBe(2);
    expect(pendingRejectionStop(later, ['ordinary-5'])).toBeNull();
    const third = pausedAfter([
      ...outcomes,
      'rejected',
      'rejected',
      'rejected',
    ]);
    expect(pendingRejectionStop(third, ['ordinary-5'])).toEqual({
      attempt: 'ordinary-8',
      count: 3,
    });
    expect(
      unreviewedRejectedOutputs(
        pausedAfter([...outcomes, 'accepted', 'rejected']),
        [],
      ),
    ).toBe(1);
  });

  it('records a review only for a rejection stop, once', () => {
    const directory = fresh();
    const paths = showcasePaths(directory, 'ex1');
    expect(
      recordRejectionReview(
        paths,
        pausedAfter(['accepted', 'rejected', 'rejected']),
        't0',
      ),
    ).toBeNull();
    expect(
      recordRejectionReview(
        paths,
        pausedAfter(['rejected', 'rejected', 'rejected', 'failed']),
        't0',
      ),
    ).toBeNull();
    expect(
      recordRejectionReview(
        paths,
        {
          ...pausedAfter(['rejected', 'rejected', 'rejected']),
          reason: 'Paused.',
        },
        't0',
      ),
    ).toBeNull();
    expect(readRejectionReviews(paths)).toEqual([]);
    const stopped = pausedAfter([
      'accepted',
      'rejected',
      'rejected',
      'rejected',
    ]);
    const review = recordRejectionReview(
      paths,
      stopped,
      '2026-12-04T00:00:00.000Z',
    );
    expect(review).toEqual({
      attempt: 'ordinary-4',
      tick: 86,
      consecutiveRejectedOutputs: 3,
      reviewedAt: '2026-12-04T00:00:00.000Z',
    });
    expect(recordRejectionReview(paths, stopped, 'later')).toBeNull();
    expect(readRejectionReviews(paths)).toEqual([review]);
  });

  it('stops again without a review, and after resume records one the actor decides again', async () => {
    const directory = fresh();
    const env = environment(directory);
    const stopped = pausedAfter([
      'accepted',
      'rejected',
      'rejected',
      'rejected',
    ]);
    writeCheckpoint(env.paths, stopped, 'Rejection stop.');

    await expect(runShowcase(env)).rejects.toMatchObject({
      code: SHOWCASE_EXIT.stop,
      reason: 'rejections',
    });
    expect(existsSync(resolve(env.paths.archive, 'technical-pauses'))).toBe(
      false,
    );

    const manifest = seal(directory);
    recordRejectionReview(env.paths, stopped, '2026-12-04T00:00:00.000Z');
    await expect(runShowcase(env)).rejects.toBeInstanceOf(Recovered);
    expect(readJson<Record<string, unknown>>(manifest)).toMatchObject({
      status: 'running',
      windowPhase: 'running',
      files: [],
    });
    const record = readJson<Record<string, unknown>>(
      resolve(env.paths.archive, 'technical-pauses/round-86/recovery.json'),
    );
    expect(record).toMatchObject({
      kind: 'technical-computation-recovery',
      tick: 86,
      modelCalls: 0,
      rejectionRecovery: true,
      consecutiveRejectedOutputs: 3,
      stopAfter: 3,
      reviewedStop: { attempt: 'ordinary-4', consecutiveRejectedOutputs: 3 },
      developmentHandoff: false,
    });
  });

  it('reopens a sealed archive only for a run that goes on, keeping its metadata', async () => {
    const directory = fresh();
    const paths = showcasePaths(directory, 'ex1');
    expect(reopenSealedArchive(paths, pausedAfter([]))).toBe(false);
    const manifest = seal(directory);
    expect(reopenSealedArchive(paths, pausedAfter([]))).toBe(true);
    const reopened = readJson<Record<string, unknown>>(manifest);
    expect(reopened).toEqual({
      id: 'ex1',
      status: 'running',
      steps: 86,
      targetWindow: 160,
      windowPhase: 'running',
      files: [],
    });
    expect(reopenSealedArchive(paths, pausedAfter([]))).toBe(false);
    expect(readJson<Record<string, unknown>>(manifest)).toEqual(reopened);

    // A worker that starts on a continuing run behind a sealed archive (resumed before this fix).
    const env = environment(directory);
    seal(directory);
    const running = {
      ...pausedAfter(['accepted']),
      phase: 'running',
      reason: null,
    };
    writeCheckpoint(env.paths, running as V7Execution, 'Recovered.');
    await expect(runShowcase(env)).rejects.toBeInstanceOf(Recovered);
    expect(readJson<Record<string, unknown>>(manifest)).toMatchObject({
      status: 'running',
    });
  });
});
