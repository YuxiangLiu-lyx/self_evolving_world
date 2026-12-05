import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { statsCard } from '../apps/viewer/src/continuous-cinema-data.js';
import type { GrowthEntry } from '../apps/viewer/src/observatory-presentation.js';
import {
  actorRoundCost,
  archiveFacts,
  grownCapabilities,
  runStatistics,
} from './cinema-statistics.js';
import type { RunFacts } from './cinema-statistics.js';

const archive = (id: string) =>
  archiveFacts(resolve(process.cwd(), 'experiment', id), id);

/** Three rounds: two people, a third arrives after round 1 and one dies in round 3. */
const facts: RunFacts = {
  run: 'exT',
  rounds: [
    { tick: 1, acting: 2 },
    { tick: 2, acting: 3 },
    { tick: 3, acting: 3 },
  ],
  calls: [
    { tick: 0, usage: 1000, reserved: 9000 },
    { tick: 1, usage: null, reserved: 4000 },
    { tick: 3, usage: 600, reserved: 9000 },
  ],
  genesis: 2,
  arrivals: [
    { actor: 'pell', name: 'Pell', round: 1 },
    { actor: 'nia', name: 'Nia', round: 9 },
  ],
  final: {
    tick: 3,
    people: [
      { id: 'lin', alive: true, deaths: 1 },
      { id: 'moss', alive: false, deaths: 3 },
      { id: 'pell', alive: true, deaths: 0 },
    ],
  },
};
const growth: GrowthEntry[] = [
  {
    tick: 1,
    world: 'world-1',
    requests: [
      {
        actor: 'lin',
        round: 2,
        event: null,
        call: null,
        fields: [],
        decision: 'develop',
        ability: null,
        reason: null,
        specification: null,
      },
      {
        actor: 'moss',
        round: 2,
        event: null,
        call: null,
        fields: [],
        decision: 'reuse',
        ability: 'probe',
        reason: null,
        specification: null,
      },
    ],
    handoffs: [
      {
        id: 'development-1',
        status: 'accepted',
        packages: ['twist-cord@1'],
        review: '',
      },
      {
        id: 'development-2',
        status: 'rejected',
        packages: ['bad-idea@1'],
        review: '',
      },
    ],
    abilities: [
      {
        id: 'twist-cord',
        name: 'Twist cord',
        package: 'twist-cord@1',
        learned: [],
        uses: [
          { actor: 'lin', rounds: 2 },
          { actor: 'pell', rounds: 1 },
        ],
      },
    ],
  },
];

describe('tokens per actor-round', () => {
  it('counts each living person in each round and the reservation where usage is unknown', () => {
    expect(actorRoundCost(facts)).toEqual({
      run: 'exT',
      from: 0,
      through: 3,
      actorRounds: 8,
      calls: 3,
      reserved: 1,
      tokens: 5600,
      perActorRound: 700,
    });
    // Up to round 1: one round of two people and the calls made in rounds 0 and 1.
    expect(actorRoundCost(facts, 1)).toMatchObject({
      actorRounds: 2,
      tokens: 5000,
      perActorRound: 2500,
    });
  });

  it('reproduces the design baselines from the ex15 and ex16 archives', () => {
    // docs/presentation/showcase-design.md: ex15 3,143 (rounds 0–70), ex16 2,062 (0–400).
    const ex15 = actorRoundCost(archive('ex15'));
    expect(ex15).toMatchObject({
      from: 0,
      through: 70,
      actorRounds: 420,
      calls: 159,
      tokens: 1_320_077,
    });
    expect(Math.round(ex15.perActorRound)).toBe(3143);
    const ex16 = actorRoundCost(archive('ex16'));
    expect(ex16).toMatchObject({
      from: 0,
      through: 400,
      actorRounds: 2400,
      calls: 528,
      reserved: 5,
      tokens: 4_947_979,
    });
    expect(Math.round(ex16.perActorRound)).toBe(2062);
    // The design's measured-cost rows match the same function over shorter windows.
    expect(Math.round(actorRoundCost(archive('ex16'), 80).perActorRound)).toBe(
      2419,
    );
  });
});

