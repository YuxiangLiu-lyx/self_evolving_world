import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { renewableAccessToken } from '../apps/simulator/src/chatgpt-renewal.js';
import { continuousProvider } from '../apps/simulator/src/continuous-provider.js';
import { extendContinuousWindow } from '../apps/simulator/src/continuous-run.js';
import { SHOWCASE } from '../apps/simulator/src/long-showcase.js';
import { prepareContinuousWindow } from './continuous-window.js';
import { finishContinuousWindow } from './continuous-finish.js';
import { currentContinuousRuntimeMatches } from './continuous-source.js';
import { readContinuousExecution } from './continuous-store.js';
import {
  acceptShowcaseDevelopment,
  issueShowcaseHandoff,
} from './long-showcase-develop.js';
import {
  readRejectionReviews,
  recordRejectionReview,
  rejectionStopAfter,
  runShowcase,
  setAsidePartialWindow,
} from './long-showcase-run.js';
import type {
  ShowcaseEnvironment,
  ShowcaseStopKind,
} from './long-showcase-run.js';
import { readSupervisor, writeShowcaseStatus } from './long-showcase-status.js';
import { showcaseDryReport } from './long-showcase-dry.js';
import {
  controlPath,
  durableJson,
  latestCheckpoint,
  logLine,
  readJson,
  showcasePaths,
  writeCheckpoint,
} from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';
import { supervise } from './long-showcase-supervisor.js';

/** The freeze deadline of the showcase run (the user's: 2026-12-06 18:00 America/New_York). */
export const SHOWCASE_DEADLINE = '2026-12-06T18:00:00-05:00';
export const SHOWCASE_HARD = {
  calls: SHOWCASE.ordinaryCalls + SHOWCASE.worldCalls,
  tokens: SHOWCASE.tokens,
};
const USAGE = `Usage:
  pnpm experiment:showcase -- start                  allocate the run (no model call) and start the supervisor
  pnpm experiment:showcase -- resume [exN]           start the supervisor again (also --resume); after a
                                                     rejection stop it records the review first
  pnpm experiment:showcase -- status [exN]           print the status file
  pnpm experiment:showcase -- stop [exN]             stop at the next round boundary
  pnpm experiment:showcase -- develop exN file.json  hand a development declaration to the supervisor
  pnpm experiment:showcase -- continue exN           extend a sealed stage now
  pnpm experiment:showcase -- dry-run [rounds]       stub policy under the supervisor, no model call`;

const root = process.cwd();
const currentPath = resolve(root, 'validation-results/showcase/current');
const currentRun = (given?: string): string => {
  const id =
    given ??
    (existsSync(currentPath)
      ? readFileSync(currentPath, 'utf8').trim()
      : undefined);
  if (!id || !/^ex[1-9]\d*$/.test(id)) throw new Error(USAGE);
  return id;
};
/** The checkout a run is pinned to: its worktree and the commit it started from. */
interface Pinned {
  root: string;
  commit: string;
  startedAt: string;
}
const pinnedPath = (paths: ShowcasePaths) => resolve(paths.run, 'pinned.json');
/** Every run command runs only in the run's own worktree, so that a command started from
 * another checkout never loads its code. */
function assertPinned(paths: ShowcasePaths): Pinned {
  if (!existsSync(pinnedPath(paths)))
    throw new Error(
      `${paths.id} has no pinned checkout here (${pinnedPath(paths)}); run this command in the run's worktree.`,
    );
  const pinned = readJson<Pinned>(pinnedPath(paths));
  if (realpathSync(pinned.root) !== realpathSync(root))
    throw new Error(
      `${paths.id} is pinned to ${pinned.root} at ${pinned.commit}; run this command there.`,
    );
  return pinned;
}
/** tsx from this checkout, with this checkout's tsconfig (which maps the core to its source),
 * whatever the working directory of the child. */
const tsx = (script: string, args: string[]) => ({
  command: resolve(root, 'node_modules/.bin/tsx'),
  args: [
    '--tsconfig',
    resolve(root, 'tsconfig.json'),
    resolve(root, script),
    ...args,
  ],
});

