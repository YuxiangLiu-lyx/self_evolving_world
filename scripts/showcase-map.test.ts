import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShowcaseRoundSummary } from './long-showcase-run.js';
import {
  settlementMap,
  showcaseArchive,
  showcaseTrails,
} from './showcase-map.js';
import {
  parseSettlementMap,
  settlementMapLegend,
  settlementMapSvg,
} from '../apps/viewer/src/settlement-map.js';
import { parsePresentationIndex } from '../apps/viewer/src/observatory-presentation.js';

const root = process.cwd();
const at = (x: number, y: number, alive = true) => ({
  x,
  y,
  health: alive ? 100 : 0,
  satiety: 80,
  temperature: 22,
  alive,
});
/** Lin (meadow), Wren (pair) and Tarn (cold basin) over five rounds. Tarn dies in round 2
 * and is back in round 3; Lin and Wren see each other in round 3, Wren sees Tarn in round 4. */
const ROUNDS: ShowcaseRoundSummary[] = [
  {
    tick: 0,
    people: { lin: at(14, 15), wren: at(31, 32), tarn: at(40, 5) },
    uses: {},
    sightings: [],
    words: [],
  },
  {
    tick: 1,
    people: { lin: at(15.004, 16), wren: at(30, 30), tarn: at(39, 6) },
    uses: {},
    sightings: [],
    words: [],
  },
  {
    tick: 2,
    people: { lin: at(16, 17), wren: at(28, 26), tarn: at(39, 6, false) },
    uses: {},
    sightings: [],
    words: [],
  },
  {
    tick: 3,
    people: { lin: at(18, 19), wren: at(22, 21), tarn: at(40, 5) },
    uses: {},
    sightings: [
      ['wren', 'lin'],
      ['lin', 'wren'],
    ],
    words: [],
  },
  {
    tick: 4,
    people: { lin: at(19, 19), wren: at(24, 19), tarn: at(27, 17) },
    uses: {},
    sightings: [
      ['lin', 'wren'],
      ['wren', 'tarn'],
    ],
    words: [],
  },
];

describe('settlement map', () => {
  it('builds trails of alive rounds and the first contact of each pair of groups', () => {
    // Summaries may arrive in any order.
    const { trails, contacts } = showcaseTrails([...ROUNDS].reverse());
    expect(trails.lin).toEqual([
      [0, 14, 15],
      [1, 15, 16],
      [2, 16, 17],
      [3, 18, 19],
      [4, 19, 19],
    ]);
    // Round 2, when Tarn was not alive, is left out.
    expect(trails.tarn?.map((p) => p[0])).toEqual([0, 1, 3, 4]);
    expect(contacts).toEqual([
      {
        tick: 3,
        groups: ['meadow', 'pair'],
        people: ['wren', 'lin'],
        at: { x: 20, y: 20 },
      },
      {
        tick: 4,
        groups: ['harsh', 'pair'],
        people: ['wren', 'tarn'],
        at: { x: 25.5, y: 18 },
      },
    ]);
    expect(showcaseTrails(ROUNDS.slice(0, 3)).contacts).toEqual([]);
  });

  it('recognises showcase archives from their configuration', () => {
    expect(showcaseArchive(resolve(root, 'experiment/ex27'))).toBe(true);
    expect(showcaseArchive(resolve(root, 'experiment/ex26'))).toBe(false);
    expect(showcaseArchive(resolve(root, 'experiment/ex13'))).toBe(false);
  });

  it('draws trails, starts, positions and first contacts through a round', () => {
    const map = parseSettlementMap(
      JSON.parse(
        JSON.stringify(
          settlementMap(
            resolve(root, 'experiment/ex27'),
            'ex27',
            ROUNDS,
            'replay',
          ),
        ),
      ),
    );
    expect(map.settlements.map((s) => [s.id, s.label, s.center])).toEqual([
      ['meadow', 'Meadow', { x: 14, y: 15 }],
      ['pair', 'Pair', { x: 31, y: 32 }],
      ['solitary', 'Solitary', { x: 6, y: 32 }],
      ['harsh', 'Cold basin', { x: 40, y: 5 }],
    ]);
    expect(map.cold).toEqual([{ x: 40, y: 5, radius: 7, fade: 6, cold: 10 }]);
    expect(map.arrivals.map((a) => [a.person, a.tick])).toEqual([
      ['pell', 105],
      ['nia', 180],
    ]);
    expect(map.people.find((p) => p.id === 'pell')?.group).toBe('arrival');
    expect([map.from, map.through, map.width, map.height]).toEqual([
      0, 4, 48, 36,
    ]);

    // Through round 2: no contact yet, and the legend says so.
    const early = settlementMapLegend(map, 2);
    expect(early.none).toBe('No first contact between groups through round 2');
    expect(early.contacts).toEqual([]);
    expect(early.groups.map((g) => g.label)).toEqual([
      'Meadow',
      'Pair',
      'Solitary',
      'Cold basin',
      'Arrivals',
    ]);
    const svg = settlementMapSvg(map, { through: 2, legend: true });
    expect(svg).toContain('No first contact between groups');
    expect(svg).not.toContain('data-mark="contact"');
    // Tarn is not alive at round 2: shown at the last position, not as a current one.
    expect(svg).toContain('Tarn (not alive)');

    // Through round 4: both contacts, each with a star and its round.
    const late = settlementMapLegend(map);
    expect(late.none).toBeNull();
    expect(late.contacts.map((c) => c.text)).toEqual([
      'Round 3: Meadow – Pair (Wren saw Lin)',
      'Round 4: Cold basin – Pair (Wren saw Tarn)',
    ]);
    const full = settlementMapSvg(map);
    expect(full.match(/data-mark="contact" data-round="\d+"/g)).toEqual([
      'data-mark="contact" data-round="3"',
      'data-mark="contact" data-round="4"',
    ]);
    expect(full).toContain('round 3</text>');
    expect(full).toContain('round 4</text>');
    // Three people recorded: three hollow starts and three filled positions.
    expect(full.match(/data-mark="start"/g)).toHaveLength(3);
    expect(full.match(/data-mark="now"/g)).toHaveLength(3);
    expect(full).not.toContain('(not alive)');
    // Tarn's death splits the trail: no segment joins round 1 to round 3.
    expect(full).not.toContain('39,6 40,5');
  });

  it('lists published maps in the presentation index', () => {
    expect(parsePresentationIndex({ version: 1, runs: ['ex24'] }).maps).toEqual(
      [],
    );
    expect(
      parsePresentationIndex({
        version: 1,
        runs: ['ex27'],
        maps: [{ id: 'ex27', through: 80 }],
      }).maps,
    ).toEqual([{ id: 'ex27', through: 80 }]);
  });
});
