import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ART_PIXELS,
  blockSize,
  parseCinema,
  snapScale,
  subtitleScreens,
  talkHolds,
  talkMinimum,
} from '../apps/viewer/src/continuous-cinema-data.js';
import {
  archiveRounds,
  decisionCalls,
  growthEntries,
} from './presentation-assets.js';
import { CINEMA_SOURCE, resolveCinema } from './presentation-cinema.js';
import type { CinemaRun } from './presentation-cinema.js';

const root = process.cwd();
const json = (path: string): unknown =>
  JSON.parse(readFileSync(resolve(root, path), 'utf8')) as unknown;
const runs = new Map<string, CinemaRun>();
function run(id: string): CinemaRun {
  const cached = runs.get(id);
  if (cached) return cached;
  const directory = resolve(root, 'experiment', id);
  const rounds = archiveRounds(directory);
  const calls = decisionCalls(json(`experiment/${id}/execution.json`));
  const value = {
    directory,
    ...rounds,
    calls,
    growth: growthEntries(directory, rounds, calls),
  };
  runs.set(id, value);
  return value;
}
const published = (ids: string[]) => new Map(ids.map((id) => [id, run(id)]));
const authored = json(CINEMA_SOURCE);
const ALL = ['ex16', 'ex22', 'ex23', 'ex24', 'ex25'];

