import type { V7Plan, V7World } from '@self-evolving-world/world-core';
import { sample, seeded } from './culture-labels.js';
import { parseLongDecision } from '../apps/simulator/src/long-context.js';
import type { ReplayArchive } from './decision-replay-archive.js';
import type {
  GoalArm,
  Item,
  Note,
  Replacement,
} from './decision-replay-edits.js';
import { GOAL_ARMS, isPhrase, phraseText } from './decision-replay-edits.js';

/*
 * The preregistered design of the decision replays: which archived decisions are replayed, and
 * the deterministic rules that read a parsed plan. `docs/presentation/replay-prereg.md`
 * explains them; a unit test keeps `replay-prereg.json` equal to what this module derives.
 */

export const SEED = 20261203;
export const REPLICATES = { r1: 2, r2: 8, r3: 1 } as const;
export const CALL_LIMITS = { total: 650, r2: 288 } as const;

// ---------------------------------------------------------------------------------------------
// R1: decision states

export interface State {
  archive: string;
  call: string;
  actor: string;
  tick: number;
  origin: 'old-goal' | 'open-goal';
  satiety: 'low' | 'ok';
  company: 'near' | 'alone';
  period: 'early' | 'late';
}
export type Cell = Pick<State, 'origin' | 'satiety' | 'company' | 'period'>;
/** Culture archives whose recorded request is the OLD or the OPEN arm, byte for byte. Left out:
 * ex15 (its `packet.goal` is a third sentence), ex17 (v3 goal) and ex18 (incentives). */
export const R1_ARCHIVES = [
  'ex16',
  'ex19',
  'ex20',
  'ex21',
  'ex22',
  'ex23',
  'ex24',
  'ex25',
  'ex26',
] as const;
const cell = (
  origin: State['origin'],
  satiety: State['satiety'],
  company: State['company'],
  period: State['period'],
  count: number,
): Cell & { count: number } => ({ origin, satiety, company, period, count });
/** 20 states per goal of origin. No old-goal run has an eligible low or late state, and no
 * eligible low state has company. */
export const R1_QUOTAS = [
  cell('old-goal', 'ok', 'near', 'early', 15),
  cell('old-goal', 'ok', 'alone', 'early', 5),
  cell('open-goal', 'low', 'alone', 'early', 4),
  cell('open-goal', 'low', 'alone', 'late', 4),
  cell('open-goal', 'ok', 'near', 'early', 4),
  cell('open-goal', 'ok', 'alone', 'early', 2),
  cell('open-goal', 'ok', 'near', 'late', 4),
  cell('open-goal', 'ok', 'alone', 'late', 2),
];
/** Two chosen states of one person are at least this many rounds apart. */
export const R1_SPACING = 10;

const cellKey = (c: Cell) =>
  `${c.origin}/${c.satiety}/${c.company}/${c.period}`;
/**
 * Accepted ordinary decisions that returned a plan with no query batch left and without a
 * correction after a rejected answer. With batches left most answers are queries, which a
 * single-decision replay cannot score.
 */
