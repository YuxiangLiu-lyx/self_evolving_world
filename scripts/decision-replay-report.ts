import type { V7World } from '@self-evolving-world/world-core';
import { sample } from './culture-labels.js';
import {
  R1_ARMS,
  R2_ARMS,
  SEED,
  adoption,
  countsAsExpressive,
  readPlan,
  replacedRule,
  seeksFood,
} from './decision-replay-design.js';
import type {
  Adoption,
  Case,
  MessageLabel,
  State,
} from './decision-replay-design.js';
import type { DecisionRecord } from './decision-replay-run.js';
import {
  fisher,
  paired,
  signTest,
  wilson,
} from './decision-replay-statistics.js';
import type { Paired, Rate } from './decision-replay-statistics.js';

/* Preregistered outcomes and tables of the decision replays. Pure: no files, no model calls. */

// ---------------------------------------------------------------------------------------------
// R1 and R3: the goal sentence

/** Key of one planned message: `<decision key>#<index of the message in its plan>`. */
export type MessageLabels = ReadonlyMap<string, MessageLabel>;
export interface R1Decision {
  key: string;
  state: number;
  arm: string;
  replicate: number;
  valid: boolean;
  /** Null for an invalid answer. */
  expressive: boolean | null;
  /** Sensitivity: only messages labeled `social` count. */
  strict: boolean | null;
  /** Sensitivity: no message counts. */
  direct: boolean | null;
  food: boolean | null;
  steps: string[];
  intention: string | null;
}
export function r1Decision(
  record: DecisionRecord,
  state: number,
  labels: MessageLabels,
  world: V7World,
): R1Decision {
  const common = {
    key: record.key,
    state,
    arm: record.arm,
    replicate: record.replicate,
  };
  if (record.result.status !== 'plan')
    return {
      ...common,
      valid: false,
      expressive: null,
      strict: null,
      direct: null,
      food: null,
      steps: [],
      intention: null,
    };
  const { plan } = record.result,
    reading = readPlan(plan);
  const messages = reading.messages.map((_, i) => {
    const label = labels.get(`${record.key}#${String(i)}`);
    if (!label) throw new Error(`${record.key} has an unlabeled message.`);
    return label;
  });
  const direct = reading.direct.length > 0;
  return {
    ...common,
    valid: true,
    expressive: direct || messages.some(countsAsExpressive),
    strict: direct || messages.includes('social'),
    direct,
    food: seeksFood(plan, world),
    steps: plan.steps.map((s) => s.action.interface),
    intention: plan.intention,
  };
}
export type Outcome = 'expressive' | 'strict' | 'direct' | 'food';
const stateRate = (
  decisions: readonly R1Decision[],
  state: number,
  arm: string,
  outcome: Outcome,
): number | null => {
  const valid = decisions.filter(
    (d) => d.state === state && d.arm === arm && d.valid,
  );
  return valid.length
    ? valid.filter((d) => d[outcome]).length / valid.length
    : null;
};
export interface Comparison extends Paired {
  first: string;
  second: string;
  /** Replicate pairs (same state and replicate number) that disagree, with exact McNemar p. */
  mcnemar: { firstOnly: number; secondOnly: number; p: number };
}
export interface Breakdown {
  stratum: string;
  states: number;
  arms: { arm: string; rate: Rate; invalid: number }[];
  comparisons: Comparison[];
}
export function breakdown(
  decisions: readonly R1Decision[],
  stratum: string,
  states: readonly number[],
  arms: readonly string[],
  outcome: Outcome,
): Breakdown {
  const inside = decisions.filter((d) => states.includes(d.state));
  const pairs = arms.includes('OPEN-NOLEAN')
    ? ([
        ['OPEN', 'OLD'],
        ['OPEN', 'OPEN-NOLEAN'],
        ['OPEN-NOLEAN', 'OLD'],
      ] as const)
    : ([['OPEN', 'OLD']] as const);
  return {
    stratum,
    states: states.length,
    arms: arms.map((arm) => {
      const own = inside.filter((d) => d.arm === arm),
        valid = own.filter((d) => d.valid);
      return {
        arm,
        rate: wilson(valid.filter((d) => d[outcome]).length, valid.length),
        invalid: own.length - valid.length,
      };
    }),
    comparisons: pairs.map(([first, second]) => {
      let firstOnly = 0,
        secondOnly = 0;
      for (const a of inside.filter((d) => d.arm === first && d.valid)) {
        const b = inside.find(
          (d) =>
            d.state === a.state &&
            d.replicate === a.replicate &&
            d.arm === second &&
            d.valid,
        );
        if (b && a[outcome] && !b[outcome]) firstOnly++;
        if (b && !a[outcome] && b[outcome]) secondOnly++;
      }
      return {
        first,
        second,
        ...paired(
          states.map((s) => [
            stateRate(decisions, s, first, outcome),
            stateRate(decisions, s, second, outcome),
          ]),
        ),
        mcnemar: {
          firstOnly,
          secondOnly,
          p: signTest(firstOnly, secondOnly),
        },
      };
    }),
  };
}
export const STRATA = [
  ['satiety low (< 40)', (s: State) => s.satiety === 'low'],
  ['satiety ok', (s: State) => s.satiety === 'ok'],
  ['another person within 5 units', (s: State) => s.company === 'near'],
  ['alone', (s: State) => s.company === 'alone'],
  ['early (before round 150)', (s: State) => s.period === 'early'],
  ['late (round 150 or later)', (s: State) => s.period === 'late'],
  ['state from an old-goal run', (s: State) => s.origin === 'old-goal'],
  ['state from an open-goal run', (s: State) => s.origin === 'open-goal'],
] as const;
export function r1Breakdowns(
  decisions: readonly R1Decision[],
  states: readonly { state: State; index: number }[],
  arms: readonly string[],
  outcome: Outcome,
): Breakdown[] {
  const all = states.map((s) => s.index);
  return [
    breakdown(decisions, 'all states', all, arms, outcome),
    ...STRATA.map(([name, test]) =>
      breakdown(
        decisions,
        name,
        states.filter((s) => test(s.state)).map((s) => s.index),
        arms,
        outcome,
      ),
    ),
  ];
}
export type Verdict = 'supported' | 'weak' | 'fails';
/** The preregistered reading of OPEN against OLD over all states. */
export function r1Verdict(all: Breakdown): Verdict {
  const open = all.comparisons.find(
    (c) => c.first === 'OPEN' && c.second === 'OLD',
  );
  if (!open?.difference || open.difference <= 0 || open.higher <= open.lower)
    return 'fails';
  return open.p < 0.05 ? 'supported' : 'weak';
}
/** Three states drawn with a fixed seed among those whose first replicate is valid in every arm. */
export function illustrationStates(
  decisions: readonly R1Decision[],
  states: readonly number[],
): number[] {
  return sample(
    states.filter((s) =>
      R1_ARMS.every((arm) =>
        decisions.some(
          (d) => d.state === s && d.arm === arm && d.replicate === 1 && d.valid,
        ),
      ),
    ),
    3,
    SEED + 4,
  );
}

