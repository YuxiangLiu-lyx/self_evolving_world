import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  archiveEvents,
  archiveRounds,
  cultureRun,
  decisionCalls,
  goalPairs,
  growthEntries,
  labelWindow,
  presentationAssets,
  resolveBookmarks,
  STORY_THREADS,
  storyThread,
  timelineMarks,
} from './presentation-assets.js';
import {
  parseBookmarks,
  parsePresentationIndex,
  parseRunPresentation,
} from '../apps/viewer/src/observatory-presentation.js';

const root = process.cwd();
const json = (path: string): unknown =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as unknown;

it('publishes presentation files only for culture runs', () => {
  const runs = ['ex13', 'ex24'].map((id) => ({
    id,
    directory: resolve(root, 'experiment', id),
  }));
  expect(runs.map((r) => cultureRun(r.directory))).toEqual([false, true]);
  const assets = presentationAssets(root, runs);
  expect([...assets.keys()].sort()).toEqual([
    'presentation/culture/bookmarks.json',
    'presentation/culture/ex24.json',
    'presentation/culture/index.json',
    'presentation/culture/pairs.json',
    'presentation/culture/stories.json',
  ]);
  // Bookmarks of runs outside the published set are left out.
  expect(
    parseBookmarks(
      JSON.parse(assets.get('presentation/culture/bookmarks.json') ?? ''),
    ).map((b) => b.id),
  ).toEqual(['B1']);
  expect(presentationAssets(root, runs.slice(0, 1)).size).toBe(0);
  expect(
    parsePresentationIndex(
      JSON.parse(assets.get('presentation/culture/index.json') ?? ''),
    ).runs,
  ).toEqual(['ex24']);
  const raw = JSON.parse(
    assets.get('presentation/culture/ex24.json') ?? '',
  ) as Record<string, unknown>;
  // Identifiers, verified label marks and archived words only: no model input,
  // response or usage is published.
  expect(Object.keys(raw).sort()).toEqual([
    'calls',
    'growth',
    'id',
    'labels',
    'timeline',
    'version',
  ]);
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

it('chooses the widest verified label window of a run', () => {
  expect(labelWindow(root, 'ex16')?.directory).toBe('ex16-1-400');
  expect(labelWindow(root, 'ex25')).toEqual({
    directory: 'ex25-121-220',
    from: 121,
    through: 220,
  });
  expect(labelWindow(root, 'ex17')).toBeNull();
});

it('marks only verified categories, with the archived words of each event', () => {
  const window = labelWindow(root, 'ex25');
  if (!window) throw new Error('Missing ex25 labels.');
  const marks = timelineMarks(
    root,
    window,
    archiveEvents(resolve(root, 'experiment/ex25')),
  );
  // u0003 is partial: only its narrative label was confirmed, not the continuation.
  expect(
    marks.filter((m) => m.item === 'u0003').map((m) => m.category),
  ).toEqual(['narrative']);
  const bram = marks.filter((m) => m.event === 'event-190-bram-2531');
  expect(bram.map((m) => m.category)).toEqual(['narrative', 'continuation']);
  expect(bram[0]?.call).toBe('ordinary-143');
  expect(
    bram[0]?.text.startsWith('An invented sequel: beside the lantern'),
  ).toBe(true);
  // Private views have no event and never appear.
  expect(marks.some((m) => m.labels.includes('private-view'))).toBe(false);
  // Disagreed entries add nothing: every mark's label was verified.
  const verification = json(
    'docs/presentation/labels/ex25-121-220/verification.json',
  ) as { entries: { item: string; verdict: string }[] };
  const disagreed = new Set(
    verification.entries
      .filter((e) => e.verdict === 'disagree')
      .map((e) => e.item),
  );
  expect(marks.some((m) => m.item !== null && disagreed.has(m.item))).toBe(
    false,
  );
});

it('resolves every highlight quote to an archived event or call', () => {
  const runs = ['ex16', 'ex20', 'ex22', 'ex24', 'ex25', 'ex26'].map((id) => ({
    id,
    directory: resolve(root, 'experiment', id),
  }));
  const bookmarks = parseBookmarks(
    JSON.parse(
      presentationAssets(root, runs).get(
        'presentation/culture/bookmarks.json',
      ) ?? '',
    ),
  );
  expect(bookmarks.map((b) => b.id)).toEqual([
    'A1',
    'A2',
    'A3',
    'A4',
    'A5',
    'B1',
    'B2',
    'B3',
    'B4',
    'B5',
    'C1',
    'C2',
    'C3',
    'C4',
    'C5',
    'D1',
    'D2',
    'D3',
    'D4',
    'D5',
  ]);
  const a3 = bookmarks.find((b) => b.id === 'A3');
  expect(a3?.quotes).toEqual([
    {
      text: 'no additional shelter effect has been established.',
      kind: 'response',
      source: 'ordinary-517',
      tick: 383,
    },
  ]);
  const d4 = bookmarks.find((b) => b.id === 'D4');
  expect(d4?.quotes.map((q) => q.kind)).toEqual(['event', 'input']);
});

it('resolves the showcase highlights of ex27 to its archive', () => {
  const authored = json('docs/presentation/bookmarks.json') as {
    bookmarks: { experiment: string }[];
  };
  const events = archiveEvents(resolve(root, 'experiment', 'ex27'));
  const bookmarks = resolveBookmarks(
    root,
    { bookmarks: authored.bookmarks.filter((b) => b.experiment === 'ex27') },
    () => events,
  );
  expect(bookmarks.map((b) => [b.id, b.actor, b.tick])).toEqual([
    ['E1', 'sol', 15],
    ['E2', 'kai', 31],
    ['E3', 'tarn', 12],
    ['E4', 'tarn', 143],
    ['E5', 'pell', 117],
  ]);
  // Moss's private view keeps Sol's name; it is in the decision of Moss's call.
  expect(
    bookmarks.find((b) => b.id === 'E1')?.quotes.map((q) => [q.kind, q.source]),
  ).toEqual([
    ['event', 'event-15-sol-234'],
    ['event', 'event-25-kai-399'],
    ['response', 'ordinary-131'],
  ]);
});

it('pairs the original and open goal runs of each seed, leaving imported runs out', () => {
  const runs = [
    'ex16',
    'ex19',
    'ex20',
    'ex21',
    'ex22',
    'ex23',
    'ex24',
    'ex25',
  ].map((id) => ({ id, directory: resolve(root, 'experiment', id) }));
  expect(goalPairs(runs)).toEqual([
    { seed: 20261201, original: 'ex19', open: 'ex20' },
    { seed: 20261202, original: 'ex21', open: 'ex22' },
    { seed: 20261203, original: 'ex23', open: 'ex24' },
  ]);
});

it('records world growth with the request call, decision, packages, mastery and use', () => {
  const directory = resolve(root, 'experiment/ex16');
  const growth = growthEntries(
    directory,
    archiveRounds(directory),
    decisionCalls(json('experiment/ex16/execution.json')),
  );
  const twist = growth.find((g) => g.tick === 221);
  expect(twist?.world).toBe('world-312');
  expect(
    twist?.requests.map((r) => [r.actor, r.call, r.event, r.decision]),
  ).toEqual([['wren', 'ordinary-304', 'event-222-wren-2487', 'develop']]);
  expect(twist?.requests[0]?.fields[0]).toEqual(['name', 'hand-twist-cordage']);
  expect(twist?.handoffs.map((h) => [h.id, h.status, h.packages])).toEqual([
    ['development-6', 'accepted', ['hand-twist-fiber-cord@1']],
  ]);
  expect(
    twist?.abilities.map((a) => [a.id, a.learned.map((l) => l.actor)]),
  ).toEqual([['hand-twist-fiber-cord', ['wren', 'lin', 'kai']]]);
  // A technical pause has a handoff but no reviewed request.
  const pause = growth.find((g) => g.tick === 99);
  expect(pause?.requests).toEqual([]);
  expect(pause?.handoffs.map((h) => h.id)).toEqual(['development-4']);
  // A request answered by reuse has a review but no handoff.
  const ex26 = resolve(root, 'experiment/ex26');
  const reuse = growthEntries(
    ex26,
    archiveRounds(ex26),
    decisionCalls(json('experiment/ex26/execution.json')),
  ).find((g) => g.tick === 53);
  expect(reuse?.requests.map((r) => [r.decision, r.ability])).toEqual([
    ['reuse', 'probe'],
  ]);
  expect(reuse?.handoffs).toEqual([]);
});

it('joins the lantern thread across the import with verified continuations only', () => {
  const runs = ['ex18', 'ex25'].map((id) => ({
    id,
    directory: resolve(root, 'experiment', id),
  }));
  const thread = storyThread(root, STORY_THREADS[0], runs, (run) =>
    archiveRounds(resolve(root, 'experiment', run)),
  );
  const byKey = new Map(thread.segments.map((s) => [s.key, s]));
  // Moss's round-121 ending in ex25 continues Kai's round-79 tale in ex18.
  expect(byKey.get('ex25/u0001')?.continues).toBe('ex18/u0040');
  // Partial entries keep their narrative label but no unverified continuation edge.
  expect(byKey.get('ex25/u0015')?.continues).toBeNull();
  // Kai's round-184 part has no "lantern" but continues a member, so it joins.
  expect(byKey.get('ex25/u0013')?.text.toLowerCase().includes('lantern')).toBe(
    false,
  );
  expect(byKey.get('ex25/u0013')?.continues).toBe('ex25/u0010');
  expect(thread.segments.filter((s) => s.newcomer).map((s) => s.key)).toEqual([
    'ex25/u0018',
  ]);
  expect(thread.people.bram).toBe('Bram');
});