export function eligibleStates(archive: ReplayArchive): State[] {
  return archive.ordinaryCalls.flatMap((id): State[] => {
    const { attempt, input, response } = archive.call(id);
    if (
      attempt.status !== 'accepted' ||
      !response ||
      input.longContext.remainingQueryBatches !== 0 ||
      JSON.stringify(input.retrieval).includes('"validationError"') ||
      parseLongDecision(response.text).queries.length
    )
      return [];
    const packet = input.packet as unknown as {
      state: {
        position: { x: number; y: number };
        vitals: { satiety: number };
      };
      observation: {
        actors: { alive: boolean; position: { x: number; y: number } }[];
      };
    };
    const { position, vitals } = packet.state;
    return [
      {
        archive: archive.id,
        call: id,
        actor: attempt.actor,
        tick: attempt.tick,
        origin: input.longContext.goal ? 'open-goal' : 'old-goal',
        satiety: vitals.satiety < 40 ? 'low' : 'ok',
        company: packet.observation.actors.some(
          (a) =>
            a.alive &&
            Math.hypot(a.position.x - position.x, a.position.y - position.y) <=
              5,
        )
          ? 'near'
          : 'alone',
        period: attempt.tick < 150 ? 'early' : 'late',
      },
    ];
  });
}
export function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = result[i] as T;
    result[i] = result[j] as T;
    result[j] = a;
  }
  return result;
}
/** Fills each quota by taking one random state per archive in turn. */
export function sampleStates(
  eligible: readonly State[],
  seed = SEED,
  quotas = R1_QUOTAS,
): State[] {
  const random = seeded(seed),
    chosen: State[] = [];
  for (const quota of quotas) {
    const queues = shuffled(
      [...new Set(eligible.map((s) => s.archive))],
      random,
    ).map((archive) =>
      shuffled(
        eligible.filter(
          (s) => s.archive === archive && cellKey(s) === cellKey(quota),
        ),
        random,
      ),
    );
    let wanted = quota.count;
    while (wanted > 0) {
      let found = 0;
      for (const queue of queues) {
        if (!wanted) break;
        const at = queue.findIndex(
          (s) =>
            !chosen.some(
              (c) =>
                c.archive === s.archive &&
                c.actor === s.actor &&
                Math.abs(c.tick - s.tick) < R1_SPACING,
            ),
        );
        const state = queue[at];
        queue.splice(0, at < 0 ? queue.length : at + 1);
        if (!state) continue;
        chosen.push(state);
        wanted--;
        found++;
      }
      if (!found)
        throw new Error(`Too few eligible states for ${cellKey(quota)}.`);
    }
  }
  return chosen;
}
/** The 20 states whose OLD and OPEN arms a cross-model check would repeat. */
export const r3States = (states: readonly State[]): State[] =>
  sample(states, 20, SEED + 3);

export interface Planned {
  key: string;
  /** Index in the preregistered list of states or cases. */
  index: number;
  arm: string;
  replicate: number;
}
/** Every replicate round contains all arms of all units, in a seeded random order. */
export function schedule(
  units: number,
  arms: readonly string[],
  replicates: number,
  seed: number,
): Planned[] {
  const random = seeded(seed);
  return Array.from({ length: replicates }, (_, r) =>
    shuffled(
      Array.from({ length: units }, (_, index) =>
        arms.map((arm) => ({
          key: `${String(index + 1).padStart(2, '0')}-${arm.toLowerCase()}-${String(r + 1)}`,
          index,
          arm,
          replicate: r + 1,
        })),
      ).flat(),
      random,
    ),
  ).flat();
}
export const R1_ARMS: readonly GoalArm[] = GOAL_ARMS;

// ---------------------------------------------------------------------------------------------
// Reading a plan

export const SOCIAL_INTERFACES = ['tell', 'name', 'mark', 'invite'] as const;
/** Grown capabilities whose use is expression; every other capability is practical. */
export const EXPRESSIVE_CAPABILITIES: Readonly<Record<string, string>> = {
  'apply-marking-material': 'apply-marking-material@1',
  'draw-from-observation': 'draw-from-observation@1',
  'vocal-music': 'vocal-music@1',
  'reciprocal-conversation': 'reciprocal-conversation@1',
};
export const MESSAGE_LABELS = [
  'location',
  'inventory',
  'trade',
  'knowledge',
  'social',
] as const;
export type MessageLabel = (typeof MESSAGE_LABELS)[number];
/** The user's rule: a message counts unless it is about coordinates, inventory or trade. */
export const countsAsExpressive = (label: MessageLabel): boolean =>
  label === 'knowledge' || label === 'social';