describe('cinema shots', () => {
  it('resolves every authored beat to archived words, calls and records', () => {
    const data = parseCinema(resolveCinema(authored, published(ALL)));
    expect(data.shots.map((s) => s.id)).toEqual([
      'one-sentence-apart',
      'the-tale-reaches-a-newcomer',
      'the-world-grows-a-rope',
      'quiet-camp',
      'a-name-spreads',
    ]);
    const [apart, tale, rope, camp, name] = data.shots;
    // Moss's lantern tale: words, listeners and call as recorded.
    const moss = apart?.beats[1];
    expect(moss).toMatchObject({
      kind: 'speech',
      pane: 1,
      round: 70,
      speaker: 'moss',
      listeners: ['sol', 'kai'],
    });
    expect(moss?.text).toMatch(
      /^Sol, I'd enjoy quiet company\. A tiny invented story/,
    );
    expect(moss?.sources.map((s) => s.id)).toEqual([
      'event-70-moss-784',
      'ordinary-129',
    ]);
    // The goal card shows both sentences and the recorded context difference.
    const goals = apart?.beats.find((b) => b.kind === 'goals')?.goals ?? [];
    expect(goals.map((g) => g.goal)).toEqual([
      'Maintain health and tolerable risk, understand unknowns through evidence, develop reusable abilities and improve personal and shared living. Choose your own questions, projects and activities; none is required.',
      'Keep yourself healthy and safe; that is required. Beyond that, how you live, what you do and what you care about is up to you.',
    ]);
    expect(goals.map((g) => g.fields)).toEqual([
      [],
      [
        ['longContext.goal', 'open'],
        ['longContext.leaning', 'belonging'],
      ],
    ]);
    // Moss's private view of Bram, from replay memory, with the call that wrote it.
    expect(tale?.beats.find((b) => b.kind === 'view')).toMatchObject({
      speaker: 'moss',
      subject: 'bram',
      round: 196,
      text: 'A neighbor whose imagined bench beside the lantern feels welcoming to me. I enjoy the idea that we can simply sit together.',
    });
    expect(
      tale?.beats.find((b) => b.kind === 'view')?.sources.map((s) => s.id),
    ).toEqual(['memory.moss.views.bram', 'ordinary-167']);
    // World growth: request, decision and the registered capability.
    const growth = rope?.beats.filter(
      (b) =>
        b.kind === 'request' ||
        b.heading === 'World Agent' ||
        b.heading === 'New capability',
    );
    expect(
      growth?.map((b) => [b.round, b.text.slice(0, 40), b.fields[0]?.[1]]),
    ).toEqual([
      [221, 'Provide a learnable manual skill for tes', 'hand-twist-cordage'],
      [221, 'Develop a general hand-twist-fiber-cord ', 'develop'],
      [222, 'hand-twist-fiber-cord@1', 'develop'],
      [234, 'Provide a learnable bare-hand method to ', 'hand-tie-cord-knot'],
      [235, 'hand-tie-cord-knot@1', 'develop'],
    ]);
    expect(rope?.beats.find((b) => b.heading === 'World Agent')?.excerpt).toBe(
      true,
    );
    // The jump to round 400 cuts; the shot prefetches only the rounds it shows.
    expect(rope?.beats.find((b) => b.round === 400)?.cut).toBe(true);
    expect(rope?.rounds).toEqual([
      ...Array.from({ length: 15 }, (_, i) => 221 + i),
      400,
    ]);
    // A world record names the person it reaches but has no call of theirs.
    const season = rope?.beats.find((b) => b.heading === 'Round 400');
    expect(season?.speaker).toBeNull();
    expect(season?.sources.map((s) => s.kind)).toEqual(['event']);
    // An invitation carries its meeting round; attendance lists who was present.
    expect(camp?.beats.find((b) => b.heading === 'Invitation')?.fields).toEqual(
      [['Meet at round', '60']],
    );
    expect(
      camp?.beats.find((b) => b.heading === 'Attendance')?.listeners,
    ).toEqual(['ivo', 'moss', 'sol']);
    expect(name?.beats.map((b) => b.kind)).toEqual([
      'open',
      'card',
      'speech',
      'source',
    ]);
    // Every shot ends with its sources.
    for (const shot of data.shots)
      expect(shot.beats.at(-1)?.kind).toBe('source');
  });

  it('leaves out shots whose runs are not published', () => {
    const data = resolveCinema(authored, published(['ex16', 'ex22']));
    expect(data.shots.map((s) => s.id)).toEqual([
      'the-world-grows-a-rope',
      'quiet-camp',
      'a-name-spreads',
    ]);
  });

  it('fails on an unknown event, words that were not spoken and a missing view', () => {
    const shot = (beat: Record<string, unknown>) => ({
      version: 1,
      shots: [
        {
          id: 'x',
          title: 'X',
          summary: '',
          panes: [{ run: 'ex22', label: '' }],
          beats: [beat],
        },
      ],
    });
    const runs = published(['ex22']);
    expect(() =>
      resolveCinema(shot({ speech: 'event-9-sol-999' }), runs),
    ).toThrow('event-9-sol-999 is not a recorded success');
    expect(() =>
      resolveCinema(shot({ speech: 'event-9-sol-102' }), runs),
    ).toThrow('event-9-sol-102 is not spoken words');
    expect(() =>
      resolveCinema(shot({ view: 'sol', subject: 'nobody', round: 9 }), runs),
    ).toThrow('sol has no view of nobody at 9');
  });
});

describe('subtitle screens', () => {
  const lantern =
    "Moss, I like quiet company and small names for places. An invented ending: the lantern slept while its friends watched the dawn; afterward, it shone simply because it loved the colors. I'm staying near Westward Lanterns for food and rest.";
  it('keeps every word and respects the limit', () => {
    for (const limit of [60, 108, 128]) {
      const screens = subtitleScreens(lantern, limit);
      expect(screens.join(' ')).toBe(lantern);
      for (const s of screens) expect(s.length).toBeLessThanOrEqual(limit);
    }
  });
  it('splits a long sentence evenly, at a clause where one is near', () => {
    const request =
      'Provide a learnable manual skill for testing a small owned fiber sample and attempting to twist suitable fibers into a short cord, with direct inspection and bounded load trials of the actual product.';
    const screens = subtitleScreens(request, 116);
    expect(screens).toHaveLength(2);
    const [a = '', b = ''] = screens;
    expect(
      Math.min(a.length, b.length) / Math.max(a.length, b.length),
    ).toBeGreaterThan(0.7);
    // The cut falls before a connecting word, not after it.
    expect(b.startsWith('into a short cord,')).toBe(true);
    expect(subtitleScreens('Short words.', 128)).toEqual(['Short words.']);
    expect(subtitleScreens('  ', 128)).toEqual([]);
  });
});

