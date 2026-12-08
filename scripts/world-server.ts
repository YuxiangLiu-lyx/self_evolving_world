import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { V7World } from '@self-evolving-world/world-core';
import {
  DEFAULT_PEOPLE,
  DEFAULT_LEANINGS,
  LAUNCHER_LIMITS,
  OPEN_GOAL_TEXT,
} from '../apps/simulator/src/long-launcher.js';
import {
  environmentKeyName,
  parseProviderConfig,
  ROLES,
} from '../apps/simulator/src/provider-config.js';
import type {
  ProviderConfig,
  RoleId,
} from '../apps/simulator/src/provider-config.js';
import { KeyRing } from '../apps/simulator/src/provider-keys.js';
import {
  BudgetExhausted,
  callsByRole,
  fileLedger,
  outputCounts,
  providerTransport,
  roleModel,
  testConnection,
} from '../apps/simulator/src/provider-role.js';
import { buildContinuousReplay, continuousRead } from './continuous-store.js';
import { rebuildShowcase, SHOWCASE_EXIT } from './long-showcase-run.js';
import { readJson, writeCheckpoint } from './long-showcase-store.js';
import { parseLauncherConfig } from './world-config.js';
import type { LauncherConfig } from './world-config.js';
import {
  cliAvailable,
  runBuiltInDeveloper,
  runCliDeveloper,
  testCli,
} from './world-developer.js';
import type { DeveloperOutcome } from './world-developer.js';
import { loadRunPackages, runRegistry } from './world-registry.js';
import {
  ARCHIVE_ID,
  createRun,
  newRunDirectory,
  readConfig,
  runList,
  runPaths,
  savedState,
  STOP_AT_BOUNDARY,
} from './world-run.js';
import type { LauncherDeclaration } from './world-run.js';
import {
  callDetail,
  redactFile,
  redactSessionStrings,
  handoffOutcomes,
  reviewStatus,
  roundWorld,
  runFile,
  runLogs,
  runZip,
} from './world-logs.js';
import type { ReviewLine } from './world-logs.js';

/**
 * The local launcher behind `pnpm world`: one page on 127.0.0.1, one run at a time. It holds
 * keys in memory, starts the run's worker process (keys on its standard input only), runs the
 * developer between worker processes, restarts a crashed worker, and serves the page, the live
 * state and the existing observatory for a run's archive.
 */
export type RunState =
  'running' | 'developing' | 'stopping' | 'stopped' | 'complete' | 'failed';
interface Active {
  id: string;
  dir: string;
  config: LauncherConfig;
  state: RunState;
  message: string;
  worker: ChildProcess | null;
  stop: boolean;
  crashes: number[];
}
export interface LauncherOptions {
  root: string;
  env?: Record<string, string | undefined>;
  /** Injected for tests: the sign-in token and fetch of the parent's developer calls. */
  chatgptToken?: () => Promise<string>;
  fetch?: typeof fetch;
  /** The ChatGPT session file whose existence (never content) shows sign-in. */
  sessionPath?: string;
  /** Fewer restarts and shorter waits in tests. */
  restartDelayMs?: number;
}
/** The page's default port. It is not on the Fetch standard's list of blocked ports, so browsers
 * and Node's `fetch` both reach it (the former default, 4190, is blocked). */
export const DEFAULT_PORT = 4280;
const KEY_VARIABLES =
  /^(SEW_[A-Z]+_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|OPENROUTER_API_KEY)$/;