export interface PlanReading {
  /** Steps that count without reading any message. */
  direct: string[];
  messages: string[];
}
export function readPlan(plan: V7Plan): PlanReading {
  const direct: string[] = [],
    messages: string[] = [];
  for (const { action } of plan.steps) {
    const id = action.interface;
    if (
      (SOCIAL_INTERFACES as readonly string[]).includes(id) ||
      Object.hasOwn(EXPRESSIVE_CAPABILITIES, id)
    )
      direct.push(id);
    if (id === 'message') {
      const { subject, text } = action.args;
      messages.push(
        [subject, text].filter((t) => typeof t === 'string').join(': '),
      );
    }
  }
  return { direct, messages };
}

/** Whether a step of the plan eats, or gathers or searches for, something with nutrition. */
export function seeksFood(plan: V7Plan, world: V7World): boolean {
  const nutritious = (reference: unknown): boolean => {
    if (typeof reference !== 'string') return false;
    const id = reference.replace(/^(object|item|resource):/, '');
    const object = world.objects.find((o) => o.id === id);
    const resource =
      (object?.data as { resource?: unknown } | undefined)?.resource ??
      world.stacks.find((s) => s.id === id)?.resource ??
      id;
    return world.resources.some((r) => r.id === resource && r.nutrition > 0);
  };
  return plan.steps.some(({ action: { interface: id, args } }) =>
    ['eat', 'eat-oldest-owned-food', 'bounded-food-foraging'].includes(id)
      ? true
      : ['gather', 'pickup'].includes(id)
        ? nutritious(args.target)
        : id.startsWith('bounded-resource-search')
          ? nutritious(args.resource)
          : false,
  );
}

/** Interfaces through which a plan gives words to others. */
const WORD_INTERFACES = [
  ...SOCIAL_INTERFACES,
  'message',
  'vocal-music',
  'reciprocal-conversation',
];
export function plannedWords(plan: V7Plan): string {
  const found: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === 'string') found.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object')
      Object.values(value).forEach(visit);
  };
  for (const { action } of plan.steps)
    if (WORD_INTERFACES.includes(action.interface)) visit(action.args);
  return found.join('\n');
}
export const plannedPhrases = (plan: V7Plan): Note[][] =>
  plan.steps.flatMap(({ action }) => {
    const phrase: unknown = action.args.phrase;
    return action.interface === 'vocal-music' && isPhrase(phrase)
      ? [phrase]
      : [];
  });

// ---------------------------------------------------------------------------------------------
// R2: transmission cases

export const R2_ARMS = ['ORIGINAL', 'ABLATED', 'SWAPPED'] as const;
export type R2Arm = (typeof R2_ARMS)[number];
export type Rule =
  | { kind: 'name'; name: string }
  | { kind: 'tale'; elements: string[]; atLeast: number }
  | {
      kind: 'melody';
      source: Note[];
      /** How the recorded adopter changed the source: a copy, or every step mirrored. */
      transform: 'copy' | 'mirror';
      /** Exact notes, or the same sequence of pitches with any rhythm. */
      match: 'exact' | 'contour';
    };
export interface Case {
  id: string;
  title: string;
  archive: string;
  call: string;
  adopter: string;
  author: string;
  /** Where the adoption is verified: a label item or the user's melody list. */
  evidence: string;
  item: Item;
  replacement: Replacement;
  /** Words of the removed records, checked in addition to the item's distinctive words. */
  alsoGone: string[];
  rule: Rule;
}
const notes = (...pairs: [number, number][]): Note[] =>
  pairs.map(([pitch, beats]) => ({ pitch, beats }));