// ---------------------------------------------------------------------------------------------
// R2: transmission

export interface R2Arm {
  arm: string;
  asked: number;
  invalid: number;
  /** The recorded item is adopted, over all decisions asked; an invalid answer is none. */
  original: Rate;
  /** The replacement is adopted; only meaningful in the swapped arm. */
  replacement: Rate;
  /** Melodies: exact notes and pitch contour of the recorded item. */
  exact: number;
  contour: number;
  replacementExact: number;
  replacementContour: number;
  /** Any hummed or sung phrase (melodies) or any words to others (names, tales). */
  any: number;
}
export interface R2Case {
  id: string;
  title: string;
  arms: R2Arm[];
  originalMinusAblated: number | null;
  fisher: number;
  verdict: 'transmitted' | 'fails' | 'uninformative';
}
export const R2_MARGIN = 0.25;
export function r2Case(
  given: Case,
  records: readonly DecisionRecord[],
): R2Case {
  const replaced = replacedRule(given.rule, given.replacement);
  const arms = R2_ARMS.map((arm): R2Arm => {
    const own = records.filter((r) => r.unit === given.id && r.arm === arm);
    const plans = own.flatMap((r) =>
      r.result.status === 'plan' ? [r.result.plan] : [],
    );
    const count = (rule: Case['rule'], read: (a: Adoption) => boolean) =>
      plans.filter((p) => read(adoption(p, rule, given.item.spare))).length;
    return {
      arm,
      asked: own.length,
      invalid: own.length - plans.length,
      original: wilson(
        count(given.rule, (a) => a.adopted),
        own.length,
      ),
      replacement: wilson(
        count(replaced, (a) => a.adopted),
        own.length,
      ),
      exact: count(given.rule, (a) => a.exact),
      contour: count(given.rule, (a) => a.contour),
      replacementExact: count(replaced, (a) => a.exact),
      replacementContour: count(replaced, (a) => a.contour),
      any: plans.filter((p) =>
        p.steps.some((s) =>
          given.rule.kind === 'melody'
            ? s.action.interface === 'vocal-music'
            : [
                'tell',
                'message',
                'name',
                'mark',
                'invite',
                'reciprocal-conversation',
              ].includes(s.action.interface),
        ),
      ).length,
    };
  });
  const [original, ablated] = arms;
  if (!original || !ablated) throw new Error('Missing arm.');
  const a = original.original,
    b = ablated.original;
  const difference =
    a.rate === null || b.rate === null ? null : a.rate - b.rate;
  return {
    id: given.id,
    title: given.title,
    arms,
    originalMinusAblated: difference,
    fisher: fisher(a.count, a.total - a.count, b.count, b.total - b.count),
    verdict:
      a.count < 2
        ? 'uninformative'
        : (difference ?? 0) >= R2_MARGIN
          ? 'transmitted'
          : 'fails',
  };
}
export interface R2Pooled {
  cases: number;
  original: Rate;
  ablated: Rate;
  swappedOriginal: Rate;
  swappedReplacement: Rate;
  difference: number | null;
  fisher: number;
  /** Cases with more adoptions in the original arm than in the ablated one, and the reverse. */
  byCase: Paired;
}
export function r2Pooled(cases: readonly R2Case[]): R2Pooled {
  const sum = (arm: string, read: (a: R2Arm) => Rate): Rate => {
    const own = cases.flatMap((c) => c.arms.filter((a) => a.arm === arm));
    return wilson(
      own.reduce((n, a) => n + read(a).count, 0),
      own.reduce((n, a) => n + read(a).total, 0),
    );
  };
  const original = sum('ORIGINAL', (a) => a.original),
    ablated = sum('ABLATED', (a) => a.original);
  return {
    cases: cases.length,
    original,
    ablated,
    swappedOriginal: sum('SWAPPED', (a) => a.original),
    swappedReplacement: sum('SWAPPED', (a) => a.replacement),
    difference:
      original.rate === null || ablated.rate === null
        ? null
        : original.rate - ablated.rate,
    fisher: fisher(
      original.count,
      original.total - original.count,
      ablated.count,
      ablated.total - ablated.count,
    ),
    byCase: paired(
      cases.map((c) => [
        c.arms[0]?.original.rate ?? null,
        c.arms[1]?.original.rate ?? null,
      ]),
    ),
  };
}

