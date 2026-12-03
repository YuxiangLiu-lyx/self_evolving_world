import {
  v7Clone,
  v7Freeze,
  v7AssertWorld,
  continuousRegistry,
} from '@self-evolving-world/world-core';
import type { V7World } from '@self-evolving-world/world-core';
import { initialOpenWorld } from './open-scenario.js';
import {
  applyCulture,
  CULTURE_OPTIONS,
  CULTURE_V2_OLDGOAL_OPTIONS,
  CULTURE_V2_OPTIONS,
  CULTURE_V3_OPTIONS,
  LONG_CULTURE,
  LONG_CULTURE_INCENTIVES,
  LONG_CULTURE_V2,
} from './long-culture.js';
import {
  LONG_CULTURE_VILLAGES,
  VILLAGES_LAYOUT,
  villagesWorld,
} from './long-villages.js';
import {
  SHOWCASE,
  SHOWCASE_LAYOUT,
  SHOWCASE_PEOPLE,
  showcaseWorld,
} from './long-showcase.js';

export const LONG_OBJECTIVE =
  'Observe evidence-based open development, persistent projects, capability dependencies and actual benefits under frozen recurring pressures; no particular invention or activity is required.';
export const LONG_FIXES_OBJECTIVE =
  'Under the ex13 rules and seed, check whether whole exact reads, plan-horizon guidance and general-capability guidance lower per-agent token use and broaden developed capabilities; no particular invention or activity is required.';

export const LONG_CULTURE_OBJECTIVE =
  'Under the ex13 rules and seed with six people, reduced survival pressure, names, marks, spoken words, meeting invitations and private views, observe what people make and keep; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_INCENTIVES_OBJECTIVE =
  'As the culture run, with bounded, decaying satisfaction from being answered or remembered, two-way contact and noticed own work; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V2_OBJECTIVE =
  'As the culture run, with an open goal beyond health and safety, a stated value leaning, lossless context compaction and uncounted recovery handoffs; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V3_OBJECTIVE =
  'As the culture v2 run, with the open goal also leaving open with whom to live and a stated fact that rest restores only missing energy; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V3_INCENTIVES_OBJECTIVE =
  'As the culture v3 run, with bounded, decaying satisfaction from being answered or remembered, two-way contact and noticed own work; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V2_VILLAGES_OBJECTIVE =
  'As the culture v2 run, with the six people in two groups of three that start far apart, each with food nearby for about 80-100 rounds, and a richer regenerating food area between them; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V2_SHOWCASE_OBJECTIVE =
  'As the culture v2 run, with ten people who start in four places that differ in food and local cold, a cold season from about round 90, two people who arrive during the run, and decisions renewed when words reach a person, a person comes back into sight or satiety falls low; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V2_INCENTIVES_OBJECTIVE =
  'As the culture v2 run, with bounded, decaying satisfaction from being answered or remembered, two-way contact and noticed own work; no particular outcome, activity or invention is required.';
/** Scenario tag of a culture v2 world imported from a retained archive with newcomers
 * (`new long-culture-v2 --import exN --newcomers file`); see docs/CULTURE_SCENARIO.md. */
export const LONG_IMPORT_SCENARIO = 'culture-v2-import';
export const LONG_IMPORT_OBJECTIVE =
  'Under the culture v2 prompt and rules without incentives, continue a retained world with its residents and their memories, and observe what newcomers without memory learn from what the world shows them; no particular outcome, activity or invention is required.';
export const LONG_CULTURE_V2_OLDGOAL_OBJECTIVE =
  'As the culture v2 run, with the ex15 goal sentence in place of the open goal and the value leaning shown only as a tendencies field, as in ex15; no particular outcome, activity or invention is required.';

/** Named long scenarios. `long` is the frozen ex13 baseline. */
export type LongScenario =
  | 'long'
  | 'long-fixes'
  | 'long-culture'
  | 'long-culture-incentives'
  | 'long-culture-v2'
  | 'long-culture-v2-incentives'
  | 'long-culture-v2-oldgoal'
  | 'long-culture-v3'
  | 'long-culture-v3-incentives'
  | 'long-culture-v2-villages'
  | 'long-culture-v2-showcase';