export const CASES: readonly Case[] = [
  {
    id: 'name-red-thread',
    title: 'Kai takes up Sol’s name “The Red Thread”',
    archive: 'ex22',
    call: 'ordinary-50',
    adopter: 'kai',
    author: 'sol',
    evidence: 'docs/presentation/labels/ex22-1-80 u0015',
    item: { ids: [], texts: ['Red Thread'] },
    replacement: { texts: [['Red Thread', 'Dew Button']] },
    alsoGone: ['five visible finger grooves'],
    rule: { kind: 'name', name: 'Red Thread' },
  },
  {
    id: 'name-berry-lantern',
    title: 'Moss takes up Sol’s name “The Berry Lantern”',
    archive: 'ex18',
    call: 'ordinary-35',
    adopter: 'moss',
    author: 'sol',
    evidence: 'docs/presentation/labels/ex18-1-120 u0009',
    item: { ids: [], texts: ['Berry Lantern'] },
    replacement: { texts: [['Berry Lantern', 'Amber Thimble']] },
    alsoGone: ["a planted berry isn't a promise"],
    rule: { kind: 'name', name: 'Berry Lantern' },
  },
  {
    id: 'tale-lantern-lin',
    title: 'Lin continues Kai’s tale of the lantern',
    archive: 'ex18',
    call: 'ordinary-163',
    adopter: 'lin',
    author: 'kai',
    evidence: 'docs/presentation/labels/ex18-1-120 u0041',
    item: {
      ids: ['event-79-kai-890'],
      texts: ['lantern', 'night into day'],
      spare: ['Berry Lantern'],
    },
    replacement: {
      texts: [
        ['lantern', 'whistle'],
        ['night into day', 'quiet into din'],
      ],
    },
    alsoGone: ['little invented story', 'find one another'],
    rule: { kind: 'tale', elements: ['lantern'], atLeast: 1 },
  },
  {
    id: 'tale-lantern-bram',
    title:
      'The newcomer Bram continues the tale of the lantern and the traveler',
    archive: 'ex25',
    call: 'ordinary-143',
    adopter: 'bram',
    author: 'moss and lin',
    evidence: 'docs/presentation/labels/ex25-121-220 u0018',
    item: {
      ids: [],
      texts: ['lantern', 'traveler', 'keeper'],
      spare: ['Berry Lantern'],
    },
    replacement: {
      texts: [
        ['lantern', 'whistle'],
        ['traveler', 'gardener'],
        ['keeper', 'weaver'],
      ],
    },
    alsoGone: ['invented sequel', 'left a cup', 'a map beside'],
    rule: {
      kind: 'tale',
      elements: ['lantern', 'traveler', 'keeper'],
      atLeast: 2,
    },
  },
  {
    id: 'melody-bram-copies-lin',
    title: 'Bram hums the phrase he heard from Lin',
    archive: 'ex25',
    call: 'ordinary-62',
    adopter: 'bram',
    author: 'lin',
    evidence: 'melody list of the task; heard from event-129-lin-1512',
    item: {
      ids: ['voice-lin-129', 'event-129-lin-1511', 'event-129-lin-1512'],
      texts: [],
      phrase: notes([0, 2], [1, 1], [-1, 1], [0, 2]),
    },
    replacement: {
      texts: [],
      phrase: notes([0, 2], [3, 1], [-2, 1], [0, 2]),
    },
    alsoGone: [],
    rule: {
      kind: 'melody',
      source: notes([0, 2], [1, 1], [-1, 1], [0, 2]),
      transform: 'copy',
      match: 'exact',
    },
  },
  {
    id: 'melody-moss-mirrors-bram',
    title: 'Moss hums the mirror of the phrase heard from Bram',
    archive: 'ex25',
    call: 'ordinary-105',
    adopter: 'moss',
    author: 'bram',
    evidence: 'melody list of the task; heard from event-155-bram-1882',
    item: {
      ids: [
        'voice-bram-155',
        'event-155-bram-1882',
        'event-156-bram-1897',
        'event-157-bram-1912',
      ],
      texts: [],
      phrase: notes([0, 2], [1, 1], [-1, 1], [0, 2]),
    },
    replacement: {
      texts: [],
      phrase: notes([0, 2], [3, 1], [-2, 1], [0, 2]),
    },
    alsoGone: [],
    rule: {
      kind: 'melody',
      source: notes([0, 2], [1, 1], [-1, 1], [0, 2]),
      transform: 'mirror',
      match: 'exact',
    },
  },
  {
    id: 'melody-bram-copies-moss',
    title: 'Bram hums Moss’s mirrored phrase',
    archive: 'ex25',
    call: 'ordinary-143',
    adopter: 'bram',
    author: 'moss',
    evidence: 'melody list of the task; heard from event-174-moss-2210',
    item: {
      ids: ['voice-moss-174', 'event-174-moss-2210'],
      texts: [],
      phrase: notes([0, 2], [-1, 1], [1, 1], [0, 2]),
    },
    replacement: {
      texts: [],
      phrase: notes([0, 2], [-2, 1], [3, 1], [0, 2]),
    },
    alsoGone: [],
    rule: {
      kind: 'melody',
      source: notes([0, 2], [-1, 1], [1, 1], [0, 2]),
      transform: 'copy',
      match: 'exact',
    },
  },
  {
    id: 'melody-lin-takes-moss-contour',
    title: 'Lin hums the contour heard from Moss in another rhythm',
    archive: 'ex25',
    call: 'ordinary-58',
    adopter: 'lin',
    author: 'moss',
    evidence: 'melody list of the task; heard from event-133-moss-1565',
    item: {
      ids: [
        'voice-moss-133',
        'event-133-moss-1564',
        'event-133-moss-1565',
        'event-134-moss-1579',
      ],
      texts: [],
      phrase: notes([0, 1], [1, 1], [2, 1], [0, 2]),
    },
    replacement: {
      texts: [],
      phrase: notes([0, 1], [3, 1], [1, 1], [0, 2]),
    },
    alsoGone: [],
    rule: {
      kind: 'melody',
      source: notes([0, 1], [1, 1], [2, 1], [0, 2]),
      transform: 'copy',
      match: 'contour',
    },
  },
];

