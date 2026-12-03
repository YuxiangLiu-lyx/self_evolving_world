import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { V7TransportError } from '../apps/simulator/src/continuous-provider.js';
import type { V7ProviderResult } from '../apps/simulator/src/continuous-provider.js';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { continuousHash } from './continuous-store.js';
import {
  classifyTransport,
  showcaseProvider,
  SHOWCASE_EXIT,
} from './long-showcase-run.js';
import type { ShowcaseEnvironment } from './long-showcase-run.js';
import { rollbackOrphanRevision } from './long-showcase-develop.js';
import {
  appendLedger,
  latestCheckpoint,
  ledgerTotals,
  readLedger,
  showcasePaths,
  writeCheckpoint,
} from './long-showcase-store.js';
import { supervise } from './long-showcase-supervisor.js';

const root = resolve(import.meta.dirname, '..');
const scratch = mkdtempSync(resolve(tmpdir(), 'showcase-test-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});
let counter = 0;
const fresh = () => {
  const directory = resolve(scratch, `run-${String(++counter)}`);
  mkdirSync(directory, { recursive: true });
  return directory;
};
/** A minimal execution: only the fields the store and provider read. */
const fakeState = (tick: number, pending = 'ordinary-1'): V7Execution =>
  ({
    world: { tick },
    attempts: [
      {
        id: pending,
        role: 'ordinary',
        actor: 'lin',
        tick,
        reservedTokens: 1000,
        status: 'started',
      },
    ],
    developments: [],
    phase: 'running',
    pendingCall: { id: pending, input: {} },
  }) as unknown as V7Execution;

describe('showcase store', () => {
  it('falls back from a corrupt newest checkpoint and sets it aside', () => {
    const paths = showcasePaths(fresh(), 'ex1');
    writeCheckpoint(paths, fakeState(20), 'first');
    writeCheckpoint(paths, fakeState(40), 'second');
    const directory = resolve(paths.run, 'checkpoints');
    const newest = readdirSync(directory).sort().at(-1) ?? '';
    writeFileSync(resolve(directory, newest), '{"format":"broken');
    const logs: string[] = [];
    const checkpoint = latestCheckpoint(paths, (m) => logs.push(m));
    expect(checkpoint.tick).toBe(20);
    expect(logs[0]).toContain('falling back to the previous one');
    expect(existsSync(resolve(directory, `${newest}.corrupt`))).toBe(true);
  });
  it('charges unanswered dispatches at their reservation and ignores a torn line', () => {
    const paths = showcasePaths(fresh(), 'ex1');
    const key = {
      run: 'ex1',
      tick: 3,
      actor: 'lin',
      attempt: 'ordinary-1',
      role: 'ordinary' as const,
      reservation: 1000,
      at: 'now',
    };
    appendLedger(paths, { ...key, dispatch: 1, event: 'sent' });
    appendLedger(paths, { ...key, dispatch: 2, event: 'sent' });
    appendLedger(paths, {
      ...key,
      dispatch: 2,
      event: 'answered',
      usage: { inputTokens: 300, outputTokens: 20 },
    });
    writeFileSync(resolve(paths.run, 'call-ledger.jsonl'), '{"torn', {
      flag: 'a',
    });
    expect(ledgerTotals(readLedger(paths))).toMatchObject({
      calls: 2,
      tokens: 1320,
      unresolved: 1,
    });
  });
  it('rolls back a source revision written after the handoff baseline', () => {
    const directory = fresh(),
      paths = showcasePaths(directory, 'ex1');
    const sources = resolve(paths.archive, 'sources');
    mkdirSync(sources, { recursive: true });
    const one = [{ id: 1 }],
      two = [{ id: 1 }, { id: 2 }];
    writeFileSync(
      resolve(paths.archive, 'source-history.json'),
      JSON.stringify(two),
    );
    writeFileSync(resolve(sources, 'revision-1.json'), '{}');
    writeFileSync(resolve(sources, 'revision-2.json'), '{}');
    mkdirSync(paths.journal, { recursive: true });
    writeFileSync(
      resolve(paths.journal, 'round-4-baseline.json'),
      JSON.stringify({ history: continuousHash(one) }),
    );
    const state = {
      barrier: { id: 'round-4' },
    } as unknown as V7Execution;
    expect(rollbackOrphanRevision(paths, state)).toEqual(['revision-2.json']);
    expect(
      JSON.parse(
        readFileSync(resolve(paths.archive, 'source-history.json'), 'utf8'),
      ),
    ).toEqual(one);
    expect(existsSync(resolve(sources, 'revision-2.json'))).toBe(false);
    // Nothing more to undo.
    expect(rollbackOrphanRevision(paths, state)).toEqual([]);
  });
});

class Exit extends Error {
  constructor(
    readonly code: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}
function environment(
  directory: string,
  provider: ShowcaseEnvironment['provider'],
  clock = { now: 0 },
): ShowcaseEnvironment & { slept: number[] } {
  const slept: number[] = [];
  return {
    paths: showcasePaths(directory, 'ex1'),
    provider,
    deadline: null,
    hard: { calls: 100, tokens: 1_000_000 },
    now: () => clock.now,
    sleep: (ms) => {
      slept.push(ms);
      clock.now += ms;
      return Promise.resolve();
    },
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
    slept,
  };
}
const answer: V7ProviderResult = {
  text: '{}',
  responseId: 'r',
  usage: { inputTokens: 10, outputTokens: 2 },
  http: { status: 200, requestId: null, contentType: 'application/json' },
  evidence: '',
};
const overload = (retry?: number) =>
  new V7TransportError(
    'Remote request failed: HTTP 429',
    retry === undefined
      ? ''
      : `{"error":{"code":"server_is_overloaded"},"retry-after":"${String(retry)}"}`,
  );

describe('showcase transport', () => {
  it('classifies login, usage-limit and overload failures', () => {
    expect(
      classifyTransport(
        new Error(
          'Experiment session cannot renew. Run pnpm experiment:login.',
        ),
      ),
    ).toBe('login');
    expect(
      classifyTransport(
        new V7TransportError(
          'HTTP 429',
          '{"error":{"code":"usage_limit_reached","message":"The usage limit has been reached"}}',
        ),
      ),
    ).toBe('usage-limit');
    expect(classifyTransport(new V7TransportError('fetch failed', ''))).toBe(
      'overload',
    );
    expect(classifyTransport(overload(5))).toBe('overload');
  });
  it('retries an overload after retry-after plus 60 s and records every dispatch', async () => {
    let calls = 0;
    const env = environment(fresh(), () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(overload(5))
        : Promise.resolve(answer);
    });
    const provider = showcaseProvider(env, () => fakeState(3));
    await expect(provider('ordinary', {} as never)).resolves.toEqual(answer);
    expect(env.slept).toEqual([65_000]);
    const ledger = readLedger(env.paths);
    expect(ledger.map((e) => `${e.event}:${String(e.dispatch)}`)).toEqual([
      'sent:1',
      'failed:1',
      'sent:2',
      'answered:2',
    ]);
  });
  it('never exceeds six recoveries in any 60 minutes', async () => {
    let calls = 0;
    const env = environment(fresh(), () => {
      calls += 1;
      return calls <= 8 ? Promise.reject(overload(0)) : Promise.resolve(answer);
    });
    await showcaseProvider(env, () => fakeState(3))('ordinary', {} as never);
    // Six recoveries at 60 s each; the seventh waits until the first failure is 60 minutes old.
    expect(env.slept.slice(0, 6)).toEqual(Array(6).fill(60_000));
    expect(env.slept[6]).toBe(3_600_000 + 1000 - 6 * 60_000);
  });
  it('stops for good on a usage limit or a login failure, without retrying', async () => {
    for (const [error, reason] of [
      [
        new V7TransportError(
          'HTTP 429',
          '{"error":{"code":"usage_limit_reached"}}',
        ),
        'usage-limit',
      ],
      [new Error('Session renewal failed with HTTP 401'), 'login'],
    ] as const) {
      const env = environment(fresh(), () => Promise.reject(error));
      await expect(
        showcaseProvider(env, () => fakeState(3))('ordinary', {} as never),
      ).rejects.toMatchObject({ code: SHOWCASE_EXIT.stop, reason });
      expect(env.slept).toEqual([]);
    }
  });
  it('refuses to send beyond the hard budget or after the deadline', async () => {
    const env = environment(fresh(), () => Promise.resolve(answer));
    env.hard = { calls: 1, tokens: 1_000_000 };
    const provider = showcaseProvider(env, () => fakeState(3));
    await provider('ordinary', {} as never);
    await expect(provider('ordinary', {} as never)).rejects.toMatchObject({
      code: SHOWCASE_EXIT.stop,
      reason: 'budget',
    });
    const late = environment(fresh(), () => Promise.resolve(answer), {
      now: 10,
    });
    late.deadline = 5;
    await expect(
      showcaseProvider(late, () => fakeState(3))('ordinary', {} as never),
    ).rejects.toMatchObject({ reason: 'deadline' });
    expect(readLedger(late.paths)).toEqual([]);
  });
});

/** Run the fixture under the real supervisor until it finishes; return the final files. */
async function supervised(
  directory: string,
  rounds: number,
  failpoints: string[] = [],
) {
  const paths = showcasePaths(directory, 'ex1');
  mkdirSync(resolve(paths.run, 'develop'), { recursive: true });
  writeFileSync(
    resolve(paths.run, 'develop', 'development-1.json'),
    JSON.stringify({
      packages: ['fixture-signal@1'],
      assignments: { lin: 'fixture-signal' },
      review: 'Fixture development of a signal without physical effect.',
    }),
  );
  const reason = await supervise(paths, {
    worker: (extra) => ({
      command: process.execPath,
      args: [
        resolve(root, 'node_modules/tsx/dist/cli.mjs'),
        // The worker runs in the fixture directory; the repository's paths map the core to
        // its source, as in vitest, so no build is needed.
        '--tsconfig',
        resolve(root, 'tsconfig.json'),
        resolve(root, 'scripts/long-showcase-fixture.ts'),
        directory,
        String(rounds),
        ...extra,
      ],
    }),
    poll: 10,
    stageWait: 0,
    backoff: 1,
    maxBackoff: 1,
    env: (env) => ({ ...env, SHOWCASE_FAILPOINT: failpoints[0] ?? '' }),
  });
  const read = (path: string) => readFileSync(resolve(directory, path), 'utf8');
  const journal = resolve(paths.journal, 'rounds');
  return {
    reason,
    restarts: (
      JSON.parse(read('validation-results/showcase/ex1/supervisor.json')) as {
        restarts: number;
      }
    ).restarts,
    execution: read('experiment/ex1/execution.json'),
    journal: readdirSync(journal)
      .sort()
      .map((name) => readFileSync(resolve(journal, name), 'utf8')),
    log: existsSync(resolve(paths.run, 'fixture.log'))
      ? read('validation-results/showcase/ex1/fixture.log')
      : '',
    paths,
  };
}

// The runs are separate processes in separate directories, so they run concurrently; they
// share one uninterrupted reference run.
describe.concurrent(
  'showcase resume after SIGKILL',
  { timeout: 600_000 },
  () => {
    const ROUNDS = 22;
    let baseline: ReturnType<typeof supervised> | undefined;
    const reference = () => (baseline ??= supervised(fresh(), ROUNDS));

    it('runs a stub world with a development handoff and a stage to the end', async () => {
      const run = await reference();
      expect(run.reason).toBe('done (complete)');
      expect(run.restarts).toBe(0);
      const state = JSON.parse(run.execution) as V7Execution;
      expect(state.world.tick).toBe(ROUNDS);
      expect(state.developments.map((d) => d.status)).toEqual(['accepted']);
      expect(state.world.revisions).toContain('fixture-signal@1');
    });
    for (const failpoint of [
      'dispatch:ordinary-40',
      'response:ordinary-41',
      'checkpoint:4',
      'develop',
    ])
      it(`ends byte-identical after a SIGKILL at ${failpoint}`, async () => {
        const expected = await reference();
        const run = await supervised(fresh(), ROUNDS, [failpoint]);
        expect(run.reason).toBe('done (complete)');
        expect(run.restarts).toBe(1);
        expect(run.execution).toBe(expected.execution);
        expect(run.journal).toEqual(expected.journal);
      });
    it('resumes from the previous checkpoint when the newest is corrupt', async () => {
      const expected = await reference();
      const directory = fresh();
      // Finish once, corrupt the newest checkpoint, and resume.
      const first = await supervised(directory, ROUNDS);
      expect(first.reason).toBe('done (complete)');
      const checkpoints = resolve(first.paths.run, 'checkpoints');
      const newest = readdirSync(checkpoints)
        .filter((n) => n.endsWith('.json'))
        .sort()
        .at(-1);
      if (!newest) throw new Error('No checkpoint.');
      writeFileSync(resolve(checkpoints, newest), 'corrupt');
      rmSync(resolve(first.paths.run, 'supervisor.json'));
      const again = await supervised(directory, ROUNDS);
      expect(again.log).toContain('falling back to the previous one');
      expect(again.execution).toBe(expected.execution);
    });
  },
);