/** The environment of a real worker. */
function production(paths: ShowcasePaths, model: string): ShowcaseEnvironment {
  const deadline = Date.parse(SHOWCASE_DEADLINE);
  const log = (message: string) => {
    console.log(`${paths.id}: ${message}`);
    logLine(paths, message);
  };
  return {
    paths,
    provider: continuousProvider(renewableAccessToken, model),
    deadline,
    hard: SHOWCASE_HARD,
    now: Date.now,
    sleep: (ms) =>
      new Promise((done) => {
        setTimeout(done, ms);
      }),
    log,
    exit: (code, reason) => {
      durableJson(resolve(paths.run, 'exit.json'), {
        code,
        reason,
        at: new Date().toISOString(),
      });
      log(`Worker exits (${String(code)}): ${reason}.`);
      process.exit(code);
    },
    checkRuntime: (state) => {
      if (
        state.phase !== 'development' &&
        !currentContinuousRuntimeMatches(paths.root, paths.id)
      )
        throw new Error(
          'The runtime source differs from the run’s recorded revision outside a development handoff.',
        );
    },
    seal: (state) => {
      finishContinuousWindow(paths.root, paths.id, state);
      return Promise.resolve();
    },
    extend: (state, target) => {
      setAsidePartialWindow(paths, state);
      const history = resolve(paths.archive, 'window-history.json');
      const done =
        existsSync(history) &&
        readJson<{ from: number }[]>(history).some(
          (h) => h.from === state.windowTarget,
        );
      // A crash after the window copy and its history: finish the extension in memory.
      if (done) return Promise.resolve(extendContinuousWindow(state, target));
      prepareContinuousWindow(paths.root, paths.id, target);
      return Promise.resolve(readContinuousExecution(paths.root, paths.id));
    },
    develop: (state, declaration) => {
      try {
        return Promise.resolve(
          acceptShowcaseDevelopment(paths, state, declaration),
        );
      } catch (error) {
        log(
          `Development submission failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        return Promise.resolve(readContinuousExecution(paths.root, paths.id));
      }
    },
    status: (state, note) => {
      writeShowcaseStatus(paths, state, note, SHOWCASE_HARD, deadline);
    },
    handoff: (state) => {
      issueShowcaseHandoff(paths, state);
    },
    reviews: () => readRejectionReviews(paths),
  };
}

/** RESUME.md at the run root: everything a new session needs. */
function resumeText(id: string, pinned: Pinned): string {
  return `# Showcase run ${id}: how to resume

This run is driven by a detached supervisor (\`caffeinate -dimsu\` keeps macOS awake). It does
not depend on any Claude Code session.

## Pinned code

- **Worktree:** \`${pinned.root}\`
- **Start commit:** \`${pinned.commit}\` (${pinned.startedAt})

Run every command below in that worktree. Each one refuses to run in any other checkout, and
the supervisor starts workers with that worktree's \`node_modules/.bin/tsx\` and scripts, so a
resume never loads code from another checkout. Development handoffs change code in this
worktree only.

## Commands

| Task | Command |
| --- | --- |
| Status | \`pnpm experiment:showcase -- status ${id}\` (writes nothing; reads \`validation-results/showcase/${id}/status.md\`) |
| Resume after a crash, reboot or stop | \`pnpm experiment:showcase -- resume ${id}\` |
| Stop at the next round boundary | \`pnpm experiment:showcase -- stop ${id}\` |
| Hand over a development declaration | \`pnpm experiment:showcase -- develop ${id} file.json\` |
| Extend a sealed stage now | \`pnpm experiment:showcase -- continue ${id}\` |
| Inspect | \`validation-results/showcase/${id}/\`: \`status.md\`, \`status.json\`, \`supervisor.log\`, \`call-ledger.jsonl\`, \`handoff.json\`, \`checkpoints/\`, \`rounds/\` |

- **Status file:** \`validation-results/showcase/${id}/status.md\` (and \`status.json\`). It is
  rewritten every 20 rounds and at every stop, handoff and stage.
- **Resume:** the worker rebuilds the run from the newest valid checkpoint, replays the round
  journal after it and reuses every recorded response, so no paid call is repeated.
- **Development handoff:** \`handoff.json\` holds the World Agent's specification. Implement it
  under the run's scope, run \`pnpm test\`, write the declaration and pass it with \`develop\`.
- **Stops for good:** login failure (run \`pnpm experiment:login\`, then \`resume\`), a usage
  limit (wait for the reset, then \`resume\`), the hard budget, the deadline
  (${SHOWCASE_DEADLINE}) or five crashes within 60 minutes. The reason is in
  \`supervisor.json\` and the status file.
- **Rejection stop:** after three consecutive rejected outputs the run stops for review. Read
  the retained calls (\`experiment/${id}/calls/\`) and \`technical-pauses/\`. A harness bug gets
  its fix first; then \`resume\` records the review, and the actor decides again.
- **Design:** \`docs/presentation/showcase-design.md\`.
`;
}

function startSupervisor(paths: ShowcasePaths): number {
  const supervisor = readSupervisor(paths);
  if (supervisor.pid && !supervisor.stopped) {
    try {
      process.kill(supervisor.pid, 0);
      throw new Error(
        `A supervisor (pid ${String(supervisor.pid)}) is already running.`,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
  rmSync(controlPath(paths, 'stop'), { force: true });
  mkdirSync(paths.run, { recursive: true });
  const out = openSync(resolve(paths.run, 'supervisor.out'), 'a');
  const { command, args } = tsx('scripts/long-showcase.ts', [
    'supervise',
    paths.id,
  ]);
  // nohup and a new session detach it from the starting terminal; caffeinate keeps macOS awake.
  const child = spawn(
    '/usr/bin/nohup',
    ['/usr/bin/caffeinate', '-dimsu', command, ...args],
    {
      cwd: paths.root,
      detached: true,
      stdio: ['ignore', out, out],
      env: process.env,
    },
  );
  child.unref();
  return child.pid ?? 0;
}

/** A stub run under the real supervisor, with one SIGKILL of the worker in mid-run and a
 * development handoff, in validation-results/showcase-dry. No model is called. */
async function dryRun(rounds: number): Promise<void> {
  const directory = resolve(root, 'validation-results/showcase-dry');
  rmSync(directory, { recursive: true, force: true });
  const paths = showcasePaths(directory, 'ex1');
  mkdirSync(resolve(paths.run, 'develop'), { recursive: true });
  writeFileSync(
    resolve(paths.run, 'develop', 'development-1.json'),
    JSON.stringify({
      packages: ['fixture-signal@1'],
      assignments: { lin: 'fixture-signal' },
      review: 'Dry-run development of a signal without physical effect.',
    }),
  );
  const reason = await supervise(paths, {
    worker: (extra) =>
      tsx('scripts/long-showcase-fixture.ts', [
        directory,
        String(rounds),
        ...extra,
      ]),
    poll: 10,
    stageWait: 0,
    backoff: 1000,
    env: (env) => ({ ...env, SHOWCASE_FAILPOINT: 'dispatch:ordinary-200' }),
  });
  const report = showcaseDryReport(paths, rounds, reason);
  writeFileSync(
    resolve(root, 'docs/presentation/showcase-dry-run.json'),
    JSON.stringify(report, null, 1) + '\n',
  );
  console.log(JSON.stringify(report, null, 1));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const command = (args[0] ?? '').replace(/^--/, '');
  if (command === 'start') {
    const run = spawnSync(
      'pnpm',
      [
        'experiment:continuous',
        '--',
        'new',
        'long-culture-v2-showcase',
        '--prepare',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    process.stdout.write(run.stdout);
    process.stderr.write(run.stderr);
    const id = /Allocated (ex\d+)/.exec(run.stdout)?.[1];
    if (run.status !== 0 || !id) throw new Error('Allocation failed.');
    const paths = showcasePaths(root, id);
    const state = readContinuousExecution(root, id);
    const pinned: Pinned = {
      root: realpathSync(root),
      commit: execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim(),
      startedAt: new Date().toISOString(),
    };
    mkdirSync(paths.run, { recursive: true });
    durableJson(pinnedPath(paths), pinned);
    writeCheckpoint(paths, state, 'Genesis.');
    writeFileSync(currentPath, `${id}\n`);
    writeFileSync(resolve(paths.archive, 'RESUME.md'), resumeText(id, pinned));
    copyFileSync(
      resolve(paths.archive, 'RESUME.md'),
      resolve(paths.run, 'RESUME.md'),
    );
    writeShowcaseStatus(
      paths,
      state,
      'Allocated.',
      SHOWCASE_HARD,
      Date.parse(SHOWCASE_DEADLINE),
    );
    console.log(
      `${id}: supervisor started (pid ${String(startSupervisor(paths))}). Status: validation-results/showcase/${id}/status.md`,
    );
    return;
  }
  if (command === 'resume') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    // A rejection stop waits for review; resuming records that review (see RESUME.md).
    const { state } = latestCheckpoint(paths, () => undefined);
    const review = recordRejectionReview(
      paths,
      state,
      new Date().toISOString(),
    );
    if (review) {
      const message = `Resume records the review of the rejection stop at ${review.attempt} (round ${String(review.tick)}, ${String(review.consecutiveRejectedOutputs)} consecutive rejected outputs); the actor decides again, and the stop rule (${String(rejectionStopAfter(state))}) counts from here.`;
      logLine(paths, message);
      console.log(`${paths.id}: ${message}`);
    }
    console.log(
      `${paths.id}: supervisor started (pid ${String(startSupervisor(paths))}).`,
    );
    return;
  }
  if (command === 'status') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    console.log(readFileSync(resolve(paths.run, 'status.md'), 'utf8'));
    return;
  }
  if (command === 'stop') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    writeFileSync(controlPath(paths, 'stop'), `${new Date().toISOString()}\n`);
    console.log(
      `${paths.id}: the worker stops at the next round boundary or request; the supervisor then exits.`,
    );
    return;
  }
  if (command === 'continue') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    writeFileSync(
      controlPath(paths, 'continue'),
      `${new Date().toISOString()}\n`,
    );
    return;
  }
  if (command === 'develop') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    const handoff = readJson<{ attempt: string }>(
      resolve(paths.run, 'handoff.json'),
    );
    const file = args[2];
    if (!file) throw new Error(USAGE);
    mkdirSync(resolve(paths.run, 'develop'), { recursive: true });
    copyFileSync(
      resolve(root, file),
      resolve(paths.run, 'develop', `${handoff.attempt}.json`),
    );
    console.log(`${paths.id}: declaration for ${handoff.attempt} handed over.`);
    return;
  }
  if (command === 'supervise') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    const reason = await supervise(paths, {
      worker: (extra) =>
        tsx('scripts/long-showcase.ts', ['worker', paths.id, ...extra]),
    });
    console.log(`${paths.id}: supervisor stopped: ${reason}`);
    return;
  }
  if (command === 'worker') {
    const paths = showcasePaths(root, currentRun(args[1]));
    assertPinned(paths);
    const env = production(
      paths,
      latestCheckpoint(paths, () => undefined).state.model,
    );
    const flag = args[2];
    await runShowcase(env, {
      ...(flag === '--develop' && args[3]
        ? { develop: readJson<unknown>(args[3]) }
        : {}),
      ...(flag === '--extend' ? { extend: true } : {}),
      ...(flag === '--freeze'
        ? { freeze: (args[3] ?? 'stopped') as ShowcaseStopKind }
        : {}),
    });
    return;
  }
  if (command === 'dry-run') {
    await dryRun(Number(args[1] ?? 120));
    return;
  }
  throw new Error(USAGE);
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? (error.stack ?? error.message) : error,
  );
  process.exitCode = 1;
});
