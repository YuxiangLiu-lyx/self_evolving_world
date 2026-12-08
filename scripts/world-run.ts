import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { v7Clone, v7Signature } from '@self-evolving-world/world-core';
import type {
  V7Event,
  V7Package,
  V7World,
} from '@self-evolving-world/world-core';
import {
  newContinuousExecution,
  resolveContinuousDevelopment,
} from '../apps/simulator/src/continuous-run.js';
import type {
  V7Execution,
  V7Sink,
} from '../apps/simulator/src/continuous-run.js';
import {
  launcherGoalEdit,
  launcherRunWorld,
} from '../apps/simulator/src/long-launcher.js';
import { parallelDecisions } from '../apps/simulator/src/parallel-decisions.js';
import type { CallInFlight } from '../apps/simulator/src/parallel-decisions.js';
import type { RoleId } from '../apps/simulator/src/provider-config.js';
import { KeyRing } from '../apps/simulator/src/provider-keys.js';
import {
  callsByRole,
  fileLedger,
  pipelineProvider,
  providerTransport,
  roleModel,
} from '../apps/simulator/src/provider-role.js';
import type {
  ProviderLedger,
  RoleModel,
} from '../apps/simulator/src/provider-role.js';
import {
  continuousChart,
  continuousReport,
  measureContinuous,
} from './continuous-analysis.js';
import {
  buildContinuousReplay,
  continuousAtomic,
  continuousRead,
  continuousSink,
  reconstructContinuousSegment,
  continuousHash,
} from './continuous-store.js';
import type { V7ReplaySegment, V7StoredRound } from './continuous-store.js';
import { runShowcase, SHOWCASE_EXIT } from './long-showcase-run.js';
import type { ShowcaseEnvironment } from './long-showcase-run.js';
import {
  controlPath,
  durableJson,
  logLine,
  showcasePaths,
  writeCheckpoint,
} from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';
import { parseLauncherConfig } from './world-config.js';
import type { LauncherConfig } from './world-config.js';
import { loadRunPackages, runRegistry } from './world-registry.js';

/**
 * A local launcher run in `runs/<run>/`: the experiments' pipeline (culture v2 world,
 * continuous controller, request builder and parsers, archive sink and round journal) under the
 * showcase run's worker, checkpoints, call cache and resume. Only the goal text, people, layout,
 * rounds, call budgets and the providers per role come from the page.
 *
 *   runs/<run>/config.json          the page's settings and models, never a key
 *   runs/<run>/ledger.jsonl         every provider call: role, provider, model, outcome, usage
 *   runs/<run>/experiment/ex1/      the archive (the viewer opens it)
 *   runs/<run>/state/               checkpoints, dispatch ledger, status, live snapshot (with the
 *                                   requests in flight)
 *   runs/<run>/development/<id>/    each handoff's transcript, validations and result
 *   runs/<run>/registry/            packages that passed validation
 */
export const ARCHIVE_ID = 'ex1';
export const runPaths = (runDir: string): ShowcasePaths =>
  showcasePaths(runDir, ARCHIVE_ID, { run: resolve(runDir, 'state') });
export const readConfig = (runDir: string): LauncherConfig =>
  parseLauncherConfig(
    JSON.parse(readFileSync(resolve(runDir, 'config.json'), 'utf8')),
  );

/** Event types that carry or receive words: what the page's speech bubbles read. */
const WORD_EVENTS = new Set(['told', 'invited', 'message', 'heard']);
/** The words of the last `rounds` rounds, oldest first, at most `limit` events. */
export function recentWords(
  kept: readonly V7Event[],
  events: readonly V7Event[],
  tick: number,
  rounds = 12,
  limit = 120,
): V7Event[] {
  const seen = new Set(kept.map((e) => e.id));
  return [
    ...kept,
    ...events.filter((e) => WORD_EVENTS.has(e.type) && !seen.has(e.id)),
  ]
    .filter((e) => e.tick > tick - rounds)
    .slice(-limit);
}

