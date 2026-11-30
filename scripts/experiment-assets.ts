import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  experimentIds,
  jsonObject,
  checkExperimentIntegrity,
  readExperimentJson,
} from './experiments.js';
import { presentationAssets } from './presentation-assets.js';

/** Publish validated data, never application source or private model output. */
export function experimentAssets(root: string): Map<string, string> {
  const assets = new Map<string, string>();
  const entries = [];
  const continuous: { id: string; directory: string }[] = [];
  for (const id of experimentIds(root)) {
    const manifest = jsonObject(
      readExperimentJson(resolve(root, 'experiment', id, 'manifest.json')),
    );
    // Capture/resume builds must remain possible before a run is complete.
    if (manifest.status === 'running' || manifest.status === 'failed') continue;
    const record = checkExperimentIntegrity(root, id);
    const story = resolve(root, 'docs/presentation', id, 'story.json');
    if (existsSync(story))
      assets.set(`presentation/${id}/story.json`, readFileSync(story, 'utf8'));
    entries.push({ ...record.config, createdAt: record.manifest.createdAt });
    if (manifest.version === 7)
      continuous.push({ id, directory: record.directory });
    const exposed =
      manifest.version === 7
        ? [
            'replay.json',
            'overview.svg',
            ...(
              readExperimentJson(resolve(record.directory, 'replay.json')) as {
                segments: { path: string }[];
              }
            ).segments.map((p) => p.path),
          ]
        : ['replay.json', 'overview.svg'];
    for (const file of exposed) {
      assets.set(
        `experiments/${id}/${file}`,
        readFileSync(resolve(record.directory, file), 'utf8'),
      );
    }
  }
  for (const [path, source] of presentationAssets(root, continuous))
    assets.set(path, source);
  assets.set(
    'experiments/index.json',
    JSON.stringify({ version: 1, experiments: entries }),
  );
  return assets;
}