export const LONG_SCENARIOS: readonly LongScenario[] = [
  'long',
  'long-fixes',
  'long-culture',
  'long-culture-incentives',
  'long-culture-v2',
  'long-culture-v2-incentives',
  'long-culture-v2-oldgoal',
  'long-culture-v3',
  'long-culture-v3-incentives',
  'long-culture-v2-villages',
  'long-culture-v2-showcase',
];
const CULTURE_SCENARIOS = {
  'long-culture': 'culture',
  'long-culture-incentives': 'culture-incentives',
  'long-culture-v2': 'culture-v2',
  'long-culture-v2-incentives': 'culture-v2-incentives',
  'long-culture-v2-oldgoal': 'culture-v2-oldgoal',
  'long-culture-v3': 'culture-v3',
  'long-culture-v3-incentives': 'culture-v3-incentives',
  'long-culture-v2-villages': 'culture-v2-villages',
  'long-culture-v2-showcase': 'culture-v2-showcase',
} as const;

/** The fix-verification run: ex13 rules and seed with the three opt-in fixes and smaller limits.
 * The first window stops at round 40 for the comparison gate; it is then extended to `rounds`. */
export const LONG_FIXES = {
  exactRecordWidth: 4000,
  guidance: ['plan-horizon', 'general-capabilities'] as const,
  developments: 8,
  tokens: 1_600_000,
  gate: 40,
  rounds: 80,
};

/** Whether a tag is one of the long culture tags, the only ones that accept an allocation. */
export function longCultureScenario(scenario: LongScenario): boolean {
  return scenario in CULTURE_SCENARIOS;
}

export function longScenario(
  policy: NonNullable<V7World['config']['longDevelopment']>,
): LongScenario {
  if (policy.scenario === 'fixes') return 'long-fixes';
  // An imported world runs the culture v2 prompt and rules; its configuration is
  // verified against longImportConfig, not against a genesis.
  if (policy.scenario === LONG_IMPORT_SCENARIO) return 'long-culture-v2';
  const culture = Object.entries(CULTURE_SCENARIOS).find(
    ([, value]) => value === policy.scenario,
  );
  return culture ? (culture[0] as LongScenario) : 'long';
}

export function longObjective(
  policy: NonNullable<V7World['config']['longDevelopment']>,
): string {
  if (policy.scenario === LONG_IMPORT_SCENARIO) return LONG_IMPORT_OBJECTIVE;
  const scenario = longScenario(policy);
  return scenario === 'long-fixes'
    ? LONG_FIXES_OBJECTIVE
    : scenario === 'long-culture'
      ? LONG_CULTURE_OBJECTIVE
      : scenario === 'long-culture-incentives'
        ? LONG_CULTURE_INCENTIVES_OBJECTIVE
        : scenario === 'long-culture-v2'
          ? LONG_CULTURE_V2_OBJECTIVE
          : scenario === 'long-culture-v2-incentives'
            ? LONG_CULTURE_V2_INCENTIVES_OBJECTIVE
            : scenario === 'long-culture-v2-oldgoal'
              ? LONG_CULTURE_V2_OLDGOAL_OBJECTIVE
              : scenario === 'long-culture-v3'
                ? LONG_CULTURE_V3_OBJECTIVE
                : scenario === 'long-culture-v3-incentives'
                  ? LONG_CULTURE_V3_INCENTIVES_OBJECTIVE
                  : scenario === 'long-culture-v2-villages'
                    ? LONG_CULTURE_V2_VILLAGES_OBJECTIVE
                    : scenario === 'long-culture-v2-showcase'
                      ? LONG_CULTURE_V2_SHOWCASE_OBJECTIVE
                      : LONG_OBJECTIVE;
}

/** The default long seed, used unless a culture run's allocation overrides it. */
export const LONG_SEED = 20261123;
/** Optional allocation of a long culture run (`new <tag> --seed --development --tokens`),
 * set once at genesis, before the first call. Absent fields keep the tag's frozen value, so
 * an empty allocation builds exactly the historical genesis. */