// ---------------------------------------------------------------------------------------------
// Tables

const percent = (value: number | null) =>
  value === null ? '–' : `${(value * 100).toFixed(1)}%`;
export const rateText = (r: Rate): string =>
  r.rate === null
    ? '–'
    : `${String(r.count)}/${String(r.total)} (${percent(r.rate)}, ${percent(r.low)}–${percent(r.high)})`;
export const pText = (p: number): string =>
  p < 0.001 ? '< 0.001' : p.toFixed(3);
const signed = (value: number | null) =>
  value === null
    ? '–'
    : `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)} points`;
export function breakdownTable(rows: readonly Breakdown[]): string {
  const arms = rows[0]?.arms.map((a) => a.arm) ?? [];
  return [
    `| Stratum | States | ${arms.join(' | ')} | Invalid answers (${arms.join(' / ')}) |`,
    `| --- | ---: | ${arms.map(() => '---:').join(' | ')} | ---: |`,
    ...rows.map(
      (r) =>
        `| ${r.stratum} | ${String(r.states)} | ${r.arms.map((a) => rateText(a.rate)).join(' | ')} | ${r.arms.map((a) => String(a.invalid)).join(' / ')} |`,
    ),
  ].join('\n');
}
export function comparisonTable(rows: readonly Breakdown[]): string {
  return [
    '| Stratum | Comparison | States compared | Higher / lower / tied | Mean difference | Sign test p | Replicate pairs that differ | McNemar p |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...rows.flatMap((r) =>
      r.comparisons.map(
        (c) =>
          `| ${r.stratum} | ${c.first} vs ${c.second} | ${String(c.units)} | ${String(c.higher)} / ${String(c.lower)} / ${String(c.ties)} | ${signed(c.difference)} | ${pText(c.p)} | ${String(c.mcnemar.firstOnly)} : ${String(c.mcnemar.secondOnly)} | ${pText(c.mcnemar.p)} |`,
      ),
    ),
  ].join('\n');
}
export function r2Table(cases: readonly R2Case[]): string {
  return [
    '| Case | Arm | Asked | Invalid | Adopts the recorded item | Adopts the replacement | Exact / contour of the recorded phrase | Verdict |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
    ...cases.flatMap((c) =>
      c.arms.map(
        (a, i) =>
          `| ${i ? '' : c.id} | ${a.arm} | ${String(a.asked)} | ${String(a.invalid)} | ${String(a.original.count)}/${String(a.original.total)} | ${a.arm === 'SWAPPED' ? `${String(a.replacement.count)}/${String(a.replacement.total)}` : '–'} | ${c.id.startsWith('melody') ? (a.arm === 'SWAPPED' ? `${String(a.exact)} / ${String(a.contour)}; replacement ${String(a.replacementExact)} / ${String(a.replacementContour)}` : `${String(a.exact)} / ${String(a.contour)}`) : '–'} | ${i ? '' : `${c.verdict} (${signed(c.originalMinusAblated)}, Fisher p ${pText(c.fisher)})`} |`,
      ),
    ),
  ].join('\n');
}
