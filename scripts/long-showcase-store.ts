import {
  appendFileSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { continuousHash, durableWrite } from './continuous-store.js';

/**
 * Durable files of a showcase run outside the experiment archive (all under the git-ignored
 * `validation-results/showcase/exN/`): full checkpoints with content hashes, the append-only
 * call ledger, the status file, the supervisor's control files and its log. The experiment
 * archive keeps the run's own immutable calls, round journal and source revisions.
 */
export interface ShowcasePaths {
  root: string;
  id: string;
  /** experiment/exN */
  archive: string;
  /** validation-results/continuous/exN, the round journal of every continuous run */
  journal: string;
  /** validation-results/showcase/exN */
  run: string;
}
export function showcasePaths(
  root: string,
  id: string,
  options: { archive?: string; journal?: string; run?: string } = {},
): ShowcasePaths {
  return {
    root,
    id,
    archive: options.archive ?? resolve(root, 'experiment', id),
    journal:
      options.journal ?? resolve(root, 'validation-results/continuous', id),
    run: options.run ?? resolve(root, 'validation-results/showcase', id),
  };
}
export const durableJson = (path: string, value: unknown): void => {
  durableWrite(path, JSON.stringify(value, null, 1) + '\n');
};
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- Callers name the shape of their own files.
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

/** A full checkpoint. `sha256` is the content hash of `state`, checked on load. */
export interface ShowcaseCheckpoint {
  format: 'self-evolving-world/showcase-checkpoint';
  sequence: number;
  tick: number;
  attempts: number;
  developments: number;
  phase: V7Execution['phase'];
  reason: string;
  sha256: string;
  state: V7Execution;
}
const CHECKPOINT = /^checkpoint-(\d{6})-(\d{6})\.json$/;
function checkpointFiles(paths: ShowcasePaths): string[] {
  const directory = resolve(paths.run, 'checkpoints');
  return existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => CHECKPOINT.test(name))
        .sort()
    : [];
}
/** Write the next checkpoint; the sequence number orders checkpoints, newest last. */
export function writeCheckpoint(
  paths: ShowcasePaths,
  state: V7Execution,
  reason: string,
): ShowcaseCheckpoint {
  const last = checkpointFiles(paths).at(-1),
    sequence = last ? Number(CHECKPOINT.exec(last)?.[1] ?? 0) + 1 : 1;
  const checkpoint: ShowcaseCheckpoint = {
    format: 'self-evolving-world/showcase-checkpoint',
    sequence,
    tick: state.world.tick,
    attempts: state.attempts.length,
    developments: state.developments.length,
    phase: state.phase,
    reason,
    sha256: continuousHash(state),
    state,
  };
  durableWrite(
    resolve(
      paths.run,
      'checkpoints',
      `checkpoint-${String(sequence).padStart(6, '0')}-${String(state.world.tick).padStart(6, '0')}.json`,
    ),
    JSON.stringify(checkpoint) + '\n',
    true,
  );
  return checkpoint;
}
/** The newest checkpoint whose content hash verifies. Each corrupt newer checkpoint is set
 * aside (renamed `.corrupt`), never deleted, and reported through `log`. */
export function latestCheckpoint(
  paths: ShowcasePaths,
  log: (message: string) => void,
): ShowcaseCheckpoint {
  for (const name of checkpointFiles(paths).reverse()) {
    const path = resolve(paths.run, 'checkpoints', name);
    try {
      const checkpoint = readJson<ShowcaseCheckpoint>(path);
      if (
        (checkpoint as { format?: unknown }).format !==
          'self-evolving-world/showcase-checkpoint' ||
        continuousHash(checkpoint.state) !== checkpoint.sha256 ||
        checkpoint.state.world.tick !== checkpoint.tick
      )
        throw new Error('content hash mismatch');
      return checkpoint;
    } catch (error) {
      log(
        `Checkpoint ${name} is invalid (${error instanceof Error ? error.message : 'unreadable'}); falling back to the previous one.`,
      );
      renameSync(path, `${path}.corrupt`);
    }
  }
  throw new Error('No valid showcase checkpoint.');
}

/** One line of the append-only call ledger: every model request this run dispatched, keyed by
 * run, round, actor and attempt, and its outcome. A line is written when a request is sent and
 * another when its outcome is known, so a request whose outcome was lost stays visible. */
export interface LedgerEntry {
  run: string;
  tick: number;
  actor: string;
  attempt: string;
  role: 'ordinary' | 'world';
  dispatch: number;
  event: 'sent' | 'answered' | 'failed';
  at: string;
  /** Reserved tokens of the request (charged in full while its outcome is unknown). */
  reservation: number;
  usage?: { inputTokens: number; outputTokens: number } | null;
  error?: string;
  kind?: 'overload' | 'usage-limit' | 'login';
  evidence?: string;
}
const ledgerPath = (paths: ShowcasePaths) =>
  resolve(paths.run, 'call-ledger.jsonl');
export function appendLedger(paths: ShowcasePaths, entry: LedgerEntry): void {
  const path = ledgerPath(paths);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(entry) + '\n');
  const file = openSync(path, 'r+');
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}
/** Ledger lines; a torn last line (a crash during the append) is ignored. */
export function readLedger(paths: ShowcasePaths): LedgerEntry[] {
  const path = ledgerPath(paths);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      if (!line.trim()) return [];
      try {
        return [JSON.parse(line) as LedgerEntry];
      } catch {
        return [];
      }
    });
}
/** Dispatched calls and charged tokens: measured usage when known, otherwise the reservation. */
export function ledgerTotals(entries: readonly LedgerEntry[]) {
  const sent = new Map<string, LedgerEntry>();
  const outcome = new Map<string, LedgerEntry>();
  for (const entry of entries) {
    const key = `${entry.attempt}#${String(entry.dispatch)}`;
    if (entry.event === 'sent') sent.set(key, entry);
    else outcome.set(key, entry);
  }
  let tokens = 0;
  const calls = { ordinary: 0, world: 0 };
  for (const [key, entry] of sent) {
    calls[entry.role] += 1;
    const result = outcome.get(key);
    tokens += result?.usage
      ? result.usage.inputTokens + result.usage.outputTokens
      : entry.reservation;
  }
  return {
    calls: calls.ordinary + calls.world,
    ordinary: calls.ordinary,
    world: calls.world,
    tokens,
    unresolved: [...sent.keys()].filter((key) => !outcome.has(key)).length,
    failed: [...outcome.values()].filter((e) => e.event === 'failed').length,
  };
}

/** Supervisor control files. */
export const controlPath = (
  paths: ShowcasePaths,
  name: 'stop' | 'continue' | 'supervisor.pid' | 'worker.pid',
): string => resolve(paths.run, name);
export const inboxPath = (paths: ShowcasePaths, attempt: string): string =>
  resolve(paths.run, 'develop', `${attempt}.json`);
export function logLine(paths: ShowcasePaths, message: string): void {
  const path = resolve(paths.run, 'supervisor.log');
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${new Date().toISOString()} ${message}\n`);
}
