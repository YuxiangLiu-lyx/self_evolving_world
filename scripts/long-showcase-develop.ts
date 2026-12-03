import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { submitContinuousDevelopment } from './continuous-files.js';
import {
  continuousHistory,
  captureContinuousBaseline,
} from './continuous-source.js';
import {
  continuousAtomic,
  continuousHash,
  continuousRead,
  readContinuousExecution,
} from './continuous-store.js';
import { durableJson } from './long-showcase-store.js';
import type { ShowcasePaths } from './long-showcase-store.js';

/**
 * Development handoffs of a showcase run. The handoff brief is written when the barrier is
 * issued, so any later session can implement it. Accepting a declaration first rolls back a
 * source revision that a crashed acceptance left without its state (a half-registered
 * package), then validates and registers it again.
 */
export function issueShowcaseHandoff(
  paths: ShowcasePaths,
  state: V7Execution,
): void {
  const attempt = state.barrier?.developmentAttempt;
  if (!state.barrier || !attempt) return;
  // The baseline must be taken before any source changes, as `continue` does.
  captureContinuousBaseline(paths.root, paths.id, state);
  durableJson(resolve(paths.run, 'handoff.json'), {
    attempt,
    tick: state.world.tick,
    scope: state.world.config.development?.scope ?? null,
    requests: state.barrier.requests,
    reviews: state.barrier.reviews,
    technicalReason: state.barrier.technicalReason ?? null,
    declaration: resolve(paths.run, 'develop', `${attempt}.json`),
    instructions:
      'Implement each develop review as a simplified real mechanism in the run scope when its specification is coherent, run the full unit suite, then write the declaration (packages, paths, assignments, review, developer) to the declaration path. The supervisor submits it.',
  });
}

/** Undo a source revision recorded after this barrier's baseline but before its state. */
export function rollbackOrphanRevision(
  paths: ShowcasePaths,
  state: V7Execution,
): string[] {
  if (!state.barrier) return [];
  const baselinePath = resolve(
    paths.journal,
    `${state.barrier.id}-baseline.json`,
  );
  if (!existsSync(baselinePath)) return [];
  const baseline = continuousRead<{ history: string }>(baselinePath);
  const history = continuousHistory(paths.root, paths.id);
  const moved: string[] = [];
  const aside = (file: string) => {
    const from = resolve(paths.archive, 'sources', file);
    if (!existsSync(from)) return;
    const to = resolve(paths.run, 'orphans', `${String(Date.now())}-${file}`);
    mkdirSync(resolve(to, '..'), { recursive: true });
    renameSync(from, to);
    moved.push(file);
  };
  let kept = history;
  if (continuousHash(history) !== baseline.history) {
    if (continuousHash(history.slice(0, -1)) !== baseline.history)
      throw new Error(
        'The source history differs from the handoff baseline by more than one revision.',
      );
    const orphan = history.at(-1);
    kept = history.slice(0, -1);
    continuousAtomic(resolve(paths.archive, 'source-history.json'), kept);
    if (orphan) aside(`revision-${String(orphan.id)}.json`);
  }
  // A snapshot written before its history entry.
  aside(`revision-${String(kept.length + 1)}.json`);
  return moved;
}

/** Validate and register the declared development, returning the resolved state. */
export function acceptShowcaseDevelopment(
  paths: ShowcasePaths,
  state: V7Execution,
  declaration: unknown,
): V7Execution {
  rollbackOrphanRevision(paths, state);
  submitContinuousDevelopment(paths.root, paths.id, declaration);
  return readContinuousExecution(paths.root, paths.id);
}
