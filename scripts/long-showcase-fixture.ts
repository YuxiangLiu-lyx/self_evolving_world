import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  continuousRegistry,
  v7Registry,
} from '@self-evolving-world/world-core';
import type { V7Package, V7World } from '@self-evolving-world/world-core';
import {
  newContinuousExecution,
  resolveContinuousDevelopment,
  extendContinuousWindow,
} from '../apps/simulator/src/continuous-run.js';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { initialLongWorld } from '../apps/simulator/src/long-scenario.js';
import {
  continuousAtomic,
  continuousSink,
  setDurableProbe,
} from './continuous-store.js';
import { runShowcase } from './long-showcase-run.js';
import type { ShowcaseEnvironment } from './long-showcase-run.js';
import { stubProvider } from './long-showcase-stub.js';
import {
  durableJson,
  latestCheckpoint,
  readJson,
  showcasePaths,
  writeCheckpoint,
} from './long-showcase-store.js';

/**
 * Test fixture: one showcase worker process over a stub policy in its own directory, with a
 * frozen clock so that runs are byte-comparable, and optional failpoints that kill the process
 * with SIGKILL. Used only by long-showcase.test.ts.
 *
 *   tsx scripts/long-showcase-fixture.ts DIR ROUNDS [--develop FILE | --extend]
 *
 * `SHOWCASE_FAILPOINT` kills at one point: `dispatch:ATTEMPT` (a request in flight),
 * `response:ATTEMPT` (a response recorded, not yet applied), `checkpoint:N` (inside the write
 * of checkpoint N), `develop` (a source revision written, the state not yet).
 */
const FIXED = Date.parse('2026-12-04T00:00:00.000Z');
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length) super(...(args as [string]));
    else super(FIXED);
  }
  static override now(): number {
    return FIXED;
  }
}
globalThis.Date = FixedDate as DateConstructor;
performance.now = () => 0;

const [directory = '', roundsText = '20', flag, value] = process.argv.slice(2);
const rounds = Number(roundsText);
const fired = resolve(directory, 'failpoint-fired');
// A failpoint fires once per run directory, in whichever worker reaches it.
const failpoint = existsSync(fired)
  ? ''
  : (process.env.SHOWCASE_FAILPOINT ?? '');
const kill = (): never => {
  writeFileSync(fired, failpoint);
  process.kill(process.pid, 'SIGKILL');
  throw new Error('unreachable');
};
export const FIXTURE_PACKAGE: V7Package = {
  id: 'fixture-signal',
  version: 1,
  scope: 'long-ex1',
  dependencies: ['foundation-open@1'],
  description: 'Fixture only: a signal without physical effect.',
  abilities: [
    {
      id: 'fixture-signal',
      name: 'Fixture signal',
      function: 'Fixture only: a signal without physical effect.',
      equivalence: 'fixture:signal',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
        additionalProperties: false,
      },
      prerequisites: [],
      learning: 1,
      costs: 'None.',
      effects: 'None.',
      handler: 'fixture.signal',
      revision: 'fixture-signal@1',
      authored: false,
      references: {},
      execution: {
        duration: 1,
        interruption: 'cancel',
        progress: 'One round.',
      },
    },
  ],
  satisfaction: [],
  resources: [],
  handlers: { 'fixture.signal': () => ({ complete: true, writes: [] }) },
  processes: {},
  visualComponents: [],
  events: [],
};
const registry = (world: V7World) =>
  v7Registry([...continuousRegistry(world).packages, FIXTURE_PACKAGE]);

const paths = showcasePaths(directory, 'ex1');
if (!existsSync(resolve(paths.run, 'checkpoints'))) {
  const state = newContinuousExecution(
    'stub',
    'chatgpt-plan',
    initialLongWorld('long-ex1', 'long-culture-v2-showcase'),
  );
  state.windowTarget = Math.min(rounds, 12);
  mkdirSync(paths.archive, { recursive: true });
  writeCheckpoint(paths, state, 'Genesis.');
}
const log = (message: string) => {
  writeFileSync(resolve(paths.run, 'fixture.log'), `${message}\n`, {
    flag: 'a',
  });
};
let latest: V7Execution = latestCheckpoint(paths, log).state;
const base = continuousSink(directory, 'ex1');
if (failpoint.startsWith('checkpoint:'))
  setDurableProbe((path) => {
    if (path.includes(`checkpoint-${failpoint.slice(11).padStart(6, '0')}-`))
      kill();
  });
const stub = stubProvider(() => latest, { request: { actor: 'lin', tick: 4 } });
const env: ShowcaseEnvironment = {
  paths,
  provider: (role, input) => {
    if (failpoint === `dispatch:${String(latest.pendingCall?.id)}`) kill();
    return stub(role, input);
  },
  registry,
  sink: {
    ...base,
    call: async (record) => {
      await base.call(record);
      if (failpoint === `response:${record.attempt.id}`) kill();
    },
  },
  deadline: null,
  finalRound: rounds,
  hard: { calls: 100_000, tokens: 1_000_000_000 },
  now: () => FIXED,
  sleep: () => Promise.resolve(),
  log,
  exit: (code, reason) => {
    durableJson(resolve(paths.run, 'exit.json'), { code, reason });
    process.exit(code);
  },
  checkRuntime: () => undefined,
  seal: () => Promise.resolve(),
  extend: (state, target) =>
    Promise.resolve(extendContinuousWindow(state, Math.min(rounds, target))),
  develop: (state, declaration) => {
    const d = declaration as {
      packages: string[];
      assignments: Record<string, string>;
      review: string;
    };
    // A stand-in for the source revision of a real handoff, to exercise the rollback.
    const history = resolve(paths.archive, 'fixture-history.json');
    const entries = existsSync(history) ? readJson<string[]>(history) : [];
    const attempt = state.barrier?.developmentAttempt ?? '';
    if (!entries.includes(attempt)) {
      continuousAtomic(history, [...entries, attempt]);
      if (failpoint === 'develop') kill();
    }
    return Promise.resolve(
      resolveContinuousDevelopment(
        state,
        d.packages,
        d.assignments,
        d.review,
        registry(state.world),
      ),
    );
  },
  status: () => undefined,
  handoff: () => undefined,
  observe: (state) => {
    latest = state;
  },
};
await runShowcase(env, {
  ...(flag === '--develop' && value ? { develop: readJson(value) } : {}),
  ...(flag === '--extend' ? { extend: true } : {}),
});
