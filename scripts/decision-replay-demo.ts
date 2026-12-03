import { resolve } from 'node:path';
import type { V7Plan } from '@self-evolving-world/world-core';
import { continuousRead } from './continuous-store.js';
import type { Preregistration } from './decision-replay.js';
import { adoption, replacedRule } from './decision-replay-design.js';
import type { Case } from './decision-replay-design.js';
import { armBlock, isPhrase } from './decision-replay-edits.js';
import type { GoalArm, Note } from './decision-replay-edits.js';
import type { R2Case } from './decision-replay-report.js';
import { REPLAY_DIRECTORY } from './decision-replay-run.js';
import type { DecisionRecord } from './decision-replay-run.js';

/*
 * The live demonstration: one archived decision, asked twice, printed as large plain text. The
 * stored answers of the experiment are the offline fallback and are always labeled as stored.
 */

/** Short lines, so that the presenter can enlarge the terminal font. */
export const WIDTH = 64;
export function wrap(text: string, indent = '', width = WIDTH): string {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(indent + line);
  return lines.join('\n');
}
export const banner = (text: string): string =>
  `\n${'='.repeat(WIDTH)}\n${wrap(text.toUpperCase())}\n${'='.repeat(WIDTH)}`;

const notesText = (notes: readonly Note[]) =>
  notes.map((n) => `(${String(n.pitch)},${String(n.beats)})`).join(' ');
/** Arguments worth reading aloud; coordinates, limits and guards are left out. */
const SPOKEN = [
  'mode',
  'ability',
  'resource',
  'target',
  'recipient',
  'subject',
  'name',
  'quantity',
] as const;
export function stepText(step: V7Plan['steps'][number]): string {
  const args = step.action.args as Record<string, unknown>;
  const spoken = SPOKEN.flatMap((key) => {
    const value = args[key];
    return (typeof value === 'string' && value) || typeof value === 'number'
      ? [key === 'quantity' ? `x${String(value)}` : String(value)]
      : [];
  });
  return [
    step.action.interface,
    ...spoken,
    ...(isPhrase(args.phrase) ? [notesText(args.phrase)] : []),
    ...(typeof args.text === 'string' ? [`"${args.text}"`] : []),
    ...(step.repeat > 1 ? [`(up to ${String(step.repeat)} times)`] : []),
  ].join(' ');
}
export function answerText(record: DecisionRecord): string {
  const { result } = record;
  if (result.status === 'invalid')
    return wrap(`The answer was rejected: ${result.error}`);
  return [
    'INTENTION',
    wrap(`"${result.plan.intention}"`, '  '),
    '',
    'PLAN',
    ...result.plan.steps.map((s, i) =>
      wrap(`${String(i + 1)}. ${stepText(s)}`, '  '),
    ),
  ].join('\n');
}

/** One of the two answers that the demonstration compares. */
export interface DemoSide {
  heading: string;
  /** What differs in the request. */
  given: string;
  stored: DecisionRecord;
  /** Absent in the cached mode. */
  live?: () => Promise<DecisionRecord>;
  /** A sentence about the answer, read by the fixed rules of the experiment. */
  reading: (record: DecisionRecord) => string;
}
/** Prints both sides; a failed live call falls back to the stored answer and says so. */
export async function showDemo(
  title: string,
  introduction: string,
  sides: readonly DemoSide[],
  conclusion: string,
  print: (text: string) => void,
): Promise<void> {
  print(banner(title));
  print(wrap(introduction));
  for (const side of sides) {
    print(banner(side.heading));
    print(wrap(side.given));
    let shown = side.stored,
      origin = 'STORED ANSWER of the experiment, no model call';
    if (side.live) {
      print('\nAsking the model now ...');
      try {
        shown = await side.live();
        origin = 'LIVE ANSWER';
      } catch (error) {
        print(
          wrap(
            `No live answer: ${error instanceof Error ? error.message : 'the call failed'}`,
          ),
        );
      }
    }
    print(`\n[${origin}]\n`);
    print(answerText(shown));
    const reading = side.reading(shown);
    if (reading) print(`\n${wrap(`=> ${reading}`)}`);
  }
  print(banner('What the whole experiment says'));
  print(`${wrap(conclusion)}\n`);
}