describe('run statistics', () => {
  it('lists accepted packages with their names, requesters and uses', () => {
    expect(grownCapabilities(growth)).toEqual([
      {
        package: 'twist-cord@1',
        name: 'Twist cord',
        development: 'development-1',
        round: 1,
        askedBy: ['lin'],
        uses: 3,
        people: 2,
      },
    ]);
  });

  it('counts people, arrivals, the living and the dead at the last round', () => {
    const stats = runStatistics(facts, growth, []);
    expect(stats).toMatchObject({
      through: 3,
      rounds: 3,
      genesis: 2,
      arrivals: [
        { name: 'Pell', round: 1, arrived: true },
        { name: 'Nia', round: 9, arrived: false },
      ],
      alive: 2,
      dead: 1,
      deaths: 4,
    });
    expect(() =>
      runStatistics({ ...facts, final: { ...facts.final, tick: 2 } }, [], []),
    ).toThrow('the final world is at round 2, the record ends at 3');
  });

  it('writes the card from the computed numbers only', () => {
    const card = statsCard(
      runStatistics(facts, growth, [
        { ...actorRoundCost(facts), run: 'exB', perActorRound: 1400 },
      ]),
      (id) => id.toUpperCase(),
    );
    expect(card.tiles).toEqual([
      {
        label: 'People',
        value: '3',
        note: '2 from the start · Pell joined at round 1 · Nia due at round 9',
      },
      {
        label: 'Alive at round 3',
        value: '2',
        note: '1 dead · 4 deaths, 3 followed by a return',
      },
      { label: 'Rounds observed', value: '3', note: 'rounds 0–3' },
      {
        label: 'Capabilities grown',
        value: '1',
        note: '1 of 1 used successfully',
      },
    ]);
    expect(card.capabilities).toEqual([
      {
        name: 'Twist cord',
        detail: 'round 1 · asked by LIN',
        use: 'used in 3 rounds by 2 people',
      },
    ]);
    expect(card.costs.map((c) => [c.run, c.value, c.share])).toEqual([
      ['EXT', '700', 0.5],
      ['EXB', '1,400', 1],
    ]);
  });

  it('lists the most used capabilities and summarises the rest when rows run out', () => {
    const base = runStatistics(facts, growth, []);
    const one = base.capabilities[0];
    if (!one) throw new Error('The fixture grows one capability.');
    const stats = {
      ...base,
      capabilities: [0, 3, 1, 0, 2].map((uses, i) => ({
        ...one,
        package: `p${String(i)}@1`,
        name: `C${String(i)}`,
        round: i + 1,
        uses,
        people: uses ? 1 : 0,
      })),
    };
    const name = (id: string) => id;
    const all = statsCard(stats, name);
    expect(all.capabilities.map((c) => c.name)).toEqual([
      'C0',
      'C1',
      'C2',
      'C3',
      'C4',
    ]);
    expect(all.more).toBe('');
    expect(statsCard(stats, name, 5).more).toBe('');
    // Three rows: the two most used, in the order they grew, and one summary row.
    const three = statsCard(stats, name, 3);
    expect(three.capabilities.map((c) => c.name)).toEqual(['C1', 'C4']);
    expect(three.more).toBe('3 more capabilities, used in 1 round');
    expect(three.tiles).toEqual(all.tiles);
  });

  it('computes the ex27 card from its archive', () => {
    const ex27 = archive('ex27');
    const stats = runStatistics(ex27, [], []);
    expect(stats.genesis).toBe(10);
    expect(stats.arrivals.map((a) => [a.name, a.round])).toEqual([
      ['Pell', 105],
      ['Nia', 180],
    ]);
    // Every round records an action for each person alive at its start.
    expect(stats.cost.actorRounds).toBe(
      ex27.rounds.reduce((a, r) => a + r.acting, 0),
    );
    expect(stats.alive + stats.dead).toBe(
      stats.genesis + stats.arrivals.filter((a) => a.arrived).length,
    );
  });
});