export class Launcher {
  readonly ring = new KeyRing();
  active: Active | null = null;
  /** Why `--start` could not start its run, shown on the page until a run starts. */
  startError: string | null = null;
  readonly root: string;
  readonly env: Record<string, string | undefined>;
  constructor(readonly options: LauncherOptions) {
    this.root = options.root;
    this.env = options.env ?? process.env;
  }
  get sessionPath(): string {
    return (
      this.options.sessionPath ??
      join(homedir(), '.config/self-evolving-world/chatgpt-session.json')
    );
  }
  /** What the page may know: which keys exist (never their values), sign-in, CLIs and runs. */
  session() {
    return {
      signedIn: existsSync(this.sessionPath),
      keys: Object.fromEntries(ROLES.map((r) => [r, this.ring.has(r)])),
      environmentKeys: Object.keys(this.env).filter(
        (k) => KEY_VARIABLES.test(k) && this.env[k],
      ),
      cli: { claude: cliAvailable('claude'), codex: cliAvailable('codex') },
      defaults: {
        people: DEFAULT_PEOPLE,
        leanings: DEFAULT_LEANINGS,
        goal: OPEN_GOAL_TEXT,
        limits: LAUNCHER_LIMITS,
      },
      runs: runList(this.root),
      startError: this.startError,
      active: this.active
        ? {
            id: this.active.id,
            state: this.active.state,
            message: this.active.message,
          }
        : null,
    };
  }
  setKey(role: RoleId, key: string): void {
    this.ring.set(role, key);
  }
  /** The key of a role for a provider: the page's, else its environment variable. */
  key(role: RoleId, config: ProviderConfig): string | undefined {
    const name = environmentKeyName(role, config, this.env);
    return this.ring.get(role) ?? (name ? this.env[name] : undefined);
  }
  redact(text: string): string {
    const extra = Object.entries(this.env)
      .filter(([k, v]) => KEY_VARIABLES.test(k) && v)
      .map(([, v]) => v ?? '');
    let out = this.ring.redactAll(text);
    for (const secret of extra)
      if (secret.length >= 8) out = out.split(secret).join('[REDACTED]');
    return out;
  }
  #transport(role: RoleId, config: ProviderConfig) {
    return providerTransport(config, () => this.key(role, config), {
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      ...(this.options.chatgptToken
        ? { chatgptToken: this.options.chatgptToken }
        : {}),
    });
  }
  /** One tiny call for a role; the ledger of a connection test is not kept. */
  async test(
    role: RoleId,
    raw: unknown,
  ): Promise<{ ok: boolean; error?: string }> {
    const record = raw as {
      mode?: unknown;
      cli?: unknown;
      model?: unknown;
      provider?: unknown;
    };
    if (role === 'developer' && record.mode === 'cli') {
      const cli = record.cli === 'codex' ? 'codex' : 'claude';
      return testCli(
        cli,
        cli,
        typeof record.model === 'string' && record.model
          ? record.model
          : undefined,
      );
    }
    let config: ProviderConfig;
    try {
      config = parseProviderConfig(
        role === 'developer' ? record.provider : raw,
        role,
      );
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    const missing = this.#missing(role, config);
    if (missing) return { ok: false, error: missing };
    const ledger = { append: () => undefined, entries: () => [] };
    return testConnection({
      role,
      config,
      transport: this.#transport(role, config),
      ledger,
      redact: (t) => this.redact(t),
    });
  }
  #missing(role: RoleId, config: ProviderConfig): string | null {
    if (config.kind === 'chatgpt-signin')
      return existsSync(this.sessionPath)
        ? null
        : 'Not signed in with ChatGPT: use "Sign in with ChatGPT" (pnpm experiment:login).';
    if (config.kind === 'anthropic' && !this.key(role, config))
      return `Enter the ${role} key (or set ANTHROPIC_API_KEY).`;
    if (config.kind === 'openai-compatible' && !this.key(role, config)) {
      const host = new URL(config.baseUrl ?? 'http://localhost').hostname;
      if (!['localhost', '127.0.0.1', '::1'].includes(host))
        return `Enter the ${role} key for ${host}.`;
    }
    return null;
  }
  #requireKeys(config: LauncherConfig): void {
    const problems = [
      this.#missing('decision', config.roles.decision),
      this.#missing('world', config.roles.world),
      config.roles.developer.mode === 'built-in'
        ? this.#missing('developer', config.roles.developer.provider)
        : cliAvailable(config.roles.developer.cli)
          ? null
          : `${config.roles.developer.cli} is not on PATH.`,
    ].filter((p): p is string => p !== null);
    if (problems.length) throw new Error(problems.join(' '));
  }
  /** Start a new run with the page's settings. */
  start(raw: unknown): string {
    if (
      this.active &&
      ['running', 'developing', 'stopping'].includes(this.active.state)
    )
      throw new Error('A run is already going; stop it first.');
    const config = parseLauncherConfig(raw);
    this.#requireKeys(config);
    const dir = newRunDirectory(this.root);
    createRun(this.root, dir, config);
    const id = dir.split(sep).at(-1) ?? '';
    this.startError = null;
    this.active = {
      id,
      dir,
      config,
      state: 'running',
      message: 'Starting.',
      worker: null,
      stop: false,
      crashes: [],
    };
    this.#spawn();
    return id;
  }
  /**
   * `pnpm world -- --start settings.json`: start a run from a saved file, relative to the
   * repository. A failure keeps its reason for the page and is thrown for the terminal.
   */
  startFile(path: string): string {
    try {
      return this.start(
        JSON.parse(readFileSync(resolve(this.root, path), 'utf8')) as unknown,
      );
    } catch (error) {
      this.startError = this.redact(
        `Could not start ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new Error(this.startError, { cause: error });
    }
  }
  /** The saved settings the page offers as presets: `docs/try-configs/*.json`, checked. */
  presets(): {
    name: string;
    file: string;
    config: LauncherConfig | null;
    error: string | null;
  }[] {
    const dir = resolve(this.root, 'docs/try-configs');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => {
        const file = `docs/try-configs/${name}`;
        try {
          return {
            name: name.slice(0, -'.json'.length),
            file,
            config: parseLauncherConfig(
              JSON.parse(readFileSync(resolve(dir, name), 'utf8')),
            ),
            error: null,
          };
        } catch (error) {
          return {
            name: name.slice(0, -'.json'.length),
            file,
            config: null,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      });
  }
  /** Stop at the next round boundary, then checkpoint. The worker stops there itself, after
   * the round's decisions: a reply sent ahead is never lost (ADR-0043). */
  stop(): void {
    const run = this.active;
    if (!run || !['running', 'developing'].includes(run.state))
      throw new Error('No run is going.');
    run.stop = true;
    writeFileSync(
      resolve(runPaths(run.dir).run, STOP_AT_BOUNDARY),
      `${new Date().toISOString()}\n`,
    );
    run.state = 'stopping';
    run.message = 'Stopping at the next round boundary.';
  }
  /** Resume a stopped run from its newest checkpoint and journal, as the showcase run does. */
  resume(id: string): void {
    if (
      this.active &&
      ['running', 'developing', 'stopping'].includes(this.active.state)
    )
      throw new Error('A run is already going.');
    const dir = this.#runDir(id);
    const config = readConfig(dir);
    this.#requireKeys(config);
    for (const name of ['stop', STOP_AT_BOUNDARY])
      rmSync(resolve(runPaths(dir).run, name), { force: true });
    this.active = {
      id,
      dir,
      config,
      state: 'running',
      message: 'Resuming.',
      worker: null,
      stop: false,
      crashes: [],
    };
    const state = savedState(dir);
    const pending = state.barrier?.developmentAttempt;
    if (
      state.phase === 'development' &&
      pending &&
      !existsSync(this.#declarationPath(dir, pending))
    )
      this.#guard(this.#develop());
    else
      this.#spawn(
        pending
          ? this.#declarationIfPending(dir, state.phase, pending)
          : undefined,
      );
  }
  #runDir(id: string): string {
    if (!/^[0-9TZ-]+$/.test(id) || !runList(this.root).includes(id))
      throw new Error('Unknown run.');
    return resolve(this.root, 'runs', id);
  }
  #declarationPath(dir: string, attempt: string) {
    return resolve(runPaths(dir).run, 'develop', `${attempt}.json`);
  }
  #declarationIfPending(
    dir: string,
    phase: string,
    attempt: string,
  ): string | undefined {
    const path = this.#declarationPath(dir, attempt);
    return phase === 'development' && existsSync(path) ? path : undefined;
  }
  #log(text: string): void {
    const run = this.active;
    if (!run) return;
    mkdirSync(runPaths(run.dir).run, { recursive: true });
    appendFileSync(
      resolve(runPaths(run.dir).run, 'worker.log'),
      this.redact(text),
    );
  }
  #spawn(developFile?: string): void {
    const run = this.active;
    if (!run) return;
    const config = run.config;
    const keys: Partial<Record<RoleId, string>> = {};
    for (const role of ['decision', 'world'] as const) {
      const key = this.key(role, config.roles[role]);
      if (key) keys[role] = key;
    }
    const child = spawn(
      resolve(this.root, 'node_modules/.bin/tsx'),
      [
        resolve(this.root, 'scripts/world-run.ts'),
        'worker',
        run.dir,
        ...(developFile ? ['--develop', developFile] : []),
      ],
      {
        cwd: this.root,
        // Keys travel on standard input only, never in the environment or arguments.
        env: Object.fromEntries(
          Object.entries(this.env).filter(
            (e): e is [string, string] =>
              e[1] !== undefined && !KEY_VARIABLES.test(e[0]),
          ),
        ),
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    run.worker = child;
    run.state = 'running';
    run.message = developFile
      ? 'Applying the development handoff.'
      : 'Running.';
    child.stdout.setEncoding('utf8').on('data', (t: string) => {
      this.#log(t);
    });
    child.stderr.setEncoding('utf8').on('data', (t: string) => {
      this.#log(t);
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(JSON.stringify(keys));
    child.on('exit', (code) => {
      if (this.active !== run) return;
      run.worker = null;
      this.#guard(this.#exited(code));
    });
  }
  async #exited(code: number | null): Promise<void> {
    const run = this.active;
    if (!run) return;
    const exit = existsSync(resolve(runPaths(run.dir).run, 'exit.json'))
      ? readJson<{ reason: string; code: number }>(
          resolve(runPaths(run.dir).run, 'exit.json'),
        )
      : null;
    const reason = exit?.code === code ? exit.reason : '';
    if (code === SHOWCASE_EXIT.development) {
      if (run.stop) {
        this.#stopped('Stopped before the development handoff.');
        return;
      }
      await this.#develop();
      return;
    }
    if (code === SHOWCASE_EXIT.done && reason === 'budget') {
      this.#stopped('A call budget is spent; the run is frozen.');
      return;
    }
    if (code === SHOWCASE_EXIT.done || code === SHOWCASE_EXIT.stage) {
      run.state = 'complete';
      run.message = 'All rounds are complete; the archive is sealed.';
      return;
    }
    if (code === SHOWCASE_EXIT.halted) {
      this.#stopped('Stopped by the user.');
      return;
    }
    if (code === SHOWCASE_EXIT.stop) {
      const why = reason.startsWith('budget')
        ? `The ${reason.split(':')[1] ?? ''} call budget is spent.`
        : reason === 'login'
          ? 'Sign-in or key failure.'
          : reason === 'usage-limit'
            ? 'The provider reported a usage limit.'
            : reason === 'rejections'
              ? 'Stopped after three consecutive rejected outputs.'
              : `Paused: ${reason || 'see the run log'}.`;
      this.#stopped(why);
      return;
    }
    // A crash: restart from the newest checkpoint, at most three times in ten minutes.
    const now = Date.now();
    run.crashes = [...run.crashes.filter((t) => now - t < 600_000), now];
    if (run.crashes.length > 3) {
      run.state = 'failed';
      run.message =
        'The worker crashed repeatedly; see state/worker.log. Resume to try again.';
      return;
    }
    run.message =
      'The worker stopped unexpectedly; restarting from the newest checkpoint.';
    await new Promise((done) =>
      setTimeout(done, this.options.restartDelayMs ?? 5000),
    );
    if (this.active === run && !run.stop) this.#spawn();
    else this.#stopped('Stopped.');
  }
  /** Checkpoint the run at its last durable round, then mark it stopped. */
  #stopped(message: string): void {
    const run = this.active;
    if (!run) return;
    run.message = message;
    for (const name of ['stop', STOP_AT_BOUNDARY])
      rmSync(resolve(runPaths(run.dir).run, name), { force: true });
    // The run counts as stopped only once its checkpoint is written (or could not be).
    void loadRunPackages(run.dir)
      .then((packages) => {
        const paths = runPaths(run.dir);
        const rebuilt = rebuildShowcase(
          paths,
          () => undefined,
          (w) => runRegistry(w, packages),
        );
        writeCheckpoint(paths, rebuilt.state, message);
      })
      .catch((error: unknown) => {
        run.message = `${message} The stop checkpoint failed (${this.redact(error instanceof Error ? error.message : String(error))}); resume rebuilds from the newest valid checkpoint.`;
      })
      .finally(() => {
        run.state = 'stopped';
      });
  }
  /** Any error of the supervisor marks the run failed instead of ending the launcher. */
  #guard(task: Promise<void>): void {
    const run = this.active;
    void task.catch((error: unknown) => {
      if (!run) return;
      run.state = 'failed';
      run.message = this.redact(
        `The launcher could not continue the run: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }
  /** Run the developer for the waiting handoff, then hand its result to a new worker. */
  async #develop(): Promise<void> {
    const run = this.active;
    if (!run) return;
    run.state = 'developing';
    run.message = 'The developer is working on a capability.';
    const state = savedState(run.dir);
    const barrier = state.barrier;
    const attempt = barrier?.developmentAttempt;
    if (!barrier || !attempt) {
      run.state = 'failed';
      run.message = 'A development handoff without its barrier.';
      return;
    }
    const develop = barrier.reviews.filter((r) => r.decision === 'develop');
    const handoff = {
      attempt,
      tick: state.world.tick,
      scope: state.world.config.development?.scope ?? '',
      requests: barrier.requests as Record<string, unknown>,
      reviews: barrier.reviews,
    };
    const role = run.config.roles.developer;
    const limits = {
      turns: role.turns,
      validations: role.validations,
      wallMs: role.minutes * 60_000,
    };
    let outcome: Pick<
      DeveloperOutcome,
      'status' | 'package' | 'assignments' | 'review' | 'reason'
    >;
    try {
      if (!develop.length)
        outcome = {
          status: 'rejected',
          package: null,
          assignments: {},
          review: '',
          reason:
            'A technical pause with no develop review; resolved without a package.',
        };
      else if (role.mode === 'built-in') {
        const ledger = fileLedger(resolve(run.dir, 'ledger.jsonl'));
        const budget = run.config.budget.developer;
        outcome = await runBuiltInDeveloper({
          runDir: run.dir,
          handoff,
          world: state.world,
          limits,
          redact: (t) => this.redact(t),
          model: roleModel({
            role: 'developer',
            config: role.provider,
            ledger,
            redact: (t) => this.redact(t),
            beforeCall: (r) => {
              if (callsByRole(ledger.entries()).developer >= budget)
                throw new BudgetExhausted(r);
            },
            transport: this.#transport('developer', role.provider),
          }),
        });
      } else
        outcome = await runCliDeveloper({
          cli: role.cli,
          ...(role.model ? { model: role.model } : {}),
          runDir: run.dir,
          handoff,
          world: state.world,
          limits,
          redact: (t) => this.redact(t),
        });
    } catch (error) {
      outcome = {
        status: 'rejected',
        package: null,
        assignments: {},
        review: '',
        reason: this.redact(
          `The developer failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      };
    }
    const declaration: LauncherDeclaration = {
      attempt,
      status: outcome.status,
      package: outcome.package,
      assignments: outcome.assignments,
      review: outcome.review,
      reason: outcome.reason,
    };
    const path = this.#declarationPath(run.dir, attempt);
    mkdirSync(resolve(path, '..'), { recursive: true });
    writeFileSync(
      path,
      this.redact(JSON.stringify(declaration, null, 1)) + '\n',
    );
    if (this.active !== run) return;
    if (run.stop) {
      this.#stopped('Stopped after the development handoff.');
      return;
    }
    this.#spawn(path);
  }

  /** The run's numbers for the page. */
  status(id: string) {
    const dir = this.#runDir(id);
    const config = readConfig(dir);
    const paths = runPaths(dir);
    const entries = fileLedger(resolve(dir, 'ledger.jsonl')).entries();
    const live = existsSync(resolve(paths.run, 'live.json'))
      ? statSync(resolve(paths.run, 'live.json'))
      : null;
    const state = continuousRead<{
      phase: string;
      reason: string | null;
      world: { tick: number };
      windowTarget: number;
      barrier: {
        developmentAttempt: string | null;
        reviews: { actor: string; decision: string; reason: string }[];
        requests: Record<string, { args?: unknown }>;
      } | null;
    }>(resolve(paths.archive, 'execution.json'));
    const results = existsSync(resolve(dir, 'development'))
      ? readdirSync(resolve(dir, 'development'))
          .map((a) => resolve(dir, 'development', a, 'result.json'))
          .filter((p) => existsSync(p))
          .map((p) => readJson<DeveloperOutcome>(p))
      : [];
    const reviews = existsSync(resolve(paths.run, 'reviews.jsonl'))
      ? readFileSync(resolve(paths.run, 'reviews.jsonl'), 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l) as ReviewLine)
      : [];
    const handoffs = handoffOutcomes(dir);
    const requests: {
      tick: number;
      actor: string;
      name: string;
      ability: string | null;
      status: string;
    }[] = reviews.map((r) => ({
      tick: r.tick,
      actor: r.actor,
      name: typeof r.request?.name === 'string' ? r.request.name : '',
      ability: r.ability,
      status: reviewStatus(r, handoffs),
    }));
    if (state.phase === 'development' && state.barrier)
      for (const r of state.barrier.reviews.filter(
        (x) => x.decision === 'develop',
      ))
        requests.push({
          tick: state.world.tick,
          actor: r.actor,
          name: requestName(state.barrier.requests[r.actor]?.args),
          ability: null,
          status: 'developing',
        });
    const active = this.active?.id === id ? this.active : null;
    return {
      id,
      state:
        active?.state ??
        (state.phase === 'window-complete' ? 'complete' : 'stopped'),
      message: active?.message ?? '',
      tick: state.world.tick,
      rounds: config.rounds,
      phase: state.phase,
      reason: state.reason,
      updated: live?.mtimeMs ?? null,
      calls: callsByRole(entries),
      budget: config.budget,
      outcomes: outputCounts(entries),
      developer: {
        handoffs: results.length,
        registered: results.filter((r) => r.status === 'registered').length,
        rate: results.length
          ? results.filter((r) => r.status === 'registered').length /
            results.length
          : null,
        last: results.at(-1)?.reason ?? null,
      },
      requests,
      // The saved settings (never a key), so that the page shows what the run uses.
      config,
      models: {
        decision: config.roles.decision,
        world: config.roles.world,
        developer: config.roles.developer,
      },
    };
  }
  /** The newest live snapshot; before the worker's first one, the run's initial world. */
  live(id: string): string {
    const paths = runPaths(this.#runDir(id));
    const path = resolve(paths.run, 'live.json');
    if (existsSync(path)) return readFileSync(path, 'utf8');
    const initial = resolve(paths.archive, 'initial.json');
    return JSON.stringify({
      world: existsSync(initial) ? continuousRead<V7World>(initial) : null,
      words: [],
    });
  }
  /** Build the replay of the archive so far for the observatory. */
  async openReplay(id: string): Promise<string> {
    const dir = this.#runDir(id);
    const paths = runPaths(dir);
    const state = savedState(dir);
    const initial = continuousRead<V7World>(
      resolve(paths.archive, 'initial.json'),
    );
    await loadRunPackages(dir);
    buildContinuousReplay(dir, ARCHIVE_ID, initial, state);
    return `/view/${id}/observatory.html?experiment=${ARCHIVE_ID}`;
  }
  catalogue(id: string): string {
    const dir = this.#runDir(id);
    const state = savedState(dir);
    const config = readConfig(dir);
    return JSON.stringify({
      version: 1,
      experiments: [
        {
          id: ARCHIVE_ID,
          objective: `Local run ${id}: ${String(config.people.length)} people, ${String(config.rounds)} rounds, ${config.layout.kind} layout.`,
          steps: state.world.tick,
          schedule: 'continuous-v1',
          totalActions: state.world.tick * state.world.actors.length,
          createdAt: statSync(
            resolve(dir, 'config.json'),
          ).birthtime.toISOString(),
        },
      ],
    });
  }
  /** Keys of this launcher and its key variables, then session strings: every log view, file
   * and download passes this. */
  redactAll(text: string): string {
    return redactSessionStrings(this.redact(text));
  }
  /** The log view of a run from its saved files; rounds after `after` only. */
  logs(id: string, after = 0): string {
    const going =
      this.active?.id === id &&
      ['running', 'developing', 'stopping'].includes(this.active.state);
    return this.redactAll(
      JSON.stringify(runLogs(id, this.#runDir(id), after, going)),
    );
  }
  /** One call's request and reply. */
  call(id: string, index: number): string {
    return this.redactAll(JSON.stringify(callDetail(this.#runDir(id), index)));
  }
  /** The world at the end of a round, for the map. */
  roundWorld(id: string, round: number): string {
    return this.redactAll(
      JSON.stringify({ world: roundWorld(this.#runDir(id), round) }),
    );
  }
  /** One file of the run, redacted. */
  file(id: string, path: string): { name: string; body: Buffer } {
    const found = runFile(this.#runDir(id), path);
    return {
      name: found.name,
      body: redactFile(found.body, (t) => this.redactAll(t)),
    };
  }
  /** The run folder as a zip, every file redacted. */
  zip(id: string): Buffer {
    return runZip(id, this.#runDir(id), (t) => this.redactAll(t));
  }
  /** Sign in with the existing flow; the page only learns whether a session exists. */
  login(): void {
    spawn('pnpm', ['experiment:login'], {
      cwd: this.root,
      stdio: 'inherit',
      env: process.env,
    });
  }
}

/** The name a request gives, if it has one. */
function requestName(args: unknown): string {
  return typeof args === 'object' &&
    args !== null &&
    'name' in args &&
    typeof args.name === 'string'
    ? args.name
    : '';
}
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};
function send(
  response: ServerResponse,
  status: number,
  body: string | Buffer,
  type = 'application/json; charset=utf-8',
) {
  response.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}
/** A file to save, never shown inline. */
function download(response: ServerResponse, name: string, body: Buffer) {
  response.writeHead(200, {
    'content-type': name.endsWith('.zip')
      ? 'application/zip'
      : 'application/octet-stream',
    'content-disposition': `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}
function file(response: ServerResponse, base: string, path: string): void {
  const target = normalize(resolve(base, `.${path}`));
  if (
    !target.startsWith(base + sep) ||
    !existsSync(target) ||
    !statSync(target).isFile()
  ) {
    send(response, 404, '{"error":"Not found."}');
    return;
  }
  send(
    response,
    200,
    readFileSync(target),
    TYPES[extname(target)] ?? 'application/octet-stream',
  );
}
async function body(request: IncomingMessage): Promise<unknown> {
  let text = '';
  for await (const chunk of request) {
    text += String(chunk);
    if (text.length > 1_000_000) throw new Error('Request too large.');
  }
  return text ? (JSON.parse(text) as unknown) : {};
}

/** Serve the launcher on 127.0.0.1. */
export async function startLauncherServer(
  options: LauncherOptions & { port?: number },
) {
  const launcher = new Launcher(options);
  const page = resolve(options.root, 'apps/viewer/dist-world');
  const viewer = resolve(options.root, 'apps/viewer/dist');
  let port = 0;
  const server = createServer((request, response) => {
    void (async () => {
      try {
        // Only this machine, by name: a page on another site cannot reach the API.
        const host = request.headers.host ?? '';
        if (
          host !== `127.0.0.1:${String(port)}` &&
          host !== `localhost:${String(port)}`
        ) {
          send(response, 403, '{"error":"Wrong host."}');
          return;
        }
        const url = new URL(request.url ?? '/', `http://${host}`);
        const path = url.pathname;
        if (request.method === 'POST') {
          if (request.headers['x-launcher'] !== '1') {
            send(response, 403, '{"error":"Missing launcher header."}');
            return;
          }
          const input = (await body(request)) as Record<string, unknown>;
          const role = input.role as RoleId;
          if (path === '/api/key') {
            if (!ROLES.includes(role)) throw new Error('Unknown role.');
            launcher.setKey(
              role,
              typeof input.key === 'string' ? input.key : '',
            );
            send(
              response,
              200,
              JSON.stringify({ ok: true, has: launcher.ring.has(role) }),
            );
          } else if (path === '/api/test') {
            if (!ROLES.includes(role)) throw new Error('Unknown role.');
            send(
              response,
              200,
              JSON.stringify(await launcher.test(role, input.config)),
            );
          } else if (path === '/api/login') {
            launcher.login();
            send(response, 200, '{"ok":true}');
          } else if (path === '/api/start') {
            send(
              response,
              200,
              JSON.stringify({ id: launcher.start(input.config) }),
            );
          } else if (path === '/api/stop') {
            launcher.stop();
            send(response, 200, '{"ok":true}');
          } else if (path === '/api/resume') {
            launcher.resume(String(input.id));
            send(response, 200, '{"ok":true}');
          } else if (path === '/api/open') {
            send(
              response,
              200,
              JSON.stringify({
                url: await launcher.openReplay(String(input.id)),
              }),
            );
          } else send(response, 404, '{"error":"Not found."}');
          return;
        }
        if (path === '/' || path === '/index.html') {
          file(response, page, '/world.html');
          return;
        }
        if (path.startsWith('/launcher/')) {
          file(response, page, path.slice('/launcher'.length));
          return;
        }
        if (path === '/api/session') {
          send(response, 200, JSON.stringify(launcher.session()));
          return;
        }
        if (path === '/api/presets') {
          send(response, 200, JSON.stringify(launcher.presets()));
          return;
        }
        const run = /^\/api\/runs\/([0-9TZ-]+)\/(status|live)$/.exec(path);
        if (run?.[1] && run[2] === 'status') {
          send(response, 200, JSON.stringify(launcher.status(run[1])));
          return;
        }
        if (run?.[1] && run[2] === 'live') {
          send(response, 200, launcher.live(run[1]));
          return;
        }
        // The log view, read from the run's files.
        const logs = /^\/api\/runs\/([0-9TZ-]+)\/(logs|zip)$/.exec(path);
        if (logs?.[1] && logs[2] === 'logs') {
          const after = Number(url.searchParams.get('after') ?? 0);
          send(
            response,
            200,
            launcher.logs(logs[1], Number.isSafeInteger(after) ? after : 0),
          );
          return;
        }
        if (logs?.[1] && logs[2] === 'zip') {
          download(response, `${logs[1]}.zip`, launcher.zip(logs[1]));
          return;
        }
        const call = /^\/api\/runs\/([0-9TZ-]+)\/calls\/(\d+)$/.exec(path);
        if (call?.[1] && call[2]) {
          send(response, 200, launcher.call(call[1], Number(call[2])));
          return;
        }
        const round = /^\/api\/runs\/([0-9TZ-]+)\/rounds\/(\d+)$/.exec(path);
        if (round?.[1] && round[2]) {
          send(response, 200, launcher.roundWorld(round[1], Number(round[2])));
          return;
        }
        const one = /^\/api\/runs\/([0-9TZ-]+)\/files\/(.+)$/.exec(path);
        if (one?.[1] && one[2]) {
          const found = launcher.file(one[1], decodeURIComponent(one[2]));
          download(response, found.name, found.body);
          return;
        }
        const view = /^\/view\/([0-9TZ-]+)(\/.*)$/.exec(path);
        if (view?.[1] && view[2]) {
          const id = view[1],
            rest = view[2];
          const runDir = resolve(options.root, 'runs', id);
          if (!runList(options.root).includes(id)) {
            send(response, 404, '{"error":"Unknown run."}');
            return;
          }
          if (rest === '/experiments/index.json') {
            send(response, 200, launcher.catalogue(id));
            return;
          }
          if (rest.startsWith(`/experiments/${ARCHIVE_ID}/`)) {
            file(
              response,
              runPaths(runDir).archive,
              rest.slice(`/experiments/${ARCHIVE_ID}`.length),
            );
            return;
          }
          file(response, viewer, rest);
          return;
        }
        if (path.startsWith('/assets/')) {
          file(response, viewer, path);
          return;
        }
        send(response, 404, '{"error":"Not found."}');
      } catch (error) {
        send(
          response,
          400,
          JSON.stringify({
            error: launcher.redact(
              error instanceof Error ? error.message : String(error),
            ),
          }),
        );
      }
    })();
  });
  await new Promise<void>((done) =>
    server.listen(options.port ?? 0, '127.0.0.1', done),
  );
  port = (server.address() as AddressInfo).port;
  return {
    launcher,
    url: `http://127.0.0.1:${String(port)}/`,
    close: () =>
      new Promise<void>((done) => {
        launcher.active?.worker?.kill('SIGTERM');
        server.close(() => {
          done();
        });
      }),
  };
}

/** Build the page (and, when missing, the observatory) before serving. */
export function buildPages(root: string): void {
  const run = (args: string[]) => {
    const result = spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed.`);
  };
  run([
    '--filter',
    '@self-evolving-world/viewer',
    'exec',
    'vite',
    'build',
    '--config',
    'vite.world.config.ts',
    '--logLevel',
    'warn',
  ]);
  if (!existsSync(resolve(root, 'apps/viewer/dist/observatory.html')))
    run(['build']);
}