export const goalGiven = (arm: GoalArm, leaning: string): string =>
  `The request begins: "${armBlock(arm, leaning)}"`;

const signedPoints = (value: number) =>
  `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} points`;
/** The fields of the stored R1 results that the conclusion quotes. */
export interface GoalNumbers {
  decisions: number;
  primary: {
    states: number;
    arms: { arm: string; rate: { count: number; total: number } }[];
    comparisons: {
      first: string;
      second: string;
      difference: number | null;
      p: number;
      higher: number;
      lower: number;
      ties: number;
    }[];
  }[];
}
export function goalConclusion(results: GoalNumbers): string {
  const all = results.primary[0],
    compared = all?.comparisons.find(
      (c) => c.first === 'OPEN' && c.second === 'OLD',
    );
  if (!all || !compared) throw new Error('The R1 results are incomplete.');
  const rate = (arm: string) => {
    const r = all.arms.find((a) => a.arm === arm)?.rate;
    return r ? `${String(r.count)} of ${String(r.total)}` : 'none';
  };
  return `This was one decision. Over ${String(all.states)} states and ${String(results.decisions)} answers, plans with an expressive or social step: OLD ${rate('OLD')}, OPEN ${rate('OPEN')}, OPEN without leaning ${rate('OPEN-NOLEAN')}. OPEN minus OLD by state: ${signedPoints(compared.difference ?? 0)}; ${String(compared.higher)} higher, ${String(compared.lower)} lower, ${String(compared.ties)} tied, p = ${compared.p.toFixed(3)}. ${compared.p < 0.05 ? 'The difference is significant.' : 'No measurable effect of the goal sentence on a single decision.'}`;
}

/** The case with the largest drop from the recorded to the ablated input; ties keep case order. */
export function bestCase(cases: readonly R2Case[]): R2Case {
  const [best] = [...cases].sort(
    (a, b) => (b.originalMinusAblated ?? -1) - (a.originalMinusAblated ?? -1),
  );
  if (!best) throw new Error('No R2 results.');
  return best;
}
export function transmissionReading(
  given: Case,
  record: DecisionRecord,
): string {
  if (record.result.status === 'invalid') return '';
  const { plan } = record.result;
  const item =
    given.rule.kind === 'melody' ? 'the heard melody' : 'the heard words';
  if (
    record.arm === 'SWAPPED' &&
    adoption(
      plan,
      replacedRule(given.rule, given.replacement),
      given.item.spare,
    ).adopted
  )
    return 'The plan takes up the replacement.';
  return adoption(plan, given.rule, given.item.spare).adopted
    ? `The plan takes up ${item}.`
    : `The plan does not take up ${item}.`;
}
export const itemText = (given: Case): string =>
  given.rule.kind === 'melody'
    ? `the melody ${notesText(given.rule.source)}`
    : given.rule.kind === 'name'
      ? `the name "${given.rule.name}"`
      : `the tale with ${given.rule.elements.map((e) => `"${e}"`).join(', ')}`;
export function transmissionConclusion(best: R2Case): string {
  const count = (arm: string) => {
    const a = best.arms.find((x) => x.arm === arm);
    return a ? `${String(a.original.count)} of ${String(a.asked)}` : 'none';
  };
  const swapped = best.arms.find((a) => a.arm === 'SWAPPED');
  return `This case, 8 answers per arm. Takes up the item: as recorded ${count('ORIGINAL')}, with the item removed ${count('ABLATED')}. With the item replaced by an invented one, ${swapped ? `${String(swapped.replacement.count)} of ${String(swapped.asked)}` : 'none'} take up the replacement. Preregistered reading of this case: ${best.verdict}. It is the case with the largest difference; the report shows all eight.`;
}