export interface LongAllocation {
  /** `config.seed`, otherwise `LONG_SEED`. */
  seed?: number;
  /** `budgets.development`, the cumulative development handoff budget. */
  development?: number;
  /** `longDevelopment.tokens`, the hard token budget of the run. */
  tokens?: number;
}
export const LONG_ALLOCATION_FIELDS = [
  'seed',
  'development',
  'tokens',
] as const;
/** Validate an allocation: only the three fields, each a positive safe integer. */
export function longAllocation(value: unknown): LongAllocation {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('A long allocation must be an object.');
  const entries = Object.entries(value);
  for (const [key, field] of entries)
    if (
      !(LONG_ALLOCATION_FIELDS as readonly string[]).includes(key) ||
      typeof field !== 'number' ||
      !Number.isSafeInteger(field) ||
      field < 1
    )
      throw new Error(
        `Invalid long allocation ${key}: expected seed, development or tokens as a positive integer.`,
      );
  const chosen: LongAllocation = {};
  for (const field of LONG_ALLOCATION_FIELDS) {
    const number: unknown = (value as Record<string, unknown>)[field];
    if (typeof number === 'number') chosen[field] = number;
  }
  return chosen;
}

/** Opt-in policy; historical genesis and generated registries remain unchanged. */
export function initialLongWorld(
  scope = 'long-preflight',
  scenario: LongScenario = 'long',
  allocation: LongAllocation = {},
) {
  const chosen = longAllocation(allocation);
  if (Object.keys(chosen).length && !longCultureScenario(scenario))
    throw new Error('Allocation options apply only to the long culture tags.');
  const world = v7Clone(initialOpenWorld(scope));
  world.config.seed = chosen.seed ?? LONG_SEED;
  world.config.budgets = { ordinary: 1800, world: 100, development: 40 };
  world.config.longDevelopment = {
    version: 1,
    tokens: 10_000_000,
    inputEstimateLimit: 14_000,
    outputTokens: 3500,
    queriesPerDecision: 2,
    checkpoints: [200, 400, 800, 1200, 1600],
    cycle: 800,
    pressureStart: 220,
    difficultyStart: 380,
    recoveryStart: 600,
    recoveryEnd: 740,
    cold: 1.5,
    rain: 0.8,
    growthFloor: 0.3,
  };
  if (!world.config.experience || !world.config.development)
    throw new Error('Missing fresh foundation.');
  world.config.experience.mentalRate = 0.04;
  world.config.experience.mentalDecay = 0.002;
  world.config.development.climateOffset = 5;
  world.state.environment = 'long-development-v1';
  world.actors.forEach((a, index) => {
    a.extensionState['long:tendencies'] = {
      curiosity: [0.55, 0.48, 0.52][index] ?? 0.5,
      riskTolerance: [0.48, 0.54, 0.5][index] ?? 0.5,
      socialNeed: [0.51, 0.47, 0.56][index] ?? 0.5,
      comfortPreference: [0.48, 0.55, 0.51][index] ?? 0.5,
    };
  });
  if (scenario === 'long-fixes') {
    const policy = world.config.longDevelopment;
    policy.scenario = 'fixes';
    policy.exactRecordWidth = LONG_FIXES.exactRecordWidth;
    policy.guidance = [...LONG_FIXES.guidance];
    policy.tokens = LONG_FIXES.tokens;
    policy.checkpoints = [LONG_FIXES.gate, LONG_FIXES.rounds];
    world.config.budgets.development = LONG_FIXES.developments;
    world.config.experience.targetRounds = LONG_FIXES.gate;
  }
  if (scenario in CULTURE_SCENARIOS) {
    const policy = world.config.longDevelopment;
    const name = CULTURE_SCENARIOS[scenario as keyof typeof CULTURE_SCENARIOS];
    const incentives = name.endsWith('incentives'),
      v3 = name.startsWith('culture-v3'),
      // Culture v3 keeps every culture v2 field; only the prompt wording differs.
      v2 = v3 || name.startsWith('culture-v2'),
      // The villages keep every culture v2 field and prompt; only the map, the starts,
      // the food and the frozen budgets differ.
      villages = name === 'culture-v2-villages',
      // The showcase keeps every culture v2 field and prompt; the people, places, food,
      // local cold, cold season, arrivals, reactions and frozen budgets differ.
      showcase = name === 'culture-v2-showcase';
    policy.scenario = name;
    policy.exactRecordWidth = LONG_CULTURE.exactRecordWidth;
    policy.guidance = [...LONG_CULTURE.guidance];
    policy.tokens = LONG_CULTURE.tokens;
    policy.tokenCeilings = LONG_CULTURE.tokenCeilings.map((c) => ({ ...c }));
    policy.checkpoints = [...LONG_CULTURE.checkpoints];
    policy.transportRecovery = 'uncounted';
    world.config.budgets.development = LONG_CULTURE.developments;
    world.config.budgets.world = LONG_CULTURE.worldCalls;
    world.config.experience.targetRounds = LONG_CULTURE.gate;
    if (v2) {
      policy.inputEstimateLimit = LONG_CULTURE_V2.inputEstimateLimit;
      policy.exactRecordWidth = LONG_CULTURE_V2.exactRecordWidth;
      policy.compaction = {
        version: 1,
        recentAbilityRounds: LONG_CULTURE_V2.recentAbilityRounds,
      };
      policy.rejectionRecovery = {
        mode: 'uncounted',
        stopAfter: LONG_CULTURE_V2.rejectionStop,
      };
      policy.emptyHandoffs = 'uncounted';
      policy.abilityTextLimit = LONG_CULTURE_V2.abilityTextLimit;
      world.config.computation.inputBytes = LONG_CULTURE_V2.inputBytes;
    }
    if (villages) {
      policy.tokens = LONG_CULTURE_VILLAGES.tokens;
      policy.checkpoints = [...LONG_CULTURE_VILLAGES.checkpoints];
      policy.firstWindow = LONG_CULTURE_VILLAGES.firstWindow;
      world.config.budgets.development = LONG_CULTURE_VILLAGES.developments;
      world.config.computation.workPerRound =
        LONG_CULTURE_VILLAGES.workPerRound;
      villagesWorld(world);
    }
    if (showcase) {
      policy.tokens = SHOWCASE.tokens;
      policy.checkpoints = [...SHOWCASE.checkpoints];
      policy.firstWindow = SHOWCASE.firstWindow;
      // The hard token budget is the only ceiling.
      delete policy.tokenCeilings;
      world.config.budgets = {
        ordinary: SHOWCASE.ordinaryCalls,
        world: SHOWCASE.worldCalls,
        development: SHOWCASE.developments,
      };
      world.config.computation.workPerRound = SHOWCASE.workPerRound;
    }
    if (incentives) {
      policy.tokens = LONG_CULTURE_INCENTIVES.tokens;
      policy.checkpoints = [...LONG_CULTURE_INCENTIVES.checkpoints];
      world.config.budgets.development = LONG_CULTURE_INCENTIVES.developments;
      world.config.experience.targetRounds = LONG_CULTURE_INCENTIVES.rounds;
    }
    if (chosen.development !== undefined)
      world.config.budgets.development = chosen.development;
    if (chosen.tokens !== undefined) policy.tokens = chosen.tokens;
    const cultured = applyCulture(
      world,
      {
        ...(v3
          ? CULTURE_V3_OPTIONS
          : name === 'culture-v2-oldgoal'
            ? CULTURE_V2_OLDGOAL_OPTIONS
            : v2
              ? CULTURE_V2_OPTIONS
              : CULTURE_OPTIONS),
        incentives,
        // The showcase places all twelve people at genesis; the two arrivals then leave the
        // world for the policy (showcaseWorld).
        ...(showcase ? { density: SHOWCASE_PEOPLE.length } : {}),
      },
      villages ? VILLAGES_LAYOUT : showcase ? SHOWCASE_LAYOUT : undefined,
    );
    if (showcase) showcaseWorld(cultured);
    v7AssertWorld(cultured, continuousRegistry(cultured));
    return v7Freeze(cultured);
  }
  v7AssertWorld(world, continuousRegistry(world));
  return v7Freeze(world);
}
