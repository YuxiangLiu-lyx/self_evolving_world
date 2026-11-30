import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  cultureRun,
  decisionCalls,
  presentationAssets,
} from './presentation-assets.js';
import {
  parsePresentationIndex,
  parseRunPresentation,
} from '../apps/viewer/src/observatory-presentation.js';

const root = process.cwd();
const json = (path: string): unknown =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as unknown;

it('publishes call identifiers only for culture runs', () => {
  const runs = ['ex13', 'ex24'].map((id) => ({
    id,
    directory: resolve(root, 'experiment', id),
  }));
  expect(runs.map((r) => cultureRun(r.directory))).toEqual([false, true]);
  const assets = presentationAssets(runs);
  expect([...assets.keys()].sort()).toEqual([
    'presentation/culture/ex24.json',
    'presentation/culture/index.json',
  ]);
  expect(
    parsePresentationIndex(
      JSON.parse(assets.get('presentation/culture/index.json') ?? ''),
    ).runs,
  ).toEqual(['ex24']);
  const raw = JSON.parse(
    assets.get('presentation/culture/ex24.json') ?? '',
  ) as Record<string, unknown>;
  // Identifiers, actors and ticks only: no input, response or usage is published.
  expect(Object.keys(raw).sort()).toEqual(['calls', 'id', 'version']);
  const run = parseRunPresentation(raw);
  expect(run.calls.length).toBeGreaterThan(0);
  expect(run.calls.every((entry) => /^ordinary-\d+$/.test(entry[2]))).toBe(
    true,
  );
});

it('keeps the last accepted ordinary attempt of each decision', () => {
  expect(
    decisionCalls({
      attempts: [
        {
          id: 'ordinary-1',
          role: 'ordinary',
          actor: 'lin',
          tick: 0,
          status: 'accepted',
        },
        {
          id: 'ordinary-2',
          role: 'ordinary',
          actor: 'lin',
          tick: 0,
          status: 'accepted',
        },
        {
          id: 'ordinary-3',
          role: 'ordinary',
          actor: 'sol',
          tick: 0,
          status: 'rejected',
        },
        {
          id: 'world-4',
          role: 'world',
          actor: 'world',
          tick: 0,
          status: 'accepted',
        },
      ],
    }),
  ).toEqual([['lin', 0, 'ordinary-2']]);
});

it('attributes every verified label item to the same call as the labels', () => {
  // The labels cite the call whose plan produced each item; the viewer's attribution
  // through round cursors must agree for every positive item with an event.
  for (const [run, labels] of [
    ['ex24', 'ex24-1-80'],
    ['ex20', 'ex20-1-80'],
    ['ex26', 'ex26-1-162'],
  ] as const) {
    const calls = new Map(
      decisionCalls(json(`experiment/${run}/execution.json`)).map(
        ([actor, tick, id]) => [`${actor}\u0000${String(tick)}`, id],
      ),
    );
    const index = json(`experiment/${run}/replay.json`) as {
      segments: { path: string }[];
    };
    const rounds = index.segments.flatMap(
      (s) =>
        (
          json(`experiment/${run}/${s.path}`) as {
            rounds: {
              tick: number;
              tasks: Record<string, { startedAt: number }>;
            }[];
          }
        ).rounds,
    );
    const items = (
      json(`docs/presentation/labels/${labels}/positives.json`) as {
        items: {
          tick: number;
          person: string;
          call: string | null;
          event: string | null;
        }[];
      }
    ).items.filter((i) => i.event);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      const cursor = rounds.find((r) => r.tick === item.tick)?.tasks[
        item.person
      ];
      expect(
        cursor
          ? (calls.get(`${item.person}\u0000${String(cursor.startedAt)}`) ??
              null)
          : null,
      ).toBe(item.call);
    }
  }
});
