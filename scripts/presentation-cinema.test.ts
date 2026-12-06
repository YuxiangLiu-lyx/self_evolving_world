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
import { firstContacts } from './long-showcase-status.js';
import { replaySummaries } from './showcase-map.js';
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
const ALL = ['ex15', 'ex16', 'ex22', 'ex23', 'ex24', 'ex25', 'ex27'];
/** Event types that carry a person's words to someone else. */
const SPOKEN_OR_SENT: readonly string[] = ['told', 'invited', 'message'];

describe('cinema shots', () => {
  it('resolves every authored beat to archived words, calls and records', () => {
    const data = parseCinema(resolveCinema(authored, published(ALL)));
    expect(data.shots.map((s) => s.id)).toEqual([
      'one-sentence-apart',
      'the-tale-reaches-a-newcomer',
      'the-world-grows-a-rope',
      'quiet-camp',
      'a-name-spreads',
      'four-settlements',
      'the-cold-basin',
      'juno-alone',
      'the-only-meeting',
      'showcase-in-numbers',
    ]);
    const [
      apart,
      tale,
      rope,
      camp,
      name,
      settlements,
      basin,
      juno,
      meeting,
      numbers,
    ] = data.shots;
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
    // The four settlements in turn: meadow, cold basin, solitary, pair; authored cuts
    // between places, never back in time.
    expect(
      settlements?.beats.map((b) => [
        b.kind,
        b.round,
        b.speaker,
        b.cut,
        b.sources[0]?.id,
      ]),
    ).toEqual([
      ['open', 0, null, false, undefined],
      ['card', 15, 'sol', false, 'event-15-sol-234'],
      ['speech', 31, 'kai', false, 'event-31-kai-509'],
      ['speech', 35, 'tarn', true, 'event-35-tarn-565'],
      ['card', 59, null, true, 'event-59-world-1004'],
      ['card', 64, 'ivo', true, 'event-64-ivo-1104'],
      ['card', 65, 'wren', false, 'event-65-wren-1125'],
      ['source', 65, null, false, 'event-15-sol-234'],
    ]);
    expect(settlements?.beats[1]?.text).toBe(
      'Sol named this place "The Quiet Between Roots".',
    );
    expect(settlements?.beats[3]?.listeners).toEqual(['edda', 'rook']);
    expect(settlements?.beats[4]?.focus).toEqual(['juno']);
    // The cold basin: every heat capability shown is a new package the World Agent decided
    // to develop, and each is followed by what it did or could not do.
    expect(
      basin?.beats
        .filter((b) => b.heading === 'New capability')
        .map((b) => [b.round, b.text, b.fields[0]?.[1], b.focus]),
    ).toEqual([
      [84, 'passive-thermal-contact@1', 'develop', ['rook']],
      [85, 'percussion-fire-start@1', 'develop', ['edda']],
      [92, 'reserve-thermoregulation@1', 'develop', ['edda']],
    ]);
    // Three deaths from starvation: world records, framed on the person they reach. The
    // recorded round already shows that person back where they began, so each death cuts
    // to it rather than walking them there.
    expect(
      basin?.beats
        .filter((b) => b.heading === 'Starved')
        .map((b) => [b.round, b.cut, b.speaker, b.focus, b.text]),
    ).toEqual(
      (
        [
          [141, 'rook', 'Rook'],
          [143, 'tarn', 'Tarn'],
          [148, 'edda', 'Edda'],
        ] as const
      ).map(([round, id, name]) => [
        round,
        true,
        null,
        [id],
        `${name} died. 2 lives remain. Physiological damage: starvation.`,
      ]),
    );
    // No one speaks in a round they starve: the replay would show them away from their words.
    expect(
      basin?.beats
        .filter((b) => b.kind === 'speech')
        .map((b) => [b.round, b.speaker]),
    ).toEqual([
      [62, 'rook'],
      [85, 'rook'],
      [87, 'edda'],
      [103, 'tarn'],
      [144, 'tarn'],
      [145, 'edda'],
    ]);
    // It closes with a cut to Lin in the meadow, whose body runs the capability grown from
    // Edda's request.
    expect(basin?.beats.at(-2)).toMatchObject({
      kind: 'card',
      round: 157,
      cut: true,
      focus: ['lin'],
      sources: [{ kind: 'event', id: 'event-157-world-3344' }],
    });
    expect(basin?.rounds.slice(-2)).toEqual([148, 157]);
    // The summary's claims: people in every other settlement, and the newcomer Pell, learned
    // that capability through the archive's final round, 180. That none of them came into
    // sight of the three is checked by observation below.
    const final = Math.max(...run('ex27').events.keys());
    expect(final).toBe(180);
    const ex27 = [...run('ex27').events].flatMap(([, list]) => list);
    const three = ['tarn', 'edda', 'rook'];
    expect(
      ex27
        .filter(
          (e) =>
            e.type === 'mastered' &&
            e.data.ability === 'reserve-thermoregulation' &&
            !three.includes(e.actor ?? ''),
        )
        .map((e) => [e.actor, e.tick]),
    ).toEqual([
      ['moss', 105],
      ['kai', 106],
      ['lin', 107],
      ['ivo', 110],
      ['wren', 118],
      ['juno', 135],
      ['pell', 146],
      ['sol', 165],
    ]);
    // Juno alone: no words, the World Agent reuses probe, the cold arrives at round 160 and
    // apples follow.
    expect(
      juno?.beats.map((b) => [
        b.kind,
        b.round,
        b.speaker,
        b.cut,
        b.sources[0]?.id,
      ]),
    ).toEqual([
      ['open', 12, null, false, undefined],
      ['card', 30, 'juno', false, 'event-30-juno-492'],
      ['card', 32, 'juno', false, 'event-32-juno-530'],
      ['request', 63, 'juno', false, 'ordinary-308'],
      ['card', 63, null, false, 'world-355'],
      ['card', 66, 'juno', false, 'event-66-juno-1145'],
      ['card', 66, null, false, 'event-66-world-1162'],
      ['card', 135, 'juno', true, 'event-135-juno-2819'],
      ['card', 160, null, true, 'event-160-world-3430'],
      ['card', 164, 'juno', false, 'event-164-juno-3562'],
      ['card', 165, 'juno', false, 'event-165-juno-3595'],
      ['card', 165, null, false, 'event-165-world-3616'],
      ['card', 173, 'juno', false, 'event-173-juno-3923'],
      ['source', 173, null, false, 'event-30-juno-492'],
    ]);
    expect(juno?.beats[4]?.fields).toEqual([['decision', 'reuse']]);
    expect(
      ex27.filter((e) => e.actor === 'juno' && SPOKEN_OR_SENT.includes(e.type)),
    ).toEqual([]);
    // From round 160 the cold harms Juno every round; the first apple Juno eats is at 165.
    expect(
      ex27
        .filter((e) => e.actor === 'juno' && e.type === 'injured')
        .map((e) => e.tick),
    ).toEqual(Array.from({ length: final - 159 }, (_, i) => 160 + i));
    expect(
      ex27
        .filter((e) => e.actor === 'juno' && e.type === 'ate')
        .filter((e) => e.data.resource === 'apple')
        .map((e) => [e.tick, e.data.quantity]),
    ).toEqual([
      [165, 1],
      [171, 1],
      [173, 5],
    ]);
    // The only meeting: the founding settlements never hear one another, and no message
    // passes between them; only Pell, a newcomer, hears or is heard across groups, and only
    // with the meadow. Sight is checked by observation below.
    const home = new Map(
      Object.entries({
        meadow: ['lin', 'moss', 'sol', 'kai'],
        pair: ['ivo', 'wren'],
        alone: ['juno'],
        basin: ['tarn', 'edda', 'rook'],
      }).flatMap(([group, people]) => people.map((p) => [p, group])),
    );
    const speaker = new Map(ex27.map((e) => [e.id, e.actor ?? '']));
    const contact = ex27.flatMap((e): [number, string, string][] =>
      e.type === 'heard'
        ? [[e.tick, e.actor ?? '', speaker.get(String(e.data.source)) ?? '']]
        : e.type === 'message'
          ? [[e.tick, e.actor ?? '', String(e.data.recipient)]]
          : [],
    );
    expect(contact.length).toBeGreaterThan(0);
    expect(
      contact.filter(
        ([, a, b]) => home.has(a) && home.has(b) && home.get(a) !== home.get(b),
      ),
    ).toEqual([]);
    expect(
      contact
        .filter(([, a, b]) => a === 'pell' || b === 'pell')
        .every(([, a, b]) => home.get(a === 'pell' ? b : a) === 'meadow'),
    ).toBe(true);
    // No one in the meadow says Pell's name.
    expect(
      ex27.filter(
        (e) =>
          e.actor !== 'pell' &&
          SPOKEN_OR_SENT.includes(e.type) &&
          String(e.data.text).includes('Pell'),
      ),
    ).toEqual([]);
    expect(
      meeting?.beats.map((b) => [
        b.kind,
        b.round,
        b.speaker,
        b.listeners,
        b.sources[0]?.id,
      ]),
    ).toEqual([
      ['open', 105, null, [], undefined],
      ['speech', 112, 'moss', ['sol', 'pell'], 'event-112-moss-2205'],
      ['speech', 114, 'moss', ['lin', 'sol', 'pell'], 'event-114-moss-2261'],
      ['card', 116, 'pell', [], 'event-116-pell-2325'],
      ['speech', 117, 'pell', ['moss'], 'event-117-pell-2346'],
      ['card', 121, null, [], 'event-121-world-2462'],
      ['speech', 122, 'pell', ['lin', 'moss', 'sol'], 'event-122-pell-2478'],
      ['card', 136, 'pell', [], 'event-136-pell-2852'],
      ['speech', 137, 'pell', ['lin', 'moss', 'sol'], 'event-137-pell-2877'],
      ['source', 137, null, [], 'event-112-moss-2205'],
    ]);
    // The closing card: every number computed from the archives, none authored.
    const card = numbers?.beats[0];
    expect(card?.kind).toBe('stats');
    expect(card?.round).toBe(card?.stats?.through);
    expect(
      card?.stats?.baselines.map((b) => [b.run, b.from, b.through]),
    ).toEqual([
      ['ex15', 0, 70],
      ['ex16', 0, 400],
    ]);
    expect(
      card?.stats?.baselines.map((b) => Math.round(b.perActorRound)),
    ).toEqual([3143, 2062]);
    expect(card?.stats?.capabilities.map((c) => c.package).slice(0, 4)).toEqual(
      [
        'prepare-food-portions@1',
        'assemble-weather-shelter@1',
        'controlled-exertion@1',
        'separate-accessible-bark@1',
      ],
    );
    expect(
      card?.sources.filter((x) => x.kind === 'archive').map((x) => x.run),
    ).toEqual(['ex27', 'ex15', 'ex16']);
    // The authored beat names only the runs to compare.
    expect(
      (authored as { shots: { id: string; beats: unknown[] }[] }).shots.find(
        (s) => s.id === 'showcase-in-numbers',
      )?.beats,
    ).toEqual([{ stats: { baselines: ['ex15', 'ex16'] } }]);
    // Every shot ends with its sources.
    for (const shot of data.shots)
      expect(shot.beats.at(-1)?.kind).toBe('source');
  });

  it('finds who saw whom across groups in the showcase run by observation', () => {
    // Sight comes from the world's own observation of every replayed round, as the run's
    // status and settlement map count first contacts: `actor-seen` events record only
    // someone entering view, not a person who arrives inside it.
    const rounds = replaySummaries(resolve(root, 'experiment', 'ex27'));
    expect(rounds.at(-1)?.tick).toBe(180);
    const first = new Map<string, number>();
    for (const round of rounds)
      for (const [a, b] of round.sightings)
        if (!first.has(`${a} saw ${b}`)) first.set(`${a} saw ${b}`, round.tick);
    // The founding settlements never see one another: every sighting across groups is of a
    // newcomer. Moss and Sol see Pell on arrival, Lin first at round 121, and Edda sees Nia
    // arrive in the last round. No one else sees the cold basin's three.
    expect(Object.fromEntries(first)).toEqual({
      'moss saw pell': 105,
      'pell saw moss': 105,
      'sol saw pell': 105,
      'pell saw sol': 105,
      'lin saw pell': 121,
      'pell saw lin': 121,
      'edda saw nia': 180,
      'nia saw edda': 180,
    });
    expect(firstContacts(rounds)).toEqual([
      {
        groups: ['arrival-pell', 'meadow'],
        tick: 105,
        people: ['moss', 'pell'],
      },
      { groups: ['arrival-nia', 'harsh'], tick: 180, people: ['edda', 'nia'] },
    ]);
  }, 300_000);

  it('leaves out shots whose runs are not published', () => {
    const data = resolveCinema(authored, published(['ex16', 'ex22']));
    expect(data.shots.map((s) => s.id)).toEqual([
      'the-world-grows-a-rope',
      'quiet-camp',
      'a-name-spreads',
    ]);
    // A statistics card also needs its baseline runs.
    expect(
      resolveCinema(authored, published(['ex16', 'ex27'])).shots.map(
        (s) => s.id,
      ),
    ).toEqual([
      'the-world-grows-a-rope',
      'quiet-camp',
      'four-settlements',
      'the-cold-basin',
      'juno-alone',
      'the-only-meeting',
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
  it('keeps the turning points of the talk shots and quotes whole sentences', () => {
    const data = parseCinema(resolveCinema(authored, published(ALL)));
    const talks = data.shots.map((s) => s.talk);
    expect(talks.map((t) => t?.seconds ?? null)).toEqual([
      45,
      45,
      70,
      null,
      null,
      60,
      60,
      60,
      50,
      34,
    ]);
    const [apart, tale, rope, , , settlements, basin, juno, meeting, numbers] =
      talks;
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
    // Tarn's words in the talk are his second and third sentences.
    expect(settlements?.beats.map((b) => [b.kind, b.round, b.excerpt])).toEqual(
      [
        ['open', 0, false],
        ['card', 15, false],
        ['speech', 31, false],
        ['speech', 35, true],
        ['card', 59, false],
        ['card', 64, false],
      ],
    );
    expect(settlements?.beats[3]?.text).toBe(
      "I'm cold and tired, so I'm resting here first. I still have the safe root you welcomed; I'd like to share it with you.",
    );
    // The cold basin in seven screens: a capability that cannot light a fire, the one that
    // warms a little, then starvation and a return; each quote is its first sentence.
    expect(
      basin?.beats.map((b) => [b.kind, b.round, b.cut, b.excerpt]),
    ).toEqual([
      ['open', 62, false, false],
      ['card', 85, false, false],
      ['speech', 87, false, true],
      ['card', 92, false, false],
      ['speech', 103, false, true],
      ['card', 141, true, false],
      ['speech', 144, true, true],
    ]);
    expect(basin?.beats.map((b) => b.text).slice(1)).toEqual([
      'percussion-fire-start@1',
      'Tarn, the percussion contract rules out sparks from the represented materials, so it cannot light a fire.',
      'reserve-thermoregulation@1',
      'Edda, resting raised my temperature to 6.36, but satiety is now 29.6.',
      'Rook died. 2 lives remain. Physiological damage: starvation.',
      'Rook, I died of starvation and returned here with no food, but renewed reserves.',
    ]);
    // Juno's cut has no words of Juno's: a request, the World Agent's reuse of probe, a
    // trial and two records.
    expect(juno?.beats.map((b) => [b.kind, b.round, b.heading, b.cut])).toEqual(
      [
        ['open', 12, 'Juno alone', false],
        ['request', 63, 'Request to the World Agent', true],
        ['card', 63, 'World Agent', false],
        ['card', 66, 'Press trial on the root', false],
        ['card', 160, 'First cold damage', true],
        ['card', 165, 'Learned by eating', false],
      ],
    );
    // The meeting in six screens: Moss's report, Pell following it, the first sight of Lin,
    // an offer and the report back; each quote is whole sentences.
    expect(
      meeting?.beats.map((b) => [b.kind, b.round, b.speaker, b.excerpt]),
    ).toEqual([
      ['open', 105, null, false],
      ['speech', 114, 'moss', true],
      ['speech', 117, 'pell', true],
      ['card', 121, null, false],
      ['speech', 122, 'pell', true],
      ['speech', 137, 'pell', true],
    ]);
    expect(meeting?.beats.map((b) => b.text).slice(1)).toEqual([
      "All four cardinal orientations now have failed site reports. I'll gather berries, rest, then inspect the birch at (8.2,22.3).",
      "Given the failed oak inspections, I'll head west toward the reported birch, resting along the way.",
      'Pell now sees Lin.',
      "I'll approach, rest, and inspect orientation 270 to complement your checks.",
      'My birch orientation-270 inspection found the floor overlaps canopy-41; nothing reserved.',
    ]);
    expect(numbers?.beats.map((b) => b.kind)).toEqual(['stats']);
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
