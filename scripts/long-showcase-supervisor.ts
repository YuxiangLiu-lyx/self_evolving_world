import { spawn } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { SHOWCASE_EXIT } from './long-showcase-run.js';
import {
  controlPath,
  durableJson,
  logLine,
  readJson,
} from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';
import { readSupervisor } from './long-showcase-status.js';
import type { SupervisorRecord } from './long-showcase-status.js';

/**
 * The supervisor keeps one worker running. It restarts a crashed worker with exponential
 * backoff, hands a development declaration to a new worker once it appears, extends a sealed
 * window after the stage wait, and stops for good on a login or usage-limit failure, the
 * budget, the deadline (after the worker froze the run) or five crashes within 60 minutes.
 * Every decision is written to supervisor.json and supervisor.log.
 */
export interface SupervisorOptions {
  /** The worker command for these extra arguments. */
  worker: (extra: string[]) => { command: string; args: string[] };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** How long a sealed stage waits for the continue file before extending anyway. */
  stageWait?: number;
  /** Poll interval while waiting for a declaration or the continue file. */
  poll?: number;
  /** Backoff of the first restart; it doubles per recent crash up to `maxBackoff`. */
  backoff?: number;
  maxBackoff?: number;
  /** The environment of each worker (tests add a one-time failpoint). */
  env?: (base: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
}
export const CRASH_LIMIT = { crashes: 5, windowMs: 60 * 60_000 };
const wait = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms);
  });

function save(paths: ShowcasePaths, record: SupervisorRecord): void {
  durableJson(resolve(paths.run, 'supervisor.json'), record);
}
function runWorker(
  paths: ShowcasePaths,
  options: SupervisorOptions,
  extra: string[],
): Promise<{ code: number | null; signal: string | null }> {
  const exitPath = resolve(paths.run, 'exit.json');
  rmSync(exitPath, { force: true });
  const { command, args } = options.worker(extra);
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd: paths.root,
      stdio: 'inherit',
      env: options.env ? options.env(process.env) : process.env,
    });
    durableJson(controlPath(paths, 'worker.pid'), { pid: child.pid ?? null });
    child.on('exit', (code, signal) => {
      done({ code, signal });
    });
  });
}
/** The pending development attempt named in the newest status file. */
function pendingAttempt(paths: ShowcasePaths): string | null {
  const path = resolve(paths.run, 'handoff.json');
  return existsSync(path)
    ? (readJson<{ attempt: string | null }>(path).attempt ?? null)
    : null;
}

export async function supervise(
  paths: ShowcasePaths,
  options: SupervisorOptions,
): Promise<string> {
  const now = options.now ?? Date.now,
    sleep = options.sleep ?? wait,
    poll = options.poll ?? 20_000;
  const record: SupervisorRecord = {
    ...readSupervisor(paths),
    pid: process.pid,
    startedAt: new Date(now()).toISOString(),
    stopped: null,
  };
  save(paths, record);
  const stop = (reason: string) => {
    record.stopped = reason;
    save(paths, record);
    logLine(paths, `Supervisor stops: ${reason}`);
    return reason;
  };
  let extra: string[] = [];
  for (;;) {
    if (existsSync(controlPath(paths, 'stop')))
      return stop('the stop file is set');
    logLine(paths, `Starting worker ${extra.join(' ')}`.trim());
    const result = await runWorker(paths, options, extra);
    const exitPath = resolve(paths.run, 'exit.json');
    const exit = existsSync(exitPath)
      ? readJson<{ code: number; reason: string }>(exitPath)
      : null;
    const reason =
      exit?.reason ?? `crash (${result.signal ?? String(result.code)})`;
    record.lastExit = {
      code: result.code,
      reason,
      at: new Date(now()).toISOString(),
    };
    save(paths, record);
    logLine(paths, `Worker exited: code ${String(result.code)}, ${reason}`);
    extra = [];
    if (exit && result.code === exit.code) {
      if (exit.code === SHOWCASE_EXIT.done) return stop(`done (${reason})`);
      if (exit.code === SHOWCASE_EXIT.development) {
        const attempt = pendingAttempt(paths);
        if (!attempt) return stop('a development handoff without an attempt');
        const declaration = resolve(paths.run, 'develop', `${attempt}.json`);
        while (!existsSync(declaration)) {
          if (existsSync(controlPath(paths, 'stop')))
            return stop('the stop file is set');
          await sleep(poll);
        }
        extra = ['--develop', declaration];
        continue;
      }
      if (exit.code === SHOWCASE_EXIT.stage) {
        const until = now() + (options.stageWait ?? 45 * 60_000);
        while (now() < until && !existsSync(controlPath(paths, 'continue'))) {
          if (existsSync(controlPath(paths, 'stop')))
            return stop('the stop file is set');
          await sleep(poll);
        }
        rmSync(controlPath(paths, 'continue'), { force: true });
        extra = ['--extend'];
        continue;
      }
      if (exit.code === SHOWCASE_EXIT.halted) {
        // The worker froze nothing yet; a new worker freezes the run at the deadline.
        if (reason === 'deadline') continue;
        return stop(reason);
      }
      if (exit.code === SHOWCASE_EXIT.stop) {
        if (reason === 'budget') {
          // Seal the archive once, then stop for good.
          await runWorker(paths, options, ['--freeze', 'budget']);
          return stop('budget');
        }
        return stop(reason);
      }
    }
    // A crash: restart with exponential backoff, unless five crashes fell within 60 minutes.
    record.crashes = [...record.crashes, new Date(now()).toISOString()];
    record.restarts += 1;
    save(paths, record);
    const recent = record.crashes.filter(
      (t) => Date.parse(t) > now() - CRASH_LIMIT.windowMs,
    ).length;
    if (recent >= CRASH_LIMIT.crashes)
      return stop(`${String(recent)} crashes within 60 minutes`);
    const delay = Math.min(
      options.maxBackoff ?? 10 * 60_000,
      (options.backoff ?? 15_000) * 2 ** (recent - 1),
    );
    logLine(paths, `Restarting after ${String(delay / 1000)} s.`);
    await sleep(delay);
  }
}
/** Declarations waiting in the inbox (for status output). */
export function waitingDeclarations(paths: ShowcasePaths): string[] {
  const directory = resolve(paths.run, 'develop');
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}