describe('talk cut', () => {
  it('keeps the turning points of shots 1–3 and quotes whole sentences', () => {
    const data = parseCinema(resolveCinema(authored, published(ALL)));
    const talks = data.shots.map((s) => s.talk);
    expect(talks.map((t) => t?.seconds ?? null)).toEqual([
      45,
      45,
      70,
      null,
      null,
    ]);
    const [apart, tale, rope] = talks;
    expect(apart?.beats.map((b) => [b.kind, b.speaker, b.excerpt])).toEqual([
      ['open', null, false],
      ['speech', 'moss', true],
      ['speech', 'kai', true],
      ['speech', 'sol', true],
      ['goals', null, false],
    ]);
    // Each excerpt is whole consecutive sentences of the recorded words.
    for (const [b, id] of [
      [apart?.beats[1], 'event-70-moss-784'],
      [apart?.beats[2], 'event-73-kai-808'],
      [apart?.beats[3], 'event-75-sol-827'],
    ] as const) {
      const words = run('ex24')
        .events.get(b?.round ?? 0)
        ?.find((e) => e.id === id)?.data.text;
      expect(String(words).split(/(?<=[.!?]) /)).toContain(b?.text);
    }
    // Both sides spoke equally often in these rounds; only the open-goal side is quoted.
    expect(apart?.spoken).toEqual([4, 4]);
    // Bram is among the listeners, then tells; Moss's view is private.
    expect(tale?.beats.map((b) => [b.kind, b.speaker, b.excerpt])).toEqual([
      ['open', null, false],
      ['speech', 'lin', false],
      ['speech', 'bram', false],
      ['view', 'moss', false],
    ]);
    expect(tale?.beats[1]?.listeners).toContain('bram');
    expect(rope?.beats.map((b) => [b.kind, b.round, b.heading, b.cut])).toEqual(
      [
        ['open', 221, 'The world grows a rope', false],
        ['request', 221, 'Request to the World Agent', false],
        ['card', 222, 'New capability', false],
        ['card', 229, 'Cord released', false],
        ['card', 240, 'Knot tied', false],
        ['card', 400, 'Lashing trial', true],
      ],
    );
    expect(rope?.rounds.at(-1)).toBe(400);
    expect(rope?.rounds).not.toContain(300);
  });

  it('never holds a screen below its reading time and shares the rest by length', () => {
    const lengths = [40, 100, 60];
    const tight = talkHolds(lengths, 5, 10);
    expect(tight).toEqual(lengths.map(talkMinimum));
    const roomy = talkHolds(lengths, 5, 25);
    expect(roomy.reduce((a, b) => a + b, 0) + 5).toBeCloseTo(25, 6);
    roomy.forEach((h, i) => {
      expect(h).toBeGreaterThanOrEqual(talkMinimum(lengths[i] ?? 0));
    });
    // A long target does not stretch a short text without end.
    expect(talkHolds([22], 0, 60)).toEqual([4]);
  });
});

describe('pixel grid', () => {
  it('settles on whole device pixels per art pixel', () => {
    for (const dpr of [1, 1.25, 1.5, 2])
      for (let scale = 40; scale < 400; scale += 7) {
        const blocks = (snapScale(scale, dpr) * dpr) / ART_PIXELS;
        expect(Math.abs(blocks - Math.round(blocks))).toBeLessThan(1e-9);
        expect(Math.round(blocks)).toBe(blockSize(scale, dpr));
      }
    // 330 is nearest to four pixels; the limit leaves three.
    expect(snapScale(330, 1)).toBe(4 * ART_PIXELS);
    expect(snapScale(330, 1, 300)).toBe(3 * ART_PIXELS);
    expect(snapScale(10, 1)).toBe(ART_PIXELS);
  });
});