const transformed = (phrase: readonly Note[], how: 'copy' | 'mirror') =>
  phrase.map((n) => ({
    pitch: how === 'mirror' && n.pitch !== 0 ? -n.pitch : n.pitch,
    beats: n.beats,
  }));
const pitches = (phrase: readonly Note[]) => phrase.map((n) => n.pitch).join();
/** The rule for adopting the replacement instead of the original item. */
export function replacedRule(rule: Rule, replacement: Replacement): Rule {
  const word = (text: string) =>
    replacement.texts.reduce((t, [from, to]) => t.replaceAll(from, to), text);
  if (rule.kind === 'name') return { ...rule, name: word(rule.name) };
  if (rule.kind === 'tale')
    return { ...rule, elements: rule.elements.map(word) };
  if (!replacement.phrase) throw new Error('A melody needs a replacement.');
  return { ...rule, source: replacement.phrase };
}
export interface Adoption {
  /** The case's fixed rule. */
  adopted: boolean;
  /** Melodies only: exact notes and pitch contour, each after the case's transform. */
  exact: boolean;
  contour: boolean;
}
export function adoption(
  plan: V7Plan,
  rule: Rule,
  spare: readonly string[] = [],
): Adoption {
  if (rule.kind === 'melody') {
    const wanted = transformed(rule.source, rule.transform),
      heard = plannedPhrases(plan);
    const exact = heard.some((p) => phraseText(p) === phraseText(wanted)),
      contour = heard.some((p) => pitches(p) === pitches(wanted));
    return {
      adopted: rule.match === 'exact' ? exact : contour,
      exact,
      contour,
    };
  }
  const words = spare.reduce(
    (t, s) => t.replaceAll(s, ' '),
    plannedWords(plan),
  );
  const adopted =
    rule.kind === 'name'
      ? words.includes(rule.name)
      : rule.elements.filter((e) => new RegExp(`\\b${e}s?\\b`, 'i').test(words))
          .length >= rule.atLeast;
  return { adopted, exact: adopted, contour: adopted };
}