/** A new run directory under `runs/`, named by its start time. */
export function newRunDirectory(root: string, now = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  let dir = resolve(root, 'runs', stamp);
  for (let k = 2; existsSync(dir); k++)
    dir = resolve(root, 'runs', `${stamp}-${String(k)}`);
  return dir;
}

/** Genesis: the world, the archive files and the first checkpoint. No model is called. */
export function createRun(
  root: string,
  runDir: string,
  config: LauncherConfig,
): V7Execution {
  mkdirSync(runDir, { recursive: true });
  const name = runDir.split('/').at(-1) ?? 'run';
  const world = launcherRunWorld(
    {
      scope: `run-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      people: config.people,
      layout: config.layout,
      rounds: config.rounds,
    },
    { decision: config.budget.decision, world: config.budget.world },
  );
  const state = newContinuousExecution(
    config.roles.decision.model,
    'chatgpt-plan',
    world,
  );
  const paths = runPaths(runDir);
  const git = (...args: string[]) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    } catch {
      return 'unknown';
    }
  };
  writeFileSync(
    resolve(runDir, 'config.json'),
    JSON.stringify(config, null, 1) + '\n',
  );
  continuousAtomic(resolve(paths.archive, 'manifest.json'), {
    format: 'self-evolving-world/experiment',
    version: 7,
    id: ARCHIVE_ID,
    objective: `Local launcher run with ${String(config.people.length)} people for ${String(config.rounds)} rounds on the culture v2 world (${config.layout.kind} layout).`,
    schedule: 'continuous-v1',
    controller: 'chatgpt-plan',
    steps: 0,
    targetWindow: state.windowTarget,
    status: 'running',
    externalModelCalls: 0,
    createdAt: new Date().toISOString(),
    launcher: {
      roles: {
        decision: config.roles.decision,
        world: config.roles.world,
        developer: config.roles.developer,
      },
      goal: config.goal,
      layout: config.layout,
    },
    provenance: {
      revision: git('rev-parse', 'HEAD'),
      dirty: git('status', '--porcelain') !== '',
      node: process.version,
      platform: process.platform,
    },
    files: [],
  });
  continuousAtomic(resolve(paths.archive, 'configuration.json'), world.config);
  continuousAtomic(resolve(paths.archive, 'initial.json'), world);
  continuousAtomic(resolve(paths.archive, 'execution.json'), state);
  writeCheckpoint(paths, state, 'Genesis.');
  writeStatus(paths, state, 'Created.');
  return state;
}

export interface LauncherStatus {
  tick: number;
  rounds: number;
  phase: V7Execution['phase'];
  reason: string | null;
  note: string;
  attempts: number;
  developments: number;
  at: string;
}
function writeStatus(
  paths: ShowcasePaths,
  state: V7Execution,
  note: string,
): void {
  const status: LauncherStatus = {
    tick: state.world.tick,
    rounds: state.windowTarget,
    phase: state.phase,
    reason: state.reason,
    note,
    attempts: state.attempts.length,
    developments: state.developments.length,
    at: new Date().toISOString(),
  };
  durableJson(resolve(paths.run, 'status.json'), status);
}

/** The developer's result for a handoff, as the worker applies it. */
export interface LauncherDeclaration {
  attempt: string;
  status: 'registered' | 'rejected';
  package: string | null;
  assignments: Record<string, string>;
  review: string;
  reason: string;
}
/** Resolve the waiting handoff: install a registered package from the run's registry, or turn
 * its develop reviews into rejections and continue, as an empty handoff does. */
export function applyDeclaration(
  state: V7Execution,
  declaration: LauncherDeclaration,
  packages: readonly V7Package[],
): V7Execution {
  const attempt = state.barrier?.developmentAttempt;
  if (!state.barrier || attempt !== declaration.attempt)
    throw new Error('The declaration does not belong to the waiting handoff.');
  if (declaration.status === 'registered' && declaration.package)
    return resolveContinuousDevelopment(
      state,
      [declaration.package],
      declaration.assignments,
      declaration.review,
      runRegistry(state.world, packages),
    );
  const reviewed = v7Clone(state);
  if (!reviewed.barrier) throw new Error('Missing barrier.');
  // Requests without a valid World Agent review (its replies were rejected twice) are rejected
  // here, as a development session would declare them.
  if (
    !reviewed.barrier.reviews.length &&
    Object.keys(reviewed.barrier.requests).length
  )
    reviewed.barrier.reviews = Object.keys(reviewed.barrier.requests).map(
      (actor) => ({
        actor,
        decision: 'reject',
        ability: null,
        reason: 'The World Agent gave no valid review of this request.',
        specification: '',
        learning: 0,
      }),
    );
  reviewed.barrier.reviews = reviewed.barrier.reviews.map((r) =>
    r.decision === 'develop'
      ? {
          ...r,
          decision: 'reject',
          ability: null,
          learning: 0,
          reason: `${r.reason} The development handoff was rejected: ${declaration.reason}`,
        }
      : r,
  );
  const resolved = resolveContinuousDevelopment(
    reviewed,
    [],
    {},
    `Rejected handoff: ${declaration.reason}`.padEnd(40, '.'),
  );
  const finished = resolved.developments.find((a) => a.id === attempt);
  if (finished) finished.counted = false;
  return resolved;
}

/** Seal the run for the viewer: replay index, results, report and chart. No browser capture. */
export function sealRun(
  runDir: string,
  state: V7Execution,
  packages: readonly V7Package[],
): void {
  const paths = runPaths(runDir);
  const initial = continuousRead<V7World>(
    resolve(paths.archive, 'initial.json'),
  );
  const index = buildContinuousReplay(runDir, ARCHIVE_ID, initial, state);
  const frames: V7World[] = [],
    rounds: V7ReplaySegment['rounds'] = [];
  for (const part of index.segments) {
    const segment = continuousRead<V7ReplaySegment>(
      resolve(paths.archive, part.path),
    );
    const values = reconstructContinuousSegment(
      segment,
      runRegistry(segment.initial, packages),
    );
    frames.push(...(frames.length ? values.slice(1) : values));
    rounds.push(...segment.rounds);
  }
  const results = measureContinuous(state, frames, rounds);
  continuousAtomic(resolve(paths.archive, 'results.json'), results);
  writeFileSync(
    resolve(paths.archive, 'report.md'),
    continuousReport(ARCHIVE_ID, state, results),
  );
  writeFileSync(
    resolve(paths.archive, 'overview.svg'),
    continuousChart(state, frames),
  );
  const manifestPath = resolve(paths.archive, 'manifest.json');
  continuousAtomic(manifestPath, {
    ...continuousRead<Record<string, unknown>>(manifestPath),
    steps: state.world.tick,
    externalModelCalls: state.attempts.length,
    windowPhase: state.phase,
    status: state.phase === 'running' ? 'running' : 'paused',
  });
}

/** The launcher's stop request. The worker turns it into the showcase stop file once a round
 * is committed, so that it stops at that boundary and not before a request in the middle of a
 * round, when replies sent ahead for the round would be lost and paid for again on resume. */
export const STOP_AT_BOUNDARY = 'stop-at-boundary';
/** The sentence the controller appends to the review of a request its handoff registered. */
export const REGISTERED = 'Implemented at the preserved round boundary.';
/** One line per World Agent review of the run, for the page's capability list; and the stop
 * request taking effect at the round boundary. */
function reviewSink(runDir: string, base: V7Sink): V7Sink {
  return {
    ...base,
    round: async (record, state) => {
      await base.round(record, state);
      const paths = runPaths(runDir);
      if (existsSync(resolve(paths.run, STOP_AT_BOUNDARY)))
        writeFileSync(
          controlPath(paths, 'stop'),
          `${new Date().toISOString()}\n`,
        );
      if (record.reviews.length) {
        const path = resolve(runDir, 'state', 'reviews.jsonl');
        const lines = record.reviews.map((r) =>
          JSON.stringify({
            tick: record.tick - 1,
            actor: r.actor,
            decision: r.decision,
            ability: r.ability,
            reason: r.reason.slice(0, 600),
            // Decided on the whole reason: the kept part may lose its last sentence.
            registered: r.decision === 'reuse' && r.reason.endsWith(REGISTERED),
            request: record.actions[r.actor]?.args ?? null,
          }),
        );
        writeFileSync(
          path,
          `${existsSync(path) ? readFileSync(path, 'utf8') : ''}${lines.join('\n')}\n`,
        );
      }
    },
  };
}

/** The keys the parent sends on standard input: one JSON line, then end of input. */
async function readKeys(): Promise<KeyRing> {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text += String(chunk);
  const ring = new KeyRing();
  const raw = text.trim()
    ? (JSON.parse(text) as Partial<Record<RoleId, string>>)
    : {};
  for (const role of ['decision', 'world', 'developer'] as const) {
    const key = raw[role];
    if (typeof key === 'string' && key) ring.set(role, key);
  }
  return ring;
}

/** Role models of a worker or the parent, with the run's provider ledger and call budgets. */
export function runRoleModels(options: {
  config: LauncherConfig;
  ring: KeyRing;
  ledger: ProviderLedger;
  onBudget: (role: RoleId) => void;
  chatgptToken?: () => Promise<string>;
  fetchImpl?: typeof fetch;
}): Record<'decision' | 'world', RoleModel> {
  const make = (role: 'decision' | 'world') => {
    const config = options.config.roles[role];
    return roleModel({
      role,
      config,
      ledger: options.ledger,
      redact: (t) => options.ring.redactAll(t),
      beforeCall: (r) => {
        if (
          callsByRole(options.ledger.entries())[r] >= options.config.budget[r]
        )
          options.onBudget(r);
      },
      transport: providerTransport(config, () => options.ring.get(role), {
        ...(options.fetchImpl ? { fetch: options.fetchImpl } : {}),
        ...(options.chatgptToken ? { chatgptToken: options.chatgptToken } : {}),
      }),
    });
  };
  return { decision: make('decision'), world: make('world') };
}

/** The worker process: `tsx scripts/world-run.ts worker <runDir> [--develop file]`. */
async function worker(runDir: string, developFile?: string): Promise<void> {
  const ring = await readKeys();
  const config = readConfig(runDir);
  const paths = runPaths(runDir);
  const ledger = fileLedger(resolve(runDir, 'ledger.jsonl'));
  let packages = await loadRunPackages(runDir);
  const exit = (code: number, reason: string): never => {
    durableJson(resolve(paths.run, 'exit.json'), {
      code,
      reason,
      at: new Date().toISOString(),
    });
    logLine(paths, `Worker exits (${String(code)}): ${reason}.`);
    process.exit(code);
  };
  const models = runRoleModels({
    config,
    ring,
    ledger,
    onBudget: (role) => exit(SHOWCASE_EXIT.stop, `budget:${role}`),
  });
  let lastLive = 0,
    lastTick = -1,
    latest: V7Execution | null = null,
    inFlight: CallInFlight[] = [];
  // Words of the last rounds, so that the page misses none between two of its polls.
  let words: V7Event[] = [];
  /** The page's live snapshot: the world, recent words and the requests in flight. Written
   * whole and then renamed, so that a reader never sees half a file. */
  const writeLive = () => {
    if (!latest) return;
    const path = resolve(paths.run, 'live.json');
    writeFileSync(
      `${path}.tmp`,
      JSON.stringify({
        phase: latest.phase,
        world: latest.world,
        words,
        inFlight,
      }),
    );
    renameSync(`${path}.tmp`, path);
  };
  // The independent decision calls of a round go out together (the controller is unchanged).
  const parallel = parallelDecisions({
    provider: pipelineProvider({
      ...models,
      edit: (request, role) =>
        role === 'ordinary' ? launcherGoalEdit(request, config.goal) : request,
    }),
    state: () => latest,
    remaining: (role) => {
      const name = role === 'ordinary' ? 'decision' : 'world';
      return config.budget[name] - callsByRole(ledger.entries())[name];
    },
    onChange: (calls) => {
      inFlight = calls;
      writeLive();
    },
    log: (message) => {
      logLine(paths, message);
    },
  });
  const env: ShowcaseEnvironment = {
    paths,
    provider: parallel.provider,
    registry: (world) => runRegistry(world, packages),
    sink: reviewSink(runDir, continuousSink(runDir, ARCHIVE_ID)),
    deadline: null,
    finalRound: config.rounds,
    hard: { calls: Number.MAX_SAFE_INTEGER, tokens: Number.MAX_SAFE_INTEGER },
    now: Date.now,
    sleep: (ms) =>
      new Promise((done) => {
        setTimeout(done, ms);
      }),
    log: (message) => {
      logLine(paths, message);
    },
    exit,
    checkRuntime: () => undefined,
    seal: (state) => {
      sealRun(runDir, state, packages);
      return Promise.resolve();
    },
    extend: () => Promise.reject(new Error('A launcher run has one window.')),
    develop: async (state, declaration) => {
      packages = await loadRunPackages(runDir);
      const d = declaration as LauncherDeclaration;
      durableJson(
        resolve(paths.archive, 'development', `${d.attempt}-declaration.json`),
        d,
      );
      return applyDeclaration(state, d, packages);
    },
    status: (state, note) => {
      writeStatus(paths, state, note);
    },
    handoff: () => undefined,
    observe: (state) => {
      latest = state;
      const now = Date.now();
      if (state.world.tick === lastTick && now - lastLive < 1000) return;
      lastLive = now;
      words = recentWords(words, state.world.events, state.world.tick);
      lastTick = state.world.tick;
      writeLive();
    },
  };
  await runShowcase(
    env,
    developFile
      ? { develop: JSON.parse(readFileSync(developFile, 'utf8')) as unknown }
      : {},
  );
}

/** The run's saved state, checked against the configuration recorded at genesis. (The
 * experiments' reader also requires each tag's canonical configuration, which a launcher run
 * replaces with the page's settings.) A round committed to the journal after the last save
 * wins, as in the experiments. */
export function savedState(runDir: string): V7Execution {
  const paths = runPaths(runDir);
  let state = continuousRead<V7Execution>(
    resolve(paths.archive, 'execution.json'),
  );
  const config = continuousRead<unknown>(
    resolve(paths.archive, 'configuration.json'),
  );
  const header = state as unknown as {
    version?: unknown;
    world: { protocol?: unknown };
  };
  if (
    header.version !== 7 ||
    header.world.protocol !== 'continuous-v1' ||
    v7Signature(state.world.config) !== v7Signature(config)
  )
    throw new Error('The run state does not match its recorded configuration.');
  const next = resolve(
    paths.journal,
    'rounds',
    `${String(state.world.tick + 1).padStart(6, '0')}.json`,
  );
  if (existsSync(next)) {
    const commit = continuousRead<{
      record: V7StoredRound;
      state: V7Execution;
    }>(next);
    if (
      commit.record.before === continuousHash(state.world) &&
      commit.record.after === continuousHash(commit.state.world)
    )
      state = commit.state;
  }
  return state;
}
export const runList = (root: string): string[] =>
  existsSync(resolve(root, 'runs'))
    ? readdirSync(resolve(root, 'runs'))
        .filter((name) =>
          existsSync(resolve(root, 'runs', name, 'config.json')),
        )
        .sort()
        .reverse()
    : [];

if (process.argv[2] === 'worker' && process.argv[3])
  await worker(
    resolve(process.argv[3]),
    process.argv[4] === '--develop' ? process.argv[5] : undefined,
  );
