import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { V7World } from '@self-evolving-world/world-core';
import type { V7Execution } from '../apps/simulator/src/continuous-run.js';
import { rejectionReviewStop } from './continuous-repair.js';
import {
  buildContinuousReplay,
  continuousArchivePaths,
  continuousAtomic,
  continuousRead,
  reconstructContinuousSegment,
} from './continuous-store.js';
import type { V7ReplaySegment } from './continuous-store.js';
import {
  continuousChart,
  continuousReport,
  measureContinuous,
} from './continuous-analysis.js';

/** Seal a paused or completed observation window: replay index, results, report, chart, the
 * manifest's file list and the browser capture. No model is called. */
export function finishContinuousWindow(
  root: string,
  id: string,
  state: V7Execution,
): void {
  const directory = resolve(root, 'experiment', id),
    manifestPath = resolve(directory, 'manifest.json');
  const manifest = continuousRead<Record<string, unknown>>(manifestPath);
  const initial = continuousRead<V7World>(resolve(directory, 'initial.json')),
    index = buildContinuousReplay(root, id, initial, state),
    frames: V7World[] = [],
    rounds: V7ReplaySegment['rounds'] = [];
  for (const part of index.segments) {
    const segment = continuousRead<V7ReplaySegment>(
        resolve(directory, part.path),
      ),
      values = reconstructContinuousSegment(segment);
    frames.push(...(frames.length ? values.slice(1) : values));
    rounds.push(...segment.rounds);
  }
  const results = measureContinuous(state, frames, rounds);
  continuousAtomic(resolve(directory, 'results.json'), results);
  writeFileSync(
    resolve(directory, 'report.md'),
    continuousReport(id, state, results),
  );
  writeFileSync(
    resolve(directory, 'overview.svg'),
    continuousChart(state, frames),
  );
  continuousAtomic(manifestPath, {
    ...manifest,
    steps: state.world.tick,
    externalModelCalls: state.attempts.length,
    windowPhase: state.phase,
    files: [
      ...new Set([
        ...continuousArchivePaths(directory),
        'browser.json',
        'initial.png',
        'midpoint.png',
        'final.png',
        'overview.png',
      ]),
    ].sort(),
  });
  console.log(
    `${id}: ${state.phase} at round ${String(state.world.tick)}; raw evidence retained. Capturing replay screenshots.`,
  );
  const stopped = rejectionReviewStop(state);
  if (stopped !== null)
    console.log(
      `${id}: the run stops for review after ${String(stopped)} consecutive rejected ordinary outputs; repair will not resume it or issue a technical development handoff.`,
    );
  const capture = spawnSync('pnpm', ['experiment:capture', '--', id], {
    cwd: root,
    stdio: 'inherit',
  });
  if (capture.status !== 0)
    throw new Error(
      `Capture failed for ${id}; the simulation is preserved. Fix the failure and run pnpm experiment:capture -- ${id}.`,
    );
}
