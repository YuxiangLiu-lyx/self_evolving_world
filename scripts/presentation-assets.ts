import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PRESENTATION_INDEX,
  PRESENTATION_VERSION,
  presentationPath,
} from '../apps/viewer/src/observatory-presentation.js';
import type {
  PresentationIndex,
  RunPresentation,
} from '../apps/viewer/src/observatory-presentation.js';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const read = (path: string): Record<string, unknown> =>
  object(JSON.parse(readFileSync(path, 'utf8')) as unknown);

/** Whether an archive is a culture run: its configuration enables the culture scenario. */
export function cultureRun(directory: string): boolean {
  const config = read(resolve(directory, 'configuration.json'));
  return !!object(config.longDevelopment).culture;
}

/**
 * The accepted ordinary call of every decision, as `[actor, tick, id]`. A query batch
 * precedes its plan at the same tick, so the last accepted attempt wins, exactly as the
 * culture labels attribute calls (`scripts/culture-metrics.ts`, `cultureInput`).
 */
export function decisionCalls(execution: unknown): RunPresentation['calls'] {
  const attempts = object(execution).attempts;
  if (!Array.isArray(attempts)) throw new Error('Execution has no attempts.');
  const accepted = new Map<string, [string, number, string]>();
  for (const value of attempts) {
    const a = object(value);
    if (
      a.role !== 'ordinary' ||
      a.status !== 'accepted' ||
      typeof a.actor !== 'string' ||
      typeof a.id !== 'string' ||
      !Number.isSafeInteger(a.tick)
    )
      continue;
    const tick = a.tick as number;
    accepted.set(`${a.actor}\u0000${String(tick)}`, [a.actor, tick, a.id]);
  }
  return [...accepted.values()].sort(
    (x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0),
  );
}

export function runPresentation(
  id: string,
  directory: string,
): RunPresentation {
  return {
    version: PRESENTATION_VERSION,
    id,
    calls: decisionCalls(read(resolve(directory, 'execution.json'))),
  };
}

/**
 * Presentation files for the published culture runs. `runs` lists the archives that
 * passed the publication integrity check; nothing here changes an archive. An archive
 * without culture runs publishes nothing.
 */
export function presentationAssets(
  runs: readonly { id: string; directory: string }[],
): Map<string, string> {
  const assets = new Map<string, string>();
  const published: string[] = [];
  for (const run of runs) {
    if (!cultureRun(run.directory)) continue;
    published.push(run.id);
    assets.set(
      presentationPath(run.id),
      JSON.stringify(runPresentation(run.id, run.directory)),
    );
  }
  if (!published.length) return assets;
  const index: PresentationIndex = {
    version: PRESENTATION_VERSION,
    runs: published,
  };
  assets.set(PRESENTATION_INDEX, JSON.stringify(index));
  return assets;
}