/**
 * State 36 is one of the three states that the seeded draw of the R1 report shows, and the only
 * one of them whose plans speak to somebody.
 */
export const DEMO_STATE = 36;
export interface DemoOptions {
  root: string;
  study: 'r1' | 'r2';
  value: Preregistration;
  /** R1 state number, counted from 1 as in the preregistration. */
  state?: number;
  /** Asks for a planned decision again; null prints the stored answers only. */
  live: ((study: 'r1' | 'r2', key: string) => Promise<DecisionRecord>) | null;
  print: (text: string) => void;
}
/** One person or "moss and lin", as names are written. */
const person = (names: string) =>
  names
    .split(' and ')
    .map((n) => n.charAt(0).toUpperCase() + n.slice(1))
    .join(' and ');
export async function runDemo(options: DemoOptions): Promise<void> {
  const { root, value, live, print } = options;
  const stored = (path: string) => resolve(root, REPLAY_DIRECTORY, path);
  const side = (
    study: 'r1' | 'r2',
    key: string,
    rest: Pick<DemoSide, 'heading' | 'given' | 'reading'>,
  ): DemoSide => ({
    ...rest,
    stored: continuousRead<DecisionRecord>(
      stored(
        `${study === 'r1' ? 'r1-goal' : 'r2-transmission'}/responses/${key}.json`,
      ),
    ),
    ...(live ? { live: () => live(study, key) } : {}),
  });
  if (options.study === 'r1') {
    const number = options.state ?? DEMO_STATE,
      state = value.r1.states[number - 1];
    if (!state)
      throw new Error(`--state takes 1 to ${String(value.r1.states.length)}.`);
    const input = continuousRead<{
      input: { packet: { memory: { tendencies: { leaning: string } } } };
    }>(
      resolve(root, 'experiment', state.archive, 'calls', `${state.call}.json`),
    );
    const { leaning } = input.input.packet.memory.tendencies;
    const key = (arm: string) =>
      `${String(number).padStart(2, '0')}-${arm.toLowerCase()}-1`;
    const goalSide = (arm: 'OLD' | 'OPEN', heading: string) =>
      side('r1', key(arm), {
        heading,
        given: goalGiven(arm, leaning),
        reading: () => '',
      });
    await showDemo(
      'One decision, two goals',
      `${person(state.actor)}, round ${String(state.tick)} of ${state.archive} (${state.call}). Same world, same memory, same model. Only the stated goal changes.`,
      [
        goalSide('OLD', 'Goal 1: the original goal'),
        goalSide('OPEN', 'Goal 2: the open goal'),
      ],
      goalConclusion(
        continuousRead<GoalNumbers>(stored('r1-goal/results.json')),
      ),
      print,
    );
    return;
  }
  const best = bestCase(
      continuousRead<{ cases: R2Case[] }>(
        stored('r2-transmission/results.json'),
      ).cases,
    ),
    index = value.r2.cases.findIndex((c) => c.id === best.id),
    given = value.r2.cases[index];
  if (!given) throw new Error('Missing case.');
  const caseSide = (
    arm: 'ORIGINAL' | 'ABLATED',
    heading: string,
    text: string,
  ) =>
    side('r2', `${String(index + 1).padStart(2, '0')}-${arm.toLowerCase()}-1`, {
      heading,
      given: text,
      reading: (record) => transmissionReading(given, record),
    });
  await showDemo(
    'Did they learn it from each other?',
    `${given.title}. ${person(given.adopter)}, round ${String(given.tick)} of ${given.archive} (${given.call}). Same world, same goal, same model.`,
    [
      caseSide(
        'ORIGINAL',
        'Input 1: as recorded',
        `${person(given.adopter)}'s input contains ${itemText(given)}, which comes from ${person(given.author)}.`,
      ),
      caseSide(
        'ABLATED',
        'Input 2: the item removed',
        `The same input, with every record that carries ${itemText(given)} removed.`,
      ),
    ],
    transmissionConclusion(best),
    print,
  );
}
